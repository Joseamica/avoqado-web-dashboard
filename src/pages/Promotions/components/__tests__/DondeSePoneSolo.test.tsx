/**
 * hz:3d4be3d8:D3: «¿Dónde se pone solo?» en la página, el asistente y la ventana del cupón, con los campos y textos de verdad.
 * Lo que se cuida: la casilla nunca promete algo que el SERVIDOR rechaza, y nada se prende ni se manda sin que el dueño lo elija.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'
import type { Discount } from '@/types/discount'

const svc = vi.hoisted(() => ({ toast: vi.fn(), alCerrar: vi.fn(), createDiscount: vi.fn(), updateDiscount: vi.fn(), getDiscountPosDevices: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: svc.toast }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
const GRUPOS = vi.hoisted(() => [
  { value: 'g1', label: 'Frecuentes' },
  { value: 'g2', label: 'Vecinos' },
])
vi.mock('../../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [], categoryOptions: [], customerGroupOptions: GRUPOS, dayOptions: [], isLoading: false }),
}))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import DiscountForm from '../../DiscountForm'
import { CreateDiscountDialog } from '../CreateDiscountDialog'
import { DiscountWizard } from '../DiscountWizard'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

const campos = es.discounts.form.fields
const ayuda = es.discounts.form.hints.autoApplyInPos
const razones = es.discounts.form.autoApply.reasons
const EN_TODOS = 'Sin productos elegidos, se pone solo en todos.'
const MAS_DE_CERO = 'Escribe más de $0, o déjalo vacío si no tiene límite.'
/** Lo que queda junto a la casilla cuando un cambio la apagó y ya se puede prender otra vez. */
const seApago = (razon: string) => `Se apagó sola. ${razon} Ya la puedes prender otra vez.`

const pintar = (ui: ReactNode) => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(ui, {
    wrapper: ({ children }) => (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={cliente}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>
    ),
  })
}

const caja = () => screen.getByRole('switch', { name: 'Caja' })
/** «Activo», el último del último paso: su etiqueta no está ligada al interruptor. */
const activo = () => screen.getAllByRole('switch').slice(-1)[0]
const enLinea = () => screen.getByRole('switch', { name: 'Tienda en línea' })
// Por su `name`: la etiqueta de los campos de dinero apunta a un <div>, no al campo.
const campo = (nombre: keyof Discount) => document.querySelector<HTMLInputElement>(`input[name="${nombre}"]`)!
const escribir = (nombre: keyof Discount, valor: string) => fireEvent.change(campo(nombre), { target: { value: valor } })

const GUARDADO: Discount = {
  id: 'd1',
  venueId: 'v1',
  name: 'Martes',
  type: 'PERCENTAGE',
  value: 20,
  scope: 'ITEM',
  targetItemIds: ['p1'],
  isAutomatic: false,
  autoApplyInPos: false,
  priority: 0,
  requiresApproval: false,
  currentUses: 0,
  applyBeforeTax: true,
  modifyTaxBasis: true,
  isStackable: false,
  stackPriority: 0,
  active: true,
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
  fingerprint: 'h1',
}

/** Abre el asistente con un descuento guardado y llega al último paso, tocando lo que se pida en cada uno. */
const editar = async (
  cambio: Partial<Discount> = {},
  { enDatos, enAlcance, enReglas }: { enDatos?: () => unknown; enAlcance?: () => void; enReglas?: () => void } = {},
) => {
  pintar(<DiscountWizard open onOpenChange={svc.alCerrar} venueId="v1" editDiscount={{ ...GUARDADO, ...cambio }} />)
  await enDatos?.()
  await siguiente(es.discounts.wizard.step2.header)
  enAlcance?.()
  await siguiente(es.discounts.wizard.step3.header)
  enReglas?.()
  await siguiente(es.discounts.wizard.step4.header)
}
/** Las tarjetas de tipo y de alcance: su `id` es el valor. */
const elegir = (valor: string) => fireEvent.click(document.getElementById(valor)!)
const atras = async (titulo: string) => {
  fireEvent.click(screen.getByRole('button', { name: comunes.back }))
  await screen.findByText(titulo)
}
const siguiente = async (titulo: string) => {
  fireEvent.click(screen.getByRole('button', { name: comunes.next }))
  await screen.findByText(titulo)
}
const guardarEdicion = async () => {
  fireEvent.click(screen.getByRole('button', { name: comunes.save }))
  await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalled())
  // Como viaja: JSON quita lo que va undefined.
  return JSON.parse(JSON.stringify(svc.updateDiscount.mock.lastCall![2]))
}

/** Guardar sin haber cambiado nada: no se manda, no se anuncia un cambio y se cierra. */
const guardarSinCambios = async () => {
  fireEvent.click(screen.getByRole('button', { name: comunes.save }))
  await waitFor(() => expect(svc.alCerrar).toHaveBeenCalledWith(false))
  expect(svc.toast.mock.calls).toEqual([[{ title: 'No hay cambios para guardar' }]])
  expect(svc.updateDiscount).not.toHaveBeenCalled()
}

/** La página de crear, ya con un descuento que la caja sí puede poner sola (por productos, sin elegir ninguno). */
const crearEnLaPagina = async () => {
  pintar(<DiscountForm />)
  escribir('name', 'Martes')
  escribir('value', '20')
  fireEvent.change(screen.getAllByRole('combobox', { name: 'select' })[1], { target: { value: 'ITEM' } })
  await waitFor(() => expect(caja()).toBeEnabled())
}
const guardarPagina = () => fireEvent.click(screen.getByRole('button', { name: es.discounts.actions.save }))

