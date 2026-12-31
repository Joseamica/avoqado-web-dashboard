import type { ComponentProps, ReactElement, ReactNode } from 'react'

import i18n from '@/i18n'
import { ModifierInventoryMode } from '@/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// hz:e8c8a280:D4: el panel dejaba poner mililitros a un ingrediente que se guarda en kilos; se guardaba y al vender no bajaba.
// Mocks planos y no `vi.fn()`: la config de vitest tiene `mockReset: true`.
const state = vi.hoisted(() => ({ guardados: [] as any[], sinRespuesta: false }))

vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => true }))
vi.mock('@/services/menu.service', () => ({
  createModifier: (...args: unknown[]) => {
    state.guardados.push(args[2])
    return Promise.resolve({ id: 'mod-1' })
  },
  updateModifier: (...args: unknown[]) => {
    state.guardados.push(args[3])
    return state.sinRespuesta ? Promise.reject(new Error('Network Error')) : Promise.resolve({ id: 'mod-1' })
  },
  searchLinkableProducts: () =>
    Promise.resolve({
      data: [
        {
          id: 'p-papas',
          name: 'Papas',
          active: true,
          categoryName: null,
          inventoryMethod: 'QUANTITY',
          linkable: true,
          blockedReason: null,
        },
      ],
      total: 1,
      hasMore: false,
      nextCursor: null,
    }),
}))
// El candado de plan real necesita el enrutador y la sesión; aquí el negocio trae el plan.
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: {
    getAll: () =>
      Promise.resolve({
        data: {
          data: [
            { id: 'rm-queso', name: 'Queso', sku: 'Q1', unit: 'KILOGRAM', currentStock: 5, costPerUnit: 100 },
            { id: 'rm-leche', name: 'Leche', sku: 'L1', unit: 'LITER', currentStock: 8, costPerUnit: 20 },
            { id: 'rm-huevo', name: 'Huevo', sku: 'H1', unit: 'PIECE', currentStock: 30, costPerUnit: 3 },
            { id: 'rm-cereza', name: 'Cereza', sku: 'C1', unit: 'JAR', currentStock: 6, costPerUnit: 90 },
            { id: 'rm-liston', name: 'Listón', sku: 'LI1', unit: 'METER', currentStock: 50, costPerUnit: 8 },
          ],
        },
      }),
  },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-tier-feature-access', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-tier-feature-access')>()),
  useVenueTier: () => ({}),
}))

import CreateModifier from '../createModifier'
import EditModifier from '../EditModifier'

const DE_PESO = ['Kilogramo', 'Gramo', 'Onza', 'Libra']
const DE_VOLUMEN = ['Litro', 'Mililitro', 'Taza', 'Cucharada', 'Cucharadita']
const AVISO =
  'La unidad de este extra (mililitro) no se convierte a la del ingrediente (kilogramo): al venderlo no baja del inventario. Elige otra unidad.'

const comunes = { venueId: 'venue-1', modifierGroupId: 'group-1', onBack: () => {}, onSuccess: () => {} }
const pintar = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  )
const extraDeQueso = (unit: string | null): ComponentProps<typeof EditModifier>['initialValues'] => ({
  name: 'Queso extra',
  price: 10,
  active: true,
  rawMaterialId: 'rm-queso',
  rawMaterial: { id: 'rm-queso', name: 'Queso', unit: 'KILOGRAM', currentStock: 5 },
  quantityPerUnit: 30,
  unit,
})
const editar = (unit: string | null) => pintar(<EditModifier {...comunes} modifierId="mod-1" initialValues={extraDeQueso(unit)} />)

// Por su llave y no por el texto: el ejemplo cambió en otro PR y esta prueba se puso roja.
const campoNombre = () => screen.getByPlaceholderText(i18n.t('menu:modifiers.create.namePlaceholder'))
const selector = () => screen.getByRole('combobox', { name: 'Unidad' })
// jsdom no tiene `hasPointerCapture`: el Select se abre con el teclado.
const unidadesOfrecidas = () => {
  fireEvent.keyDown(selector(), { key: 'Enter' })
  return screen
    .getAllByRole('option')
    .map(o => o.textContent)
    .sort()
}
const elegirUnidad = (nombre: string) => {
  unidadesOfrecidas()
  fireEvent.click(screen.getByRole('option', { name: nombre }))
}
const elegirIngrediente = async (user: ReturnType<typeof userEvent.setup>, nombre: RegExp) =>
  user.click(await screen.findByRole('button', { name: nombre }))
const cambiarQuesoPor = async (user: ReturnType<typeof userEvent.setup>, nombre: RegExp) => {
  await quitarIngrediente(user, 'Queso')
  await elegirIngrediente(user, nombre)
}
// La ✕ del ingrediente elegido no tiene nombre: es el botón de su tarjeta.
const quitarIngrediente = (user: ReturnType<typeof userEvent.setup>, nombre: string) =>
  user.click(screen.getByText(nombre).closest('.rounded-lg')!.querySelector('button')!)
const cantidad = () => screen.getByRole('spinbutton', { name: 'Cantidad por modificador' })
const guardar = async (user: ReturnType<typeof userEvent.setup>, boton: string) => {
  await user.click(screen.getByRole('button', { name: boton }))
  await waitFor(() => expect(state.guardados).toHaveLength(1))
  return state.guardados[0]
}
const cambiarPrecio = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.clear(screen.getByLabelText('Precio'))
  await user.type(screen.getByLabelText('Precio'), '12')
}
// Ausente = el SERVIDOR deja lo que tiene; `null` lo borraría.
const noMandaElInventario = (guardado: object) => {
  for (const llave of ['rawMaterialId', 'quantityPerUnit', 'unit', 'inventoryMode']) expect(guardado).not.toHaveProperty(llave)
}