const rechazo = (status: number, code: string, message: string) => ({ response: { status, data: { code, message } } })

beforeEach(() => {
  vi.clearAllMocks()
  svc.createDiscount.mockResolvedValue({ id: 'nuevo' })
  svc.updateDiscount.mockResolvedValue({ id: 'd1' })
  svc.getDiscountPosDevices.mockResolvedValue({ supporting: 2, notSupporting: [] })
})
afterEach(cleanup)

describe('«¿Dónde se pone solo?» al crear', () => {
  it('uno recién empezado (toda la cuenta) no deja marcar «Caja» y dice por qué; la tienda en línea sí', async () => {
    pintar(<DiscountForm />)
    escribir('value', '20')
    expect(screen.getByRole('group', { name: '¿Dónde se pone solo?' })).toHaveAccessibleDescription('Donde no lo marques, no se pone solo.')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.ALCANCE))
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()
    expect(enLinea()).toBeEnabled()
  })

  it('marcar «Caja» manda autoApplyInPos: true, sin prender la tienda en línea', async () => {
    await crearEnLaPagina()
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS}`)
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ autoApplyInPos: true, isAutomatic: false })
  })

  it('sin tocarla manda false', async () => {
    await crearEnLaPagina()
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ autoApplyInPos: false, isAutomatic: false })
  })

  it('poner compra mínima la apaga y enseña la razón; quitarla deja elegir otra vez, sin marcarla sola, y dice por qué se apagó', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    expect(caja()).toBeChecked()

    escribir('minPurchaseAmount', '100')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.COMPRA_MINIMA))
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()

    escribir('minPurchaseAmount', '')
    await waitFor(() => expect(caja()).toBeEnabled())
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS} ${seApago(razones.COMPRA_MINIMA)}`)
    expect(caja()).not.toBeChecked()

    // Es un aviso, no un error: se puede guardar así.
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ autoApplyInPos: false })
  })

  it('borrar el porcentaje para escribir otro no la apaga; dejarlo en 100 sí', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    escribir('value', '')
    expect(campo('value')).toHaveDisplayValue('')
    escribir('value', '15')
    await waitFor(() => expect(caja()).toBeChecked())

    escribir('value', '100')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.PORCENTAJE))
    expect(caja()).not.toBeChecked()
    escribir('value', '15')
    await waitFor(() => expect(caja()).toBeEnabled())
    expect(caja()).not.toBeChecked()
  })

  // «0.5» pasa por «0», que no se puede: se apagaba en ese instante y al terminar de escribir no quedaba ninguna razón a la vista.
  it('escribir «0.5» la apaga a medio camino y se queda dicho por qué, hasta que alguien toca la casilla', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    escribir('value', '0')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.PORCENTAJE))
    escribir('value', '0.5')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS} ${seApago(razones.PORCENTAJE)}`))
    expect(caja()).not.toBeChecked()
    expect(caja()).not.toBeInvalid() // un aviso, no un error

    fireEvent.click(caja())
    expect(caja()).toBeChecked()
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS}`)
    fireEvent.click(caja())
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS}`)
  })

  it('un descuento para un cupón no puede ir solo en la caja: se pone con su código', async () => {
    pintar(<CreateDiscountDialog venueId="v1" open onOpenChange={vi.fn()} onSuccess={vi.fn()} />)
    expect(await screen.findByRole('switch', { name: 'Caja' })).toBeDisabled()
    expect(caja()).toHaveAccessibleDescription(razones.CUPON)
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
  })

  it('en la página, marcar «Caja» dice qué cajas ya lo hacen', async () => {
    await crearEnLaPagina()
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
    fireEvent.click(caja())
    expect(await screen.findByText('Listo en tus 2 cajas.')).toBeInTheDocument()
    expect(svc.getDiscountPosDevices).toHaveBeenCalledWith('v1')
  })
})

describe('«¿Dónde se pone solo?» al editar (asistente)', () => {
  it('uno que ya tiene «Caja» enseña al llegar qué cajas lo hacen', async () => {
    await editar({ autoApplyInPos: true })
    expect(await screen.findByText('Listo en tus 2 cajas.')).toBeInTheDocument()
  })

  it('uno automático de antes sale con «Tienda en línea» y sin «Caja»; guardarlo igual no manda ninguno', async () => {
    await editar({ isAutomatic: true })
    expect(enLinea()).toBeChecked()
    expect(caja()).not.toBeChecked()
    expect(caja()).toBeEnabled()
    await guardarSinCambios()
  })

  it('uno ya marcado sale marcado, y desmarcarlo manda sólo eso', async () => {
    await editar({ autoApplyInPos: true })
    expect(caja()).toBeChecked()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false })
  })

  it('ponerle compra mínima la apaga antes de guardar y manda las dos cosas', async () => {
    await editar({ autoApplyInPos: true }, { enReglas: () => escribir('minPurchaseAmount', '100') })
    expect(caja()).not.toBeChecked()
    expect(caja()).toHaveAccessibleDescription(razones.COMPRA_MINIMA)
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false, minPurchaseAmount: 100 })
  })

  it.each([
    ['la compra mínima', 'minPurchaseAmount'],
    ['el máximo en pesos', 'maxDiscountAmount'],
    ['el tope de usos', 'maxTotalUses'],
    ['el tope por cliente', 'maxUsesPerCustomer'],
  ] as const)('quitarle %s que ya tenía deja marcarla y manda el campo vacío (null)', async (_que, tope) => {
    await editar(
      { [tope]: 50 },
      {
        enReglas: () => {
          escribir(tope, '')
          // Se queda vacío: antes volvía a enseñar el 50 ya borrado.
          expect(campo(tope)).toHaveDisplayValue('')
        },
      },
    )
    expect(caja()).toBeEnabled()
    expect(caja()).not.toBeChecked()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: true, [tope]: null, expectedFingerprint: 'h1' })
  })

  it.each(['maxDiscountAmount', 'minPurchaseAmount'] as const)('%s guardado en 0: guardar sin tocarlo no lo quita', async tope => {
    await editar({ [tope]: 0 })
    await guardarSinCambios()
  })

  it('un máximo guardado en 0 que nadie toca deja guardar lo demás', async () => {
    await editar({ maxDiscountAmount: 0 }, { enDatos: () => escribir('name', 'Miércoles') })
    expect(await guardarEdicion()).toEqual({ name: 'Miércoles' })
  })

  it.each([
    ['al crear', undefined],
    ['al editar', { ...GUARDADO, maxDiscountAmount: 50 }],
  ])('%s, un máximo de 0 pesos lo dice junto al campo y no deja seguir; al corregirlo se va el aviso y viaja', async (_caso, editDiscount) => {
    pintar(<DiscountWizard open onOpenChange={svc.alCerrar} venueId="v1" editDiscount={editDiscount} />)
    escribir('name', 'Martes')
    escribir('value', '20')
    await siguiente(es.discounts.wizard.step2.header)
    await siguiente(es.discounts.wizard.step3.header)
    escribir('maxDiscountAmount', '0')
    fireEvent.click(screen.getByRole('button', { name: comunes.next }))
    expect(await screen.findByText(MAS_DE_CERO)).toBeInTheDocument()
    expect(screen.getByText(es.discounts.wizard.step3.header)).toBeInTheDocument()

    escribir('maxDiscountAmount', '30')
    await waitFor(() => expect(screen.queryByText(MAS_DE_CERO)).toBeNull())
    await siguiente(es.discounts.wizard.step4.header)
    fireEvent.click(screen.getByRole('button', { name: editDiscount ? comunes.save : es.discounts.wizard.create }))
    const enviar = editDiscount ? svc.updateDiscount : svc.createDiscount
    await waitFor(() => expect(enviar).toHaveBeenCalled())
    expect(enviar.mock.lastCall!.slice(-1)[0]).toMatchObject({ maxDiscountAmount: 30 })
  })

  it('si regresa a corregir lo que la apagó, al volver sigue dicho por qué está apagada', async () => {
    await editar({ autoApplyInPos: true }, { enDatos: () => escribir('value', '100') })
    expect(caja()).toHaveAccessibleDescription(razones.PORCENTAJE)
    await atras(es.discounts.wizard.step3.header)
    await atras(es.discounts.wizard.step2.header)
    fireEvent.click(screen.getByRole('button', { name: comunes.back }))
    await waitFor(() => expect(campo('value')).toHaveDisplayValue('100'))
    escribir('value', '15')
    await siguiente(es.discounts.wizard.step2.header)
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    expect(caja()).toBeEnabled()
    expect(caja()).not.toBeChecked()
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${seApago(razones.PORCENTAJE)}`)
  })

  it('pasarlo de un grupo de clientes a productos le quita el grupo y deja marcar «Caja»', async () => {
    await editar({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' }, { enAlcance: () => elegir('ITEM') })
    expect(caja()).toBeEnabled()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ scope: 'ITEM', customerGroupId: null, autoApplyInPos: true, expectedFingerprint: 'h1' })
  })

  it('si se arrepiente y vuelve al grupo de clientes, el grupo se queda y «Caja» se apaga', async () => {
    await editar({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' }, { enAlcance: () => elegir('ITEM') })
    fireEvent.click(caja())
    expect(caja()).toBeChecked()
    await atras(es.discounts.wizard.step3.header)
    await atras(es.discounts.wizard.step2.header)
    elegir('CUSTOMER_GROUP')
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    await waitFor(() => expect(caja()).not.toBeChecked())
    expect(caja()).toHaveAccessibleDescription(razones.ALCANCE)
    await guardarSinCambios()
  })

  it('borrar el porcentaje se queda vacío y no deja seguir hasta escribir otro', async () => {
    await editar(
      {},
      {
        enDatos: async () => {
          escribir('value', '')
          expect(campo('value')).toHaveDisplayValue('')
          fireEvent.click(screen.getByRole('button', { name: comunes.next }))
          expect(await screen.findByText(es.discounts.form.validation.valueRequired)).toBeInTheDocument()
          escribir('value', '15')
        },
      },
    )
    expect(await guardarEdicion()).toEqual({ type: 'PERCENTAGE', value: 15 })
  })

  it('borrar el porcentaje y volverlo cortesía no manda un número vacío, que el SERVIDOR rechaza', async () => {
    await editar(
      {},
      {
        enDatos: () => {
          escribir('value', '')
          elegir('COMP')
        },
      },
    )
    const enviado = await guardarEdicion()
    expect(enviado).toMatchObject({ type: 'COMP' })
    expect(enviado).not.toHaveProperty('value')
  })

  it('pedir aprobación en el mismo paso la apaga con su razón', async () => {
    await editar({ autoApplyInPos: true })
    fireEvent.click(screen.getByRole('switch', { name: campos.requiresApproval }))
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.APROBACION))
    expect(caja()).not.toBeChecked()
  })

  it.each([
    ['con cupón activo', { hasActiveCoupon: true }, razones.CUPON],
    ['asignado a clientes', { hasAssignedCustomers: true }, razones.CLIENTES],
    ['con cantidad mínima guardada', { minQuantity: 3 }, razones.CANTIDAD_MINIMA],
    ['de un grupo de clientes', { customerGroupId: 'g1' }, razones.GRUPO],
  ])('%s: sale apagada con su razón, que sólo sabe el SERVIDOR, y guardar no manda nada', async (_caso, guardado, razon) => {
    await editar(guardado)
    expect(caja()).toBeDisabled()
    expect(caja()).toHaveAccessibleDescription(razon)
    await guardarSinCambios()
  })

  it('uno que llega marcado y ya no puede (tiene cupón) sale sin marcar, con su razón, y al guardar se quita', async () => {
    await editar({ autoApplyInPos: true, hasActiveCoupon: true })
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()
    expect(caja()).toHaveAccessibleDescription(razones.CUPON)
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false })
  })

  // hz:2eb4740a:D14: cuando la caja ponga solos más descuentos, una pestaña abierta desde antes seguirá con su lista vieja. Al cambiarle sólo
  // el nombre a uno de ésos, lo apagaba.
  describe('una pestaña vieja: ya venía marcado y su lista todavía dice que no se puede', () => {
    it.each([
      ['de monto fijo', { type: 'FIXED_AMOUNT', value: 10 }],
      ['de toda la cuenta', { scope: 'ORDER', targetItemIds: [] }],
      ['con compra mínima', { minPurchaseAmount: 100 }],
      ['con tope de usos', { maxTotalUses: 50 }],
      ['de un grupo de clientes', { scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' }],
    ] as const)('%s: cambiarle el nombre manda sólo el nombre y sigue marcado', async (_caso, regla) => {
      await editar({ autoApplyInPos: true, ...regla } as Partial<Discount>, { enDatos: () => escribir('name', 'Miércoles') })
      expect(caja()).toBeEnabled()
      expect(caja()).toBeChecked()
      expect(screen.queryByText(/Se apagó sola/)).toBeNull()
      // Esta lista no conoce la regla, así que tampoco sabe qué cajas la ponen: «Listo en tus 2 cajas» sería falso.
      expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
      expect(screen.queryByText(/Listo en tus/)).toBeNull()
      expect(await guardarEdicion()).toEqual({ name: 'Miércoles' })
    })

    it('cambiarle el monto tampoco lo apaga', async () => {
      await editar({ autoApplyInPos: true, type: 'FIXED_AMOUNT', value: 10 }, { enDatos: () => escribir('value', '15') })
      expect(caja()).toBeChecked()
      expect(await guardarEdicion()).toEqual({ value: 15, type: 'FIXED_AMOUNT' }) // el monto viaja con su tipo
    })

    it('si lo cambian a uno que su lista sí conoce, vuelve a decir qué cajas lo hacen', async () => {
      await editar({ autoApplyInPos: true, scope: 'ORDER' }, { enAlcance: () => elegir('ITEM') })
      expect(caja()).toBeChecked()
      expect(await screen.findByText('Listo en tus 2 cajas.')).toBeInTheDocument()
    })

    it('si el cambio de verdad no se puede, lo dice el SERVIDOR junto a la casilla y se puede quitar ahí mismo', async () => {
      svc.updateDiscount.mockRejectedValueOnce(rechazo(400, 'AUTO_POS_NO_APLICA', razones.APROBACION))
      await editar({ autoApplyInPos: true, type: 'FIXED_AMOUNT', value: 10 })
      fireEvent.click(screen.getByRole('switch', { name: campos.requiresApproval }))
      expect(await guardarEdicion()).toEqual({ requiresApproval: true })
      await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${razones.APROBACION}`))

      fireEvent.click(caja())
      fireEvent.click(screen.getByRole('button', { name: comunes.save }))
      await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalledTimes(2))
      expect(await guardarEdicion()).toEqual({ requiresApproval: true, autoApplyInPos: false })
    })
  })

  it('un descuento apagado puede seguir marcado', async () => {
    await editar({ autoApplyInPos: true, active: false })
    expect(caja()).toBeEnabled()
    expect(caja()).toBeChecked()
    await guardarSinCambios()
  })

  it('con un SERVIDOR que todavía no manda el campo no sale «Caja» ni se manda nada de ella', async () => {
    await editar({ autoApplyInPos: undefined })
    expect(screen.queryByRole('switch', { name: 'Caja' })).toBeNull()
    expect(enLinea()).toBeEnabled()
    await guardarSinCambios()
  })

  it('la prioridad sale con cualquiera de las dos marcada', async () => {
    await editar()
    expect(screen.queryByLabelText(campos.priority)).toBeNull()
    fireEvent.click(caja())
    expect(await screen.findByLabelText(campos.priority)).toBeInTheDocument()
    fireEvent.click(caja())
    await waitFor(() => expect(screen.queryByLabelText(campos.priority)).toBeNull())
    fireEvent.click(enLinea())
    expect(await screen.findByLabelText(campos.priority)).toBeInTheDocument()
  })
})

// El dueño quitó las horas, leyó «Descuento actualizado exitosamente» y no cambió nada: la caja seguiría rebajando sólo en su hora vieja.
describe('Quitar el horario de un descuento (asistente)', () => {
  const CON_HORARIO: Partial<Discount> = {
    validFrom: '2026-12-10T06:00:00.000Z',
    validUntil: '2026-12-21T05:59:59.999Z',
    daysOfWeek: [2],
    timeFrom: '16:00',
    timeUntil: '20:00',
  }
  const LAS_DOS_O_NINGUNA = 'Pon las dos horas, o deja las dos vacías.'
  const clicSiguiente = () => fireEvent.click(screen.getByRole('button', { name: comunes.next }))
  /** Hasta «Reglas», sin pasar de ahí. */
  const abrirEnReglas = async (cambio: Partial<Discount> = CON_HORARIO) => {
    pintar(<DiscountWizard open onOpenChange={svc.alCerrar} venueId="v1" editDiscount={{ ...GUARDADO, ...cambio }} />)
    await siguiente(es.discounts.wizard.step2.header)
    await siguiente(es.discounts.wizard.step3.header)
  }

  it('🔴 vaciar fechas, días y horas los quita de verdad', async () => {
    await editar(CON_HORARIO, {
      enReglas: () => {
        for (const c of ['validFrom', 'validUntil', 'timeFrom', 'timeUntil'] as const) escribir(c, '')
        fireEvent.click(screen.getByText('2').querySelector('button')!)
      },
    })
    expect(await guardarEdicion()).toEqual({ validFrom: null, validUntil: null, daysOfWeek: [], timeFrom: null, timeUntil: null })
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith({ title: es.discounts.toasts.updateSuccess }))
  })

  it('quitar sólo «Válido hasta» no manda lo demás del horario', async () => {
    await editar(CON_HORARIO, { enReglas: () => escribir('validUntil', '') })
    expect(await guardarEdicion()).toEqual({ validUntil: null })
  })

  it('cambiar otra cosa no manda nada del horario', async () => {
    await editar(CON_HORARIO, { enReglas: () => escribir('minPurchaseAmount', '100') })
    expect(await guardarEdicion()).toEqual({ minPurchaseAmount: 100 })
  })

  it('con todo su horario y sin tocar nada, no hay cambios', async () => {
    await editar(CON_HORARIO)
    await guardarSinCambios()
  })

  it.each(['timeFrom', 'timeUntil'] as const)('quitar sólo %s lo dice ahí mismo y no deja seguir', async hora => {
    await abrirEnReglas()
    escribir(hora, '')
    clicSiguiente()
    expect(await screen.findByText(LAS_DOS_O_NINGUNA)).toBeInTheDocument()
    expect(campo(hora)).toBeInvalid()

    // Vaciar la otra ya lo resuelve: el aviso se va en ese momento, no hasta «Siguiente».
    escribir(hora === 'timeFrom' ? 'timeUntil' : 'timeFrom', '')
    await waitFor(() => expect(screen.queryByText(LAS_DOS_O_NINGUNA)).toBeNull())
    await siguiente(es.discounts.wizard.step4.header)
    expect(await guardarEdicion()).toEqual({ timeFrom: null, timeUntil: null })
  })

  // El navegador entrega vacía una fecha a medio escribir («dd/12/2026»), y ahora vacía la quita.
  it.each(['next', 'back'] as const)('una fecha a medio escribir no cuenta como quitarla (%s): el navegador pide completarla', async boton => {
    await abrirEnReglas()
    escribir('validUntil', '')
    const avisa = vi.spyOn(campo('validUntil'), 'reportValidity')
    Object.defineProperty(campo('validUntil'), 'validity', { configurable: true, value: { badInput: true } })
    fireEvent.click(screen.getByRole('button', { name: comunes[boton] }))
    await waitFor(() => expect(avisa).toHaveBeenCalled())
    expect(screen.getByText(es.discounts.wizard.step3.header)).toBeInTheDocument()
  })

  it('vaciar la descripción también la quita, no dice «sin cambios»', async () => {
    await editar({ description: 'Sólo martes' }, { enDatos: () => fireEvent.change(screen.getByDisplayValue('Sólo martes'), { target: { value: '' } }) })
    expect(await guardarEdicion()).toEqual({ description: null })
  })

  it('al crear, lo vacío se omite', async () => {
    pintar(<DiscountWizard open onOpenChange={svc.alCerrar} venueId="v1" />)
    escribir('name', 'Martes')
    escribir('value', '20')
    await siguiente(es.discounts.wizard.step2.header)
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    fireEvent.click(screen.getByRole('button', { name: es.discounts.wizard.create }))
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    const enviado = JSON.parse(JSON.stringify(svc.createDiscount.mock.lastCall![1]))
    for (const c of ['description', 'validFrom', 'validUntil', 'daysOfWeek', 'timeFrom', 'timeUntil']) expect(enviado).not.toHaveProperty(c)
  })
})

// Sin grupo, el SERVIDOR lo aplica a todos: el alcance diría «Grupo de Clientes» y no limitaría a nadie.
describe('«Grupo de Clientes» pide elegir el grupo (asistente)', () => {
  const ELIGE_UNO = 'Selecciona un grupo de clientes.'
  const clicSiguiente = () => fireEvent.click(screen.getByRole('button', { name: comunes.next }))
  const elegirGrupo = (id: string) => fireEvent.change(screen.getByRole('combobox', { name: 'select' }), { target: { value: id } })
  const abrirEnAlcance = async (editDiscount?: Partial<Discount>) => {
    pintar(
      <DiscountWizard open onOpenChange={svc.alCerrar} venueId="v1" editDiscount={editDiscount && { ...GUARDADO, ...editDiscount }} />,
    )
    if (!editDiscount) {
      escribir('name', 'Martes')
      escribir('value', '20')
    }
    await siguiente(es.discounts.wizard.step2.header)
  }
  const seQuedaYLoDice = async () => {
    clicSiguiente()
    expect(await screen.findByText(ELIGE_UNO)).toBeInTheDocument()
    expect(screen.getByText(es.discounts.wizard.step2.header)).toBeInTheDocument()
  }

  it('al editar: sin grupo no avanza; al elegirlo se va el aviso y viaja con el alcance', async () => {
    await abrirEnAlcance({})
    elegir('CUSTOMER_GROUP')
    await seQuedaYLoDice()
    elegirGrupo('g2')
    await waitFor(() => expect(screen.queryByText(ELIGE_UNO)).toBeNull())
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    expect(await guardarEdicion()).toEqual({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g2' })
  })

  it('al crear: sin grupo no avanza; con otro alcance sí', async () => {
    await abrirEnAlcance()
    elegir('CUSTOMER_GROUP')
    await seQuedaYLoDice()
    elegir('ORDER')
    await siguiente(es.discounts.wizard.step3.header)
  })

  // Al borrar un grupo, el SERVIDOR deja su descuento con el alcance y sin grupo.
  it.each([
    ['otro grupo', () => elegirGrupo('g2'), { customerGroupId: 'g2' }],
    ['otro alcance', () => elegir('ORDER'), { scope: 'ORDER' }],
  ])('uno guardado cuyo grupo se borró sale con %s', async (_caso, salir, enviado) => {
    await abrirEnAlcance({ scope: 'CUSTOMER_GROUP', customerGroupId: undefined })
    await seQuedaYLoDice()
    salir()
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    expect(await guardarEdicion()).toEqual(enviado)
  })
})

// La página y la ventana del cupón son un solo formulario: las mismas reglas que el asistente.
describe('El grupo, las dos horas y un máximo de más de $0 también se piden en la página y en la ventana del cupón', () => {
  const ELIGE_UNO = 'Selecciona un grupo de clientes.'
  const LAS_DOS_O_NINGUNA = 'Pon las dos horas, o deja las dos vacías.'
  const lista = (n: number) => screen.getAllByRole('combobox', { name: 'select' })[n]
  const DONDE = [
    ['la página', () => <DiscountForm />, es.discounts.actions.save],
    [
      'la ventana del cupón',
      () => <CreateDiscountDialog venueId="v1" open onOpenChange={vi.fn()} onSuccess={vi.fn()} />,
      es.discounts.actions.create,
    ],
  ] as const

  it.each(DONDE)('%s: sin grupo no guarda y lo dice; al elegirlo se va el aviso y viaja', async (_donde, ui, boton) => {
    pintar(ui())
    escribir('name', 'Martes')
    escribir('value', '20')
    fireEvent.change(lista(1), { target: { value: 'CUSTOMER_GROUP' } })
    fireEvent.click(screen.getByRole('button', { name: boton }))
    expect(await screen.findByText(ELIGE_UNO)).toBeInTheDocument()
    expect(svc.createDiscount).not.toHaveBeenCalled()

    fireEvent.change(lista(2), { target: { value: 'g2' } })
    await waitFor(() => expect(screen.queryByText(ELIGE_UNO)).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g2' })
  })

  it.each(DONDE)('%s: con una sola hora no guarda y lo dice; vaciarla lo resuelve ahí mismo', async (_donde, ui, boton) => {
    pintar(ui())
    escribir('name', 'Martes')
    escribir('value', '20')
    escribir('timeFrom', '16:00')
    fireEvent.click(screen.getByRole('button', { name: boton }))
    expect(await screen.findByText(LAS_DOS_O_NINGUNA)).toBeInTheDocument()
    expect(campo('timeUntil')).toBeInvalid()
    expect(svc.createDiscount).not.toHaveBeenCalled()

    escribir('timeFrom', '')
    await waitFor(() => expect(screen.queryByText(LAS_DOS_O_NINGUNA)).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
  })

  it.each(DONDE)('%s: con un máximo de 0 pesos no guarda y lo dice; vacío es sin límite', async (_donde, ui, boton) => {
    pintar(ui())
    escribir('name', 'Martes')
    escribir('value', '20')
    escribir('maxDiscountAmount', '0')
    fireEvent.click(screen.getByRole('button', { name: boton }))
    expect(await screen.findByText(MAS_DE_CERO)).toBeInTheDocument()
    expect(campo('maxDiscountAmount')).toBeInvalid()
    expect(svc.createDiscount).not.toHaveBeenCalled()

    escribir('maxDiscountAmount', '')
    await waitFor(() => expect(screen.queryByText(MAS_DE_CERO)).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1].maxDiscountAmount).toBeUndefined()
  })
})

const quitar = (...productos: string[]) => productos.forEach(p => fireEvent.click(screen.getByText(p).querySelector('button')!))

// Lista vacía = todos los productos: hay que guardarlo, y decir que la caja lo pondrá sola en todos.
describe('Productos elegidos y «Caja» (asistente)', () => {
  it('vaciar la lista la guarda vacía', async () => {
    await editar({ autoApplyInPos: true }, { enAlcance: () => quitar('p1') })
    expect(await guardarEdicion()).toEqual({ targetItemIds: [] })
  })

  it('sin productos, «Caja» avisa que se pone solo en todos', async () => {
    await editar({}, { enAlcance: () => quitar('p1') })
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS}`)
  })

  it.each([
    ['con productos elegidos', {}, ayuda],
    ['por categorías', { scope: 'CATEGORY' as const, targetItemIds: [], targetCategoryIds: ['c1'] }, ayuda],
    ['sin productos, pero ya no se puede poner solo', { targetItemIds: [], hasActiveCoupon: true }, razones.CUPON],
  ])('%s no lo dice', async (_caso, cambio, texto) => {
    await editar(cambio)
    expect(caja()).toHaveAccessibleDescription(texto)
  })
})

// Con dos personas a la vez: `dosPersonasEditanElDescuento.test.tsx` (hz:3d4be3d8:D3).
describe('Editar manda sólo lo que cambió; quien prende «Caja» o «Activo», también la huella de lo que abrió (asistente)', () => {
  const HORA_FELIZ: Partial<Discount> = {
    // El desde es de los de antes, a las 00:00 UTC: en México cae el día anterior, y convertirlo otra vez lo movería.
    validFrom: '2026-12-01T00:00:00.000Z',
    validUntil: '2026-12-21T05:59:59.999Z',
    daysOfWeek: [2, 4],
    timeFrom: '16:00',
    timeUntil: '20:00',
  }

  it.each([
    ['«Caja»', [caja], { autoApplyInPos: true }],
    ['«Activo»', [activo], { active: true }],
    ['los dos', [caja, activo], { autoApplyInPos: true, active: true }],
  ])('%s, en uno con horario y prioridad', async (_caso, interruptores, enviado) => {
    await editar({ ...HORA_FELIZ, active: false, priority: 3 })
    for (const interruptor of interruptores) fireEvent.click(interruptor())
    expect(await guardarEdicion()).toEqual({ ...enviado, expectedFingerprint: 'h1' })
  })

  it('junto con otro cambio, viajan los dos', async () => {
    await editar(HORA_FELIZ, { enReglas: () => escribir('validUntil', '2026-12-31') })
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ validUntil: '2027-01-01T05:59:59.999Z', autoApplyInPos: true, expectedFingerprint: 'h1' })
  })

  it('con un SERVIDOR que todavía no la manda, sólo viaja el interruptor', async () => {
    await editar({ active: false, fingerprint: undefined })
    fireEvent.click(activo())
    expect(await guardarEdicion()).toEqual({ active: true })
  })

  it.each([
    ['apagado', { active: false }],
    ['de los que ya se ponen solos', { ...HORA_FELIZ, autoApplyInPos: true }],
  ])('sin prender ninguno, cambiarle el nombre a uno %s sólo manda el nombre', async (_caso, guardado) => {
    await editar(guardado, { enDatos: () => escribir('name', 'Miércoles') })
    expect(await guardarEdicion()).toEqual({ name: 'Miércoles' })
  })

  it('apagar «Activo» sólo manda eso', async () => {
    await editar({ autoApplyInPos: true })
    fireEvent.click(activo())
    expect(await guardarEdicion()).toEqual({ active: false })
  })

  it('si ya estaba prendida, sólo viaja lo que cambió', async () => {
    await editar({ ...HORA_FELIZ, autoApplyInPos: true }, { enDatos: () => escribir('value', '15') })
    expect(caja()).toBeChecked()
    expect(await guardarEdicion()).toEqual({ type: 'PERCENTAGE', value: 15 })
  })

  it('si alguien más lo guardó en ese instante, sale el mensaje del SERVIDOR y el asistente sigue abierto', async () => {
    const CRUZADO = 'Alguien más lo cambió mientras lo editabas; vuelve a abrirlo e inténtalo otra vez'
    svc.updateDiscount.mockRejectedValueOnce(rechazo(409, 'CONFLICT', CRUZADO))
    await editar()
    fireEvent.click(caja())
    await guardarEdicion()
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(expect.objectContaining({ description: CRUZADO, variant: 'destructive' })))
    expect(caja()).toHaveAccessibleDescription(ayuda)
    expect(svc.alCerrar).not.toHaveBeenCalled()
  })
})