describe('La unidad de un extra sólo puede ser del tipo de su ingrediente', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    state.guardados.length = 0
    state.sinRespuesta = false
  })

  it('al crear: con un ingrediente en kilos sólo ofrece unidades de peso', async () => {
    const user = userEvent.setup()
    pintar(<CreateModifier {...comunes} />)
    await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
    await elegirIngrediente(user, /Queso/)
    expect(selector()).toHaveTextContent('Kilogramo')
    expect(unidadesOfrecidas()).toEqual([...DE_PESO].sort())
  })

  it('al crear: si cambia de ingrediente, la unidad del anterior no se manda', async () => {
    const user = userEvent.setup()
    pintar(<CreateModifier {...comunes} />)
    await user.type(campoNombre(), 'Leche extra')
    await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
    await elegirIngrediente(user, /Queso/)
    elegirUnidad('Gramo')
    await cambiarQuesoPor(user, /Leche/)
    expect(unidadesOfrecidas()).toEqual([...DE_VOLUMEN].sort())
    await user.keyboard('{Escape}')
    await user.type(cantidad(), '2')
    expect(await guardar(user, 'Crear Modificador')).toMatchObject({ rawMaterialId: 'rm-leche', unit: 'LITER' })
  })

  // El enum `Unit` del panel trae 10 unidades; un ingrediente se puede guardar en otras (pieza, metro, caja…).
  it.each([
    [/Huevo/, 'Pieza', ['Pieza', 'Unidad']],
    [/Listón/, 'Metro', ['Metro']],
    // Un envase es la pieza entera: «Unidad» de cerezas por frasco bajaría el frasco (como la tablet, hz:00e03653:D6).
    [/Cereza/, 'Frasco', ['Frasco']],
  ])('al crear con %s, que se guarda en otra unidad: sale elegida «%s» y se ofrece', async (nombre, suya, ofrecidas) => {
    const user = userEvent.setup()
    pintar(<CreateModifier {...comunes} />)
    await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
    await elegirIngrediente(user, nombre)
    expect(selector()).toHaveTextContent(suya)
    expect(unidadesOfrecidas()).toEqual(ofrecidas)
  })

  it.each([
    [/Huevo/, 'Pieza', ['Pieza', 'Unidad']],
    [/Listón/, 'Metro', ['Metro']],
    [/Cereza/, 'Frasco', ['Frasco']],
  ])('al editar y cambiar a %s: sale elegida «%s» y se ofrece', async (nombre, suya, ofrecidas) => {
    const user = userEvent.setup()
    editar('GRAM')
    await cambiarQuesoPor(user, nombre)
    expect(selector()).toHaveTextContent(suya)
    expect(unidadesOfrecidas()).toEqual(ofrecidas)
  })

  // El SERVIDOR sólo acepta en un extra las 10 de `Unit`: con PIECE contestaba 400. `null` = en la unidad del ingrediente.
  it('al crear en la unidad del ingrediente, si el SERVIDOR no la acepta se manda `null`', async () => {
    const user = userEvent.setup()
    pintar(<CreateModifier {...comunes} />)
    await user.type(campoNombre(), 'Huevo extra')
    await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
    await elegirIngrediente(user, /Huevo/)
    await user.type(cantidad(), '2')
    expect(await guardar(user, 'Crear Modificador')).toMatchObject({ rawMaterialId: 'rm-huevo', unit: null })
  })

  it('al editar en la unidad del ingrediente, si el SERVIDOR no la acepta se manda `null`', async () => {
    const user = userEvent.setup()
    editar('GRAM')
    await cambiarQuesoPor(user, /Listón/)
    await user.type(cantidad(), '2')
    expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-liston', unit: null })
  })

  it('al editar uno guardado en una unidad que no está en el enum ni se convierte: se ve cuál es y avisa', () => {
    editar('BOX')
    expect(selector()).toHaveTextContent('Caja')
    expect(screen.getByText(/no se convierte a la del ingrediente/)).toBeInTheDocument()
    expect(unidadesOfrecidas()).toEqual([...DE_PESO, 'Caja'].sort())
  })

  it('al editar uno bien ligado: sólo las de su tipo y sin aviso', () => {
    editar('GRAM')
    expect(selector()).toHaveTextContent('Gramo')
    expect(screen.queryByText(/no se convierte a la del ingrediente/)).not.toBeInTheDocument()
    expect(unidadesOfrecidas()).toEqual([...DE_PESO].sort())
  })

  it('al editar: si cambia de ingrediente, la unidad del anterior no se manda', async () => {
    const user = userEvent.setup()
    editar('GRAM')
    await cambiarQuesoPor(user, /Leche/)
    expect(unidadesOfrecidas()).toEqual([...DE_VOLUMEN].sort())
    await user.keyboard('{Escape}')
    await user.type(cantidad(), '2')
    expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-leche', unit: 'LITER' })
  })

  // hz:e8c8a280:D6: 30 gramos de queso pasaban a ser 30 litros de leche, y «Guardar Cambios» seguía apagado.
  describe('al cambiar de ingrediente, la cantidad se escribe otra vez', () => {
    const FALTA_CANTIDAD = 'Escribe la cantidad de «Leche»: tiene que ser mayor a 0.'
    const FALTA_INGREDIENTE = 'Elige el ingrediente de este extra. Si no lleva, apaga «Rastrear Inventario».'

    it('al editar: se vacía, «Guardar Cambios» se prende y sin cantidad avisa en vez de guardar', async () => {
      const user = userEvent.setup()
      editar('GRAM')
      const boton = screen.getByRole('button', { name: 'Guardar Cambios' })
      expect(boton).toBeDisabled()
      await cambiarQuesoPor(user, /Leche/)
      expect(cantidad()).toHaveValue(null)
      expect(boton).toBeEnabled()
      await user.click(boton)
      expect(await screen.findByText(FALTA_CANTIDAD)).toBeInTheDocument()
      expect(state.guardados).toHaveLength(0)
      await user.type(cantidad(), '0.25')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-leche', quantityPerUnit: 0.25, unit: 'LITER' })
    })

    it('al crear: se vacía y sin cantidad avisa en vez de guardar', async () => {
      const user = userEvent.setup()
      pintar(<CreateModifier {...comunes} />)
      await user.type(campoNombre(), 'Leche extra')
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      await elegirIngrediente(user, /Queso/)
      await user.type(cantidad(), '30')
      await cambiarQuesoPor(user, /Leche/)
      expect(cantidad()).toHaveValue(null)
      await user.click(screen.getByRole('button', { name: 'Crear Modificador' }))
      expect(await screen.findByText(FALTA_CANTIDAD)).toBeInTheDocument()
      expect(state.guardados).toHaveLength(0)
      await user.type(cantidad(), '0.25')
      expect(await guardar(user, 'Crear Modificador')).toMatchObject({ rawMaterialId: 'rm-leche', quantityPerUnit: 0.25, unit: 'LITER' })
    })

    it('al editar: si lo quita y no elige otro, avisa en vez de dejar el extra sin inventario', async () => {
      const user = userEvent.setup()
      editar('GRAM')
      await quitarIngrediente(user, 'Queso')
      await user.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
      expect(await screen.findByText(FALTA_INGREDIENTE)).toBeInTheDocument()
      expect(state.guardados).toHaveLength(0)
      await elegirIngrediente(user, /Leche/)
      expect(screen.queryByText(FALTA_INGREDIENTE)).not.toBeInTheDocument()
      await user.type(cantidad(), '1')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-leche', quantityPerUnit: 1 })
    })

    it('al crear: con «Rastrear Inventario» y sin ingrediente, avisa; al apagarlo se guarda sin inventario', async () => {
      const user = userEvent.setup()
      pintar(<CreateModifier {...comunes} />)
      await user.type(campoNombre(), 'Sin sal')
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      await user.click(screen.getByRole('button', { name: 'Crear Modificador' }))
      expect(await screen.findByText(FALTA_INGREDIENTE)).toBeInTheDocument()
      expect(state.guardados).toHaveLength(0)
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      expect(await guardar(user, 'Crear Modificador')).not.toHaveProperty('rawMaterialId')
    })

    it('al editar: apagar «Rastrear Inventario» sí quita el ingrediente', async () => {
      const user = userEvent.setup()
      editar('GRAM')
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: null, quantityPerUnit: null })
    })

    it.each(['editar', 'crear'])('al %s: el aviso no se queda con el nombre del ingrediente anterior al apagar y prender', async modo => {
      const user = userEvent.setup()
      if (modo === 'editar') editar('GRAM')
      else {
        pintar(<CreateModifier {...comunes} />)
        await user.type(campoNombre(), 'Leche extra')
        await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
        await elegirIngrediente(user, /Queso/)
      }
      await cambiarQuesoPor(user, /Leche/)
      await user.click(screen.getByRole('button', { name: modo === 'editar' ? 'Guardar Cambios' : 'Crear Modificador' }))
      expect(await screen.findByText(FALTA_CANTIDAD)).toBeInTheDocument()
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      await user.click(screen.getByRole('switch', { name: 'Rastrear Inventario' }))
      await elegirIngrediente(user, /Queso/)
      expect(screen.queryByText(FALTA_CANTIDAD)).not.toBeInTheDocument()
    })

    it('uno viejo ligado sin cantidad: se le puede cambiar el precio sin pedírsela', async () => {
      const user = userEvent.setup()
      pintar(<EditModifier {...comunes} modifierId="mod-1" initialValues={{ ...extraDeQueso(null), quantityPerUnit: null }} />)
      await user.type(screen.getByLabelText('Precio'), '5')
      noMandaElInventario(await guardar(user, 'Guardar Cambios'))
    })
  })

  describe('uno viejo mal ligado (mililitros de algo en kilos)', () => {
    it('enseña cuál tiene y avisa, sin cambiarla sola: guardar otro precio no la manda', async () => {
      const user = userEvent.setup()
      editar('MILLILITER')
      expect(selector()).toHaveTextContent('Mililitro')
      expect(screen.getByText(AVISO)).toBeInTheDocument()
      await cambiarPrecio(user)
      const guardado = await guardar(user, 'Guardar Cambios')
      expect(guardado).toMatchObject({ price: 12 })
      noMandaElInventario(guardado)
    })

    it('se corrige eligiendo una de su tipo: se va el aviso y se manda la nueva', async () => {
      const user = userEvent.setup()
      editar('MILLILITER')
      expect(unidadesOfrecidas()).toEqual([...DE_PESO, 'Mililitro'].sort())
      fireEvent.click(screen.getByRole('option', { name: 'Gramo' }))
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-queso', unit: 'GRAM' })
    })
  })

  // hz:1d0a395d:D2: con el extra abierto, otra persona le cambiaba el ingrediente; guardar aquí sólo el precio regresaba el anterior.
  describe('al editar, el inventario sólo viaja si se cambió aquí', () => {
    const QUESO = { ...extraDeQueso('GRAM'), inventoryMode: ModifierInventoryMode.ADDITION }
    const EN_GRAMOS = { rawMaterialId: 'rm-queso', quantityPerUnit: 30, unit: 'GRAM', inventoryMode: 'ADDITION' }
    const SIN_INGREDIENTE = { name: 'Papas', price: 10, active: true }
    const TODO_NULL = { rawMaterialId: null, quantityPerUnit: null, unit: null, inventoryMode: null }
    const rastrear = () => screen.getByRole('switch', { name: 'Rastrear Inventario' })
    const platillo = () => screen.getByRole('switch', { name: 'Este extra es un producto del menú' })
    const abrir = (initialValues: ComponentProps<typeof EditModifier>['initialValues']) => {
      pintar(<EditModifier {...comunes} modifierId="mod-1" initialValues={initialValues} />)
      return userEvent.setup()
    }

    it.each([
      ['con ingrediente', QUESO],
      ['sin unidad propia (la pantalla enseña la del ingrediente)', { ...QUESO, unit: null }],
      ['con la cantidad como texto', { ...QUESO, quantityPerUnit: '30' as unknown as number }],
      ['sin ingrediente', SIN_INGREDIENTE],
      ['al que le borraron el ingrediente y le quedó la cantidad', { ...QUESO, rawMaterialId: null, rawMaterial: null }],
    ])('sólo el precio, %s: no lo manda', async (_, initialValues) => {
      const user = abrir(initialValues)
      await cambiarPrecio(user)
      const guardado = await guardar(user, 'Guardar Cambios')
      expect(guardado).toMatchObject({ price: 12 })
      noMandaElInventario(guardado)
    })

    it('sólo el nombre: no lo manda', async () => {
      const user = abrir(QUESO)
      await user.type(screen.getByDisplayValue('Queso extra'), ' doble')
      const guardado = await guardar(user, 'Guardar Cambios')
      expect(guardado).toMatchObject({ name: 'Queso extra doble' })
      noMandaElInventario(guardado)
    })

    it('cambiar la cantidad manda los cuatro', async () => {
      const user = abrir(QUESO)
      await user.clear(cantidad())
      await user.type(cantidad(), '45')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...EN_GRAMOS, quantityPerUnit: 45 })
    })

    it('cambiar la unidad manda los cuatro', async () => {
      const user = abrir(QUESO)
      elegirUnidad('Onza')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...EN_GRAMOS, unit: 'OUNCE' })
    })

    it('cambiar el modo manda los cuatro', async () => {
      const user = abrir(QUESO)
      await user.click(screen.getByRole('radio', { name: 'Sustitución' }))
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...EN_GRAMOS, inventoryMode: 'SUBSTITUTION' })
    })

    it('cambiar el ingrediente manda los cuatro', async () => {
      const user = abrir(QUESO)
      await cambiarQuesoPor(user, /Leche/)
      await user.type(cantidad(), '30')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...EN_GRAMOS, rawMaterialId: 'rm-leche', unit: 'LITER' })
    })

    it('cambiar cantidad y unidad y dejarlas como estaban: no lo manda', async () => {
      const user = abrir({ ...QUESO, unit: null })
      await user.clear(cantidad())
      await user.type(cantidad(), '30')
      elegirUnidad('Gramo')
      elegirUnidad('Kilogramo')
      await cambiarPrecio(user)
      noMandaElInventario(await guardar(user, 'Guardar Cambios'))
    })

    it('apagar «Rastrear Inventario» manda los cuatro en null', async () => {
      const user = abrir(QUESO)
      await user.click(rastrear())
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject(TODO_NULL)
    })

    it('prenderlo en uno sin ingrediente manda los cuatro', async () => {
      const user = abrir(SIN_INGREDIENTE)
      await user.click(rastrear())
      await user.click(screen.getByRole('radio', { name: 'Adición (Extra)' }))
      await elegirIngrediente(user, /Queso/)
      await user.type(cantidad(), '30')
      elegirUnidad('Gramo')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject(EN_GRAMOS)
    })

    // Al apagarlo la pantalla vacía el modo. Sin volver a elegirlo viajaría `null`, que para el SERVIDOR ya era «déjalo como está».
    it('apagarlo y prenderlo con los mismos datos: no lo manda', async () => {
      const user = abrir(QUESO)
      await user.click(rastrear())
      await user.click(rastrear())
      await elegirIngrediente(user, /Queso/)
      await user.type(cantidad(), '30')
      elegirUnidad('Gramo')
      await cambiarPrecio(user)
      noMandaElInventario(await guardar(user, 'Guardar Cambios'))
    })

    it.each([
      ['con ingrediente', QUESO],
      // Otra persona pudo ponerle uno mientras tanto, y el SERVIDOR rechaza que queden los dos.
      ['que se abrió sin ingrediente', SIN_INGREDIENTE],
    ])('ligar a un producto uno %s manda los cuatro en null', async (_, initialValues) => {
      const user = abrir(initialValues)
      await user.click(platillo())
      await user.click(await screen.findByRole('button', { name: /Papas/ }))
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...TODO_NULL, linkedProductId: 'p-papas' })
    })

    // El primer guardado pudo entrar aunque contestara error: lo que se abrió ya no dice qué hay en la base.
    it('si un cambio contestó error y se regresa al ingrediente de antes, sí lo manda', async () => {
      const user = abrir(QUESO)
      await cambiarQuesoPor(user, /Leche/)
      await user.type(cantidad(), '1')
      state.sinRespuesta = true
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ rawMaterialId: 'rm-leche' })
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled())
      state.sinRespuesta = false
      state.guardados.length = 0
      await quitarIngrediente(user, 'Leche')
      await elegirIngrediente(user, /Queso/)
      await user.type(cantidad(), '30')
      elegirUnidad('Gramo')
      expect(await guardar(user, 'Guardar Cambios')).toMatchObject({ ...EN_GRAMOS, linkedProductId: null })
    })

    it('«Veces» también: si subirlas contestó error y se regresan, sí las manda', async () => {
      const user = userEvent.setup()
      pintar(<EditModifier {...comunes} modifierId="mod-1" permiteRepetir initialValues={{ ...QUESO, maxQuantity: 3 }} />)
      const veces = screen.getByLabelText(i18n.t('menu:modifiers.repeat.maxQuantity'))
      await user.clear(veces)
      await user.type(veces, '5')
      state.sinRespuesta = true
      expect(await guardar(user, 'Guardar Cambios')).toHaveProperty('maxQuantity', 5)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled())
      state.sinRespuesta = false
      state.guardados.length = 0
      await user.clear(veces)
      await user.type(veces, '3')
      expect(await guardar(user, 'Guardar Cambios')).toHaveProperty('maxQuantity', 3)
    })

    it('si contestó error guardando sólo el precio, reintentar sigue sin mandarlo', async () => {
      const user = abrir(QUESO)
      await cambiarPrecio(user)
      state.sinRespuesta = true
      noMandaElInventario(await guardar(user, 'Guardar Cambios'))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled())
      state.guardados.length = 0
      noMandaElInventario(await guardar(user, 'Guardar Cambios'))
    })

    describe('uno ligado a un producto', () => {
      const LIGADO = {
        ...SIN_INGREDIENTE,
        linkedProductId: 'p-papas',
        linkedProduct: { id: 'p-papas', name: 'Papas', trackInventory: true, inventoryMethod: 'QUANTITY' as const, soldByWeight: false },
      }

      it('sólo el precio: no manda ni el inventario ni la liga', async () => {
        const user = abrir(LIGADO)
        await cambiarPrecio(user)
        const guardado = await guardar(user, 'Guardar Cambios')
        noMandaElInventario(guardado)
        expect(guardado).not.toHaveProperty('linkedProductId')
      })

      it('pasarlo a ingrediente manda los cuatro y quita la liga', async () => {
        const user = abrir(LIGADO)
        await user.click(rastrear())
        await elegirIngrediente(user, /Queso/)
        await user.type(cantidad(), '2')
        expect(await guardar(user, 'Guardar Cambios')).toMatchObject({
          rawMaterialId: 'rm-queso',
          quantityPerUnit: 2,
          unit: 'KILOGRAM',
          inventoryMode: null,
          linkedProductId: null,
        })
      })
    })
  })

  it('un extra sin unidad propia enseña la del ingrediente, que es en la que cuenta, y no sale como error', () => {
    editar(null)
    expect(selector()).toHaveTextContent('Kilogramo')
    expect(screen.queryByText(/no se convierte a la del ingrediente/)).not.toBeInTheDocument()
  })

  it('el aviso también está en inglés', async () => {
    await i18n.changeLanguage('en')
    editar('MILLILITER')
    expect(screen.getByText(/can't be converted/)).toBeInTheDocument()
    await i18n.changeLanguage('es')
  })
})