// En un 2×1, una lista vacía es «cualquier producto»: vaciarla es un cambio de verdad.
describe('Vaciar las listas de un «Compra X, Lleva Y» (asistente)', () => {
  const DOS_POR_UNO: Partial<Discount> = {
    scope: 'QUANTITY',
    targetItemIds: [],
    buyQuantity: 1,
    getQuantity: 1,
    getDiscountPercent: 100,
    buyItemIds: ['p1'],
    getItemIds: ['p2'],
  }

  it.each([
    ['las dos', ['p1', 'p2'], { buyItemIds: [], getItemIds: [] }],
    ['sólo la de compra', ['p1'], { buyItemIds: [] }],
    ['sólo la de lo que se lleva', ['p2'], { getItemIds: [] }],
  ])('%s', async (_caso, productos, enviado) => {
    await editar(DOS_POR_UNO, { enAlcance: () => quitar(...productos) })
    expect(await guardarEdicion()).toEqual(enviado)
  })

  it('sin tocarlas no hay cambios', async () => {
    await editar(DOS_POR_UNO)
    await guardarSinCambios()
  })
})

// El aviso vivía entre los errores del formulario, y cualquier intento de guardar los borra: «Caja» se quedaba apagada sin decirlo.
describe('Un guardado que falla no se lleva el aviso de que «Caja» se apagó', () => {
  const FALLAS = [
    ['el SERVIDOR no acepta un dato (400)', rechazo(400, 'OTRO', 'Elige al menos una categoría')],
    ['alguien más lo cambió (409)', rechazo(409, 'CONFLICT', 'Alguien más lo cambió mientras lo editabas')],
    ['se cayó la red', new Error('Network Error')],
  ] as const
  /** En el último paso: pedir aprobación la apaga, y quitarla deja prenderla otra vez. */
  const seApagaYSeDeshace = async () => {
    const aprobacion = screen.getByRole('switch', { name: campos.requiresApproval })
    fireEvent.click(aprobacion)
    await waitFor(() => expect(caja()).toBeDisabled())
    fireEvent.click(aprobacion)
    await waitFor(() => expect(caja()).toBeEnabled())
  }

  it.each(FALLAS)('asistente: %s', async (_falla, error) => {
    svc.updateDiscount.mockRejectedValueOnce(error)
    await editar({ autoApplyInPos: true })
    await seApagaYSeDeshace()
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false })
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${seApago(razones.APROBACION)}`)
  })

  it('página: sin nombre no guarda y el aviso sigue; tocar «Tienda en línea» no lo quita, y no viaja al SERVIDOR', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    escribir('value', '0')
    await waitFor(() => expect(caja()).toBeDisabled())
    escribir('value', '20')
    await waitFor(() => expect(caja()).toBeEnabled())
    escribir('name', '')
    guardarPagina()
    expect(await screen.findByText(es.discounts.form.validation.nameRequired)).toBeInTheDocument()
    const dicho = `${ayuda} ${EN_TODOS} ${seApago(razones.PORCENTAJE)}`
    expect(caja()).toHaveAccessibleDescription(dicho)
    fireEvent.click(enLinea())
    expect(caja()).toHaveAccessibleDescription(dicho)

    escribir('name', 'Martes')
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(JSON.stringify(svc.createDiscount.mock.lastCall![1])).not.toContain('PORCENTAJE')
  })

  it('ventana del cupón: ahí «Caja» no se puede prender, y tras una falla sigue diciendo por qué', async () => {
    svc.createDiscount.mockRejectedValueOnce(FALLAS[1][1])
    pintar(<CreateDiscountDialog venueId="v1" open onOpenChange={vi.fn()} onSuccess={vi.fn()} />)
    escribir('name', 'Martes')
    escribir('value', '20')
    fireEvent.click(screen.getByRole('button', { name: es.discounts.actions.create }))
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(caja()).toBeDisabled()
    expect(caja()).toHaveAccessibleDescription(razones.CUPON)
  })

  it('al volver a abrir el asistente ya no sale: era de la vez pasada', async () => {
    const asistente = (open: boolean) => (
      <DiscountWizard open={open} onOpenChange={svc.alCerrar} venueId="v1" editDiscount={{ ...GUARDADO, autoApplyInPos: true }} />
    )
    const { rerender } = pintar(asistente(true))
    const alUltimoPaso = async () => {
      await siguiente(es.discounts.wizard.step2.header)
      await siguiente(es.discounts.wizard.step3.header)
      await siguiente(es.discounts.wizard.step4.header)
    }
    await alUltimoPaso()
    await seApagaYSeDeshace()
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${seApago(razones.APROBACION)}`)
    rerender(asistente(false))
    rerender(asistente(true))
    await alUltimoPaso()
    expect(caja()).toBeChecked()
    expect(screen.queryByText(/Se apagó sola/)).toBeNull()
  })
})

describe('Si el SERVIDOR la rechaza, lo dice junto a la casilla', () => {
  const NO_APLICA = [400, 'AUTO_POS_NO_APLICA', razones.CUPON] as const
  const TOPE = [409, 'AUTO_POS_TOPE', 'Ya tienes 200 descuentos que se ponen solos: apaga uno.'] as const

  it.each([NO_APLICA, TOPE])('página, %s %s: conserva lo escrito y deja guardar otra vez', async (status, code, mensaje) => {
    svc.createDiscount.mockRejectedValueOnce(rechazo(status, code, mensaje))
    await crearEnLaPagina()
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS} ${mensaje}`))
    expect(caja()).toBeChecked()
    expect(campo('name')).toHaveDisplayValue('Martes')

    fireEvent.click(caja())
    await waitFor(() => expect(screen.queryByText(mensaje)).toBeNull())
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalledTimes(2))
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ name: 'Martes', autoApplyInPos: false })
  })

  it.each([NO_APLICA, TOPE])(
    'asistente, %s %s: se queda en el paso, conserva la casilla y deja guardar otra vez',
    async (status, code, mensaje) => {
      svc.updateDiscount.mockRejectedValueOnce(rechazo(status, code, mensaje))
      await editar()
      fireEvent.click(caja())
      await guardarEdicion()
      await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${mensaje}`))
      expect(caja()).toBeChecked()

      fireEvent.click(caja())
      await waitFor(() => expect(screen.queryByText(mensaje)).toBeNull())
      fireEvent.click(caja())
      fireEvent.click(screen.getByRole('button', { name: comunes.save }))
      await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalledTimes(2))
    },
  )

  it('si después una edición la apaga, el rechazo viejo ya no sale junto a ella', async () => {
    svc.updateDiscount.mockRejectedValueOnce(rechazo(...TOPE))
    await editar()
    fireEvent.click(caja())
    await guardarEdicion()
    expect(await screen.findByText(TOPE[2])).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: campos.requiresApproval }))
    await waitFor(() => expect(caja()).not.toBeChecked())
    expect(caja()).toHaveAccessibleDescription(razones.APROBACION)
    expect(screen.queryByText(TOPE[2])).toBeNull()
  })

  it('otro error no se le achaca a la casilla', async () => {
    svc.createDiscount.mockRejectedValueOnce(rechazo(400, 'OTRO', 'Elige al menos una categoría'))
    await crearEnLaPagina()
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Elige al menos una categoría' })))
    expect(caja()).toHaveAccessibleDescription(`${ayuda} ${EN_TODOS}`)
  })
})
