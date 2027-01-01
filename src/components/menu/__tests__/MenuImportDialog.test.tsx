/**
 * Variantes, bloque 5 (V8): lo que el import hizo con las familias se ve al terminar (no sólo «se importó»). `t` pega los valores con «:».
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/locales/en/menuImport.json'
import es from '@/locales/es/menuImport.json'

const estables = vi.hoisted(() => ({
  i18n: {
    // El diálogo también llama `t(clave, 'texto por defecto')`: un texto suelto no se pega a la clave.
    t: (k: string, o?: Record<string, unknown> | string) =>
      typeof o === 'object'
        ? [k, ...Object.entries(o).flatMap(([c, v]) => (c === 'defaultValue' ? [] : [String(v)]))].join(':')
        : k,
    i18n: { language: 'es' },
  },
}))
const importar = vi.hoisted(() => ({ previewCSV: vi.fn(), parseRawCSV: vi.fn(), importMenu: vi.fn() }))
const menu = vi.hoisted(() => ({ getMenuCategories: vi.fn(), getProducts: vi.fn(), getModifierGroups: vi.fn() }))
const avisos = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/menuImport.service', async o => ({ ...(await o<object>()), ...importar }))
vi.mock('@/services/menu.service', async o => ({ ...(await o<object>()), ...menu }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: avisos.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', name: 'Centro', organizationId: 'o1' } }) }))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))

import { tieneFamilias } from '@/services/menuImport.service'
import { MenuImportDialog, ResumenDeFamilias } from '../MenuImportDialog'

describe('ResumenDeFamilias', () => {
  it('el resumen del import muestra familias creadas y filas rechazadas', () => {
    const stats = {
      categories: 1,
      products: 4,
      modifierGroups: 0,
      modifiers: 0,
      familiasCreadas: 2,
      tallasEnFamilias: 5,
      filasConFamiliaSinPlan: 0,
      sueltosQueYaExistian: 1,
      variantesDeFamiliaReemplazada: 0,
      filasDeFamiliaRechazadas: {
        total: 60,
        ejemplos: [{ sku: 'P-M', name: 'Playera M', motivo: 'Le falta el valor de «Color».' }],
      },
    }
    expect(tieneFamilias(stats)).toBe(true)
    render(<ResumenDeFamilias stats={stats} />)
    expect(screen.getByText('resumen.familiasCreadas:2')).toBeInTheDocument()
    expect(screen.getByText('resumen.tallasEnFamilias:5')).toBeInTheDocument()
    expect(screen.getByText('resumen.sueltosQueYaExistian:1')).toBeInTheDocument()
    expect(screen.queryByText(/resumen\.filasConFamiliaSinPlan/)).not.toBeInTheDocument()
    expect(screen.getByText('resumen.rechazadas:60')).toBeInTheDocument()
    expect(screen.getByText('P-M · Playera M')).toBeInTheDocument()
    expect(screen.getByText('Le falta el valor de «Color».')).toBeInTheDocument()
    // el server manda hasta 50 ejemplos: lo que no vino se dice, no se esconde
    expect(screen.getByText('resumen.rechazadasOcultas:59')).toBeInTheDocument()
  })

  it('un import sin familias no cambia: no hay resumen que mostrar', () => {
    expect(tieneFamilias({ categories: 1, products: 2, modifierGroups: 0, modifiers: 0 })).toBe(false)
    expect(tieneFamilias(undefined)).toBe(false)
  })

  it('es y en tienen los mismos textos del resumen y de los campos nuevos', () => {
    expect(Object.keys(en.resumen).sort()).toEqual(Object.keys(es.resumen).sort())
    expect(Object.keys(en.preview).sort()).toEqual(Object.keys(es.preview).sort())
    expect(Object.keys(en.validation.fila).sort()).toEqual(Object.keys(es.validation.fila).sort())
    for (const k of ['family', 'option1Name', 'option1Value', 'option2Name', 'option2Value', 'option3Name', 'option3Value'] as const) {
      expect(es.mapping.fields[k].label).toBeTruthy()
      expect(en.mapping.fields[k].label).toBeTruthy()
    }
  })
})

describe('MenuImportDialog — familias de punta a punta', () => {
  const HEADERS = ['name', 'sku', 'price', 'category', 'Familia', 'Opción 1', 'Valor 1']
  const filas = [
    { name: 'Playera S', sku: 'P-S', price: '199', category: 'Ropa', Familia: 'Playera', 'Opción 1': 'Talla', 'Valor 1': 'S' },
    { name: 'Playera M', sku: 'P-M', price: '199', category: 'Ropa', Familia: 'Playera', 'Opción 1': 'Talla', 'Valor 1': '' },
  ]
  beforeEach(() => {
    importar.previewCSV.mockResolvedValue({ headers: HEADERS, data: filas })
    importar.parseRawCSV.mockResolvedValue({ data: filas, filas: [] })
    menu.getMenuCategories.mockResolvedValue([])
    menu.getProducts.mockResolvedValue([])
    menu.getModifierGroups.mockResolvedValue([])
  })
  async function hastaVistaPrevia() {
    const onOpenChange = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MenuImportDialog open onOpenChange={onOpenChange} />
      </QueryClientProvider>,
    )
    fireEvent.change(document.getElementById('csv-upload')!, { target: { files: [new File(['x'], 'menu.csv', { type: 'text/csv' })] } })
    fireEvent.click(await screen.findByRole('button', { name: 'actions.next' }))
    await screen.findByText('validation.valid')
    return { onOpenChange }
  }
  const botonImportar = () => screen.queryByRole('button', { name: 'actions.import' })

  it('«reemplazar» con filas de familia malas (400): lista cada fila con su motivo, quita «Importar» y el diálogo no se cierra', async () => {
    importar.importMenu.mockRejectedValue({
      response: {
        status: 400,
        data: {
          code: 'MENU_IMPORT_FAMILY_ROWS_REJECTED',
          message: 'Algunas filas de familia no se pueden importar; corrígelas y vuelve a intentar. El menú no se reemplazó.',
          details: { filasDeFamiliaRechazadas: { total: 1, ejemplos: [{ sku: 'P-M', name: 'Playera M', motivo: 'Le falta el valor de «Talla».' }] } },
        },
      },
    })
    const { onOpenChange } = await hastaVistaPrevia()
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(botonImportar()!)
    expect(await screen.findByText('errors.familyRowsRejected')).toBeInTheDocument()
    expect(screen.getByText('P-M · Playera M: Le falta el valor de «Talla».')).toBeInTheDocument()
    expect(botonImportar()).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    // viajó en modo reemplazar, con la familia de cada fila (la de valor vacío también: la rechaza el server, no entra suelta)
    const [venueId, categorias, modo] = importar.importMenu.mock.calls[0]
    expect([venueId, modo]).toEqual(['v1', 'replace'])
    expect(categorias[0].products.map((x: { family?: unknown }) => x.family)).toEqual([
      { name: 'Playera', options: [{ name: 'Talla', value: 'S' }] },
      { name: 'Playera', options: [{ name: 'Talla', value: '' }] },
    ])
  })

  it('un import que creó familias se queda abierto con el resumen y «Listo» lo cierra', async () => {
    importar.importMenu.mockResolvedValue({
      success: true,
      message: 'ok',
      stats: { categories: 1, products: 2, modifierGroups: 0, modifiers: 0, familiasCreadas: 1, tallasEnFamilias: 2, filasDeFamiliaRechazadas: { total: 0, ejemplos: [] } },
    })
    const { onOpenChange } = await hastaVistaPrevia()
    fireEvent.click(botonImportar()!)
    expect(await screen.findByText('resumen.familiasCreadas:1')).toBeInTheDocument()
    expect(screen.getByText('resumen.tallasEnFamilias:2')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'resumen.cerrar' }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('«Reemplazar» o no, antes de importar dice qué entra a la agenda y qué tipo no existe; y lo manda con su tipo y su duración (hz:b195e782:D1)', async () => {
    const conTipos = [
      { name: 'Corte', sku: 'C-1', price: '350', category: 'Cabello', type: 'APPOINTMENTS_SERVICE', duration: '45' },
      { name: 'Yoga', sku: 'Y-1', price: '200', category: 'Clases', type: 'CLASS', duration: '' },
      { name: 'Blusa', sku: 'B-1', price: '300', category: 'Ropa', type: 'Blusas', duration: '' },
    ]
    importar.previewCSV.mockResolvedValue({ headers: Object.keys(conTipos[0]), data: conTipos })
    importar.parseRawCSV.mockResolvedValue({ data: conTipos, filas: [] })
    importar.importMenu.mockClear().mockResolvedValue({ success: true, message: 'ok' })
    await hastaVistaPrevia()
    expect(screen.getByText('tipos.agenda:tipos.APPOINTMENTS_SERVICE:1, tipos.CLASS:1')).toBeInTheDocument()
    expect(screen.getByText('tipos.desconocidos:1:Blusas')).toBeInTheDocument()
    expect(screen.queryByText(/tipos\.sinDuracion/)).not.toBeInTheDocument()
    fireEvent.click(botonImportar()!)
    await waitFor(() => expect(importar.importMenu).toHaveBeenCalled())
    const enviados = importar.importMenu.mock.calls[0][1].flatMap((c: { products: object[] }) => c.products)
    expect(enviados.map((p: { type: string; duration?: number }) => [p.type, p.duration])).toEqual([
      ['APPOINTMENTS_SERVICE', 45],
      ['CLASS', undefined],
      ['FOOD', undefined],
    ])
  })

  it('un archivo de comida no enseña ningún aviso de tipos', async () => {
    await hastaVistaPrevia()
    expect(screen.queryByText('preview.sinExistencias')).not.toBeInTheDocument()
    expect(screen.queryByText(/^tipos\./)).not.toBeInTheDocument()
  })

  it('un archivo con existencias dice que ésas no se importan, y manda sus alérgenos (hz:274c81db:D1)', async () => {
    const conExistencias = [{ name: 'Latte', sku: 'LAT', price: '65', category: 'Bebidas', allergens: 'dairy', current_stock: '12' }]
    importar.previewCSV.mockResolvedValue({ headers: Object.keys(conExistencias[0]), data: conExistencias })
    importar.parseRawCSV.mockResolvedValue({ data: conExistencias, filas: [] })
    importar.importMenu.mockClear().mockResolvedValue({ success: true, message: 'ok' })
    await hastaVistaPrevia()
    expect(screen.getByText('preview.sinExistencias')).toBeInTheDocument()
    fireEvent.click(botonImportar()!)
    await waitFor(() => expect(importar.importMenu).toHaveBeenCalled())
    expect(importar.importMenu.mock.calls[0][1][0].products).toEqual([
      { name: 'Latte', sku: 'LAT', price: 65, type: 'FOOD', allergens: ['dairy'] },
    ])
  })

  describe('el precio de un modificador que ya existe (hz:2cf27d4c:D2): lo pregunta el SERVIDOR', () => {
    const fila = { ...filas[0], Familia: '', 'Opción 1': '', 'Valor 1': '' }
    const mediano = { id: 'm1', grupo: 'Tamaño', extra: 'Mediano', precio: 15, precioDelArchivo: 20, productos: 3 }
    const pregunta = (...precios: object[]) => ({
      response: { status: 409, data: { code: 'MENU_IMPORT_PRICES_TO_CONFIRM', message: 'Revísalos.', details: { precios, vista: precios.length ? `v${JSON.stringify(precios).length}${(precios[0] as { precio: number }).precio}` : '' } } },
    })
    const vistos = () => importar.importMenu.mock.calls.map(c => c[3])
    const botonConPrecios = (n: number) => screen.findByRole('button', { name: `actions.importPrecios:${n}` })
    /** Ya con la pausa cumplida: se puede tocar. */
    const listo = async (n: number) => {
      const boton = await botonConPrecios(n)
      await waitFor(() => expect(boton).toBeEnabled(), { timeout: 2000 })
      return boton
    }
    beforeEach(() => {
      importar.parseRawCSV.mockResolvedValue({ data: [fila], filas: [] })
      importar.importMenu.mockReset().mockResolvedValue({ success: true, message: 'ok' })
      avisos.toast.mockClear()
    })

    it('🔴 enseña cada precio de hoy y el del archivo, sin decir que importó, y con el segundo toque manda justo lo que se vio', async () => {
      importar.importMenu.mockRejectedValueOnce(pregunta(mediano))
      const { onOpenChange } = await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      const boton = await listo(1)
      expect(screen.getByText('preview.precios:1')).toBeInTheDocument()
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled() // en un teléfono queda fuera de la vista
      expect(screen.getByText('Tamaño · Mediano')).toBeInTheDocument()
      expect(screen.getByText('preview.precio:3:$15.00:$20.00')).toBeInTheDocument()
      expect(avisos.toast).not.toHaveBeenCalled()
      expect(onOpenChange).not.toHaveBeenCalled()
      fireEvent.click(boton)
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
      expect(vistos()).toEqual(['', pregunta(mediano).response.data.details.vista])
    })

    it('🔴 si alguien lo cambió mientras se revisaba, dice que la lista cambió y pregunta otra vez con la de ahora', async () => {
      importar.importMenu.mockRejectedValueOnce(pregunta(mediano)).mockRejectedValueOnce(pregunta({ ...mediano, precio: 18 }))
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      expect(screen.queryByText('preview.preciosDeNuevo')).not.toBeInTheDocument()
      fireEvent.click(await listo(1))
      expect(await screen.findByText('preview.precio:3:$18.00:$20.00')).toBeInTheDocument()
      expect(screen.getByText('preview.preciosDeNuevo')).toBeInTheDocument()
      fireEvent.click(await listo(1))
      await waitFor(() => expect(importar.importMenu).toHaveBeenCalledTimes(3))
      expect(vistos()[2]).toBe(pregunta({ ...mediano, precio: 18 }).response.data.details.vista)
    })

    it('🔴 si lo aceptado ya no cambia ningún precio, lo dice y el botón vuelve a ser «Importar» (Codex r4 #2)', async () => {
      importar.importMenu.mockRejectedValueOnce(pregunta(mediano)).mockRejectedValueOnce(pregunta())
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      fireEvent.click(await listo(1))
      expect(await screen.findByText('preview.preciosNinguno')).toBeInTheDocument()
      expect(screen.queryByText(/^preview\.precios:/)).not.toBeInTheDocument()
      await waitFor(() => expect(botonImportar()).toBeEnabled(), { timeout: 2000 })
      fireEvent.click(botonImportar()!)
      await waitFor(() => expect(importar.importMenu).toHaveBeenCalledTimes(3))
      expect(vistos()[2]).toBe('')
    })

    it('🔴 el segundo clic de un doble clic no acepta la lista que acaba de salir en ese mismo botón (Codex r3 #1)', async () => {
      importar.importMenu.mockRejectedValueOnce(pregunta(mediano)).mockRejectedValueOnce(pregunta({ ...mediano, precio: 18 }))
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      const nueva = await botonConPrecios(1)
      expect(nueva).toBeDisabled()
      fireEvent.click(nueva)
      expect(importar.importMenu).toHaveBeenCalledTimes(1)
      fireEvent.click(await listo(1))
      await screen.findByText('preview.precio:3:$18.00:$20.00')
      fireEvent.click(await botonConPrecios(1)) // el que llega con la segunda pregunta
      expect(importar.importMenu).toHaveBeenCalledTimes(2)
      await listo(1)
    })

    it('🔴 «Reemplazar» no pregunta, y la lista que se vio en «Agregar / Actualizar» no se queda', async () => {
      importar.importMenu.mockRejectedValueOnce(pregunta(mediano))
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      await listo(1)
      fireEvent.click(screen.getByRole('switch'))
      expect(screen.queryByText('preview.precios:1')).not.toBeInTheDocument()
      fireEvent.click(botonImportar()!)
      await waitFor(() => expect(importar.importMenu).toHaveBeenCalledTimes(2))
      expect(vistos()[1]).toBeUndefined()
    })

    it('🔴 mientras importa la ventana no se cierra: ahí llega la pregunta (Codex r2 #7)', async () => {
      let contesta!: (e: unknown) => void
      importar.importMenu.mockReturnValueOnce(new Promise((_, no) => (contesta = no)))
      const { onOpenChange } = await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      await screen.findByRole('button', { name: 'actions.importing' })
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      expect(onOpenChange).not.toHaveBeenCalled()
      contesta(pregunta(mediano))
      await botonConPrecios(1)
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('🔴 si la pregunta llega cuando ya se fue de la página con «Atrás», un aviso que no se quita solo le dice que no se importó (Codex r8 #5)', async () => {
      let contesta!: (e: unknown) => void
      importar.importMenu.mockReturnValueOnce(new Promise((_, no) => (contesta = no)))
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      await screen.findByRole('button', { name: 'actions.importing' })
      cleanup() // la página ya no está
      contesta(pregunta(mediano))
      await waitFor(() =>
        expect(avisos.toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: expect.stringMatching(/^errors.sinConfirmar\b.*Centro/), // puede estar ya en otra sucursal (r9 #5)
            description: 'errors.sinConfirmarDetalle',
            duration: Infinity,
          }),
        ),
      )
    })

    it('🔴 un modificador con dos precios: enseña cada uno con sus dos productos y no deja importar', async () => {
      const ejemplos = ['«Mediano» del grupo «Tamaño» cuesta $20.00 en «A» (SKU A) y $15.00 en «B» (SKU B): deja un solo precio']
      const details = { modificadoresRechazados: { total: 53, ejemplos } }
      importar.importMenu.mockRejectedValue({ response: { status: 400, data: { code: 'MENU_IMPORT_MODIFIERS_REJECTED', message: 'x', details } } })
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      expect(await screen.findByText(ejemplos[0])).toBeInTheDocument()
      expect(screen.getByText('resumen.rechazadasOcultas:52')).toBeInTheDocument()
      expect(botonImportar()).not.toBeInTheDocument()
    })

    it('🔴 si el SERVIDOR dice por qué no, sale su motivo y no «Algo inesperado sucedió»', async () => {
      const message = 'Alguien cambió «Mediano», del grupo «Tamaño», mientras se importaba. No se guardó nada: vuelve a importar.'
      importar.importMenu.mockRejectedValue(new AxiosError('Algo inesperado sucedió', undefined, undefined, undefined, { status: 409, data: { message } } as never))
      await hastaVistaPrevia()
      fireEvent.click(botonImportar()!)
      await waitFor(() => expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'errors.uploadError', description: message })))
      expect(botonImportar()).toBeEnabled()
    })
  })

  it('🔴 abierta apenas carga la página, el reinicio de los 300 ms no borra el archivo recién elegido', async () => {
    importar.previewCSV.mockResolvedValue({ headers: ['name'], data: [{ name: 'Latte' }] })
    const ventana = (open: boolean) => (
      <QueryClientProvider client={cliente}>
        <MenuImportDialog open={open} onOpenChange={() => undefined} />
      </QueryClientProvider>
    )
    const cliente = new QueryClient()
    const { rerender } = render(ventana(false))
    rerender(ventana(true))
    fireEvent.change(document.querySelector('#csv-upload')!, { target: { files: [new File(['x'], 'menu.csv')] } })
    await screen.findByRole('button', { name: 'actions.next' })
    await new Promise(r => setTimeout(r, 350))
    expect(screen.getByRole('button', { name: 'actions.next' })).toBeInTheDocument()
  })

  describe('una lectura que termina tarde es de otro archivo (Codex r11 #1)', () => {
    const fila = (price: string) => ({ name: 'Taza', sku: 'T', price, category: 'Bar', Familia: '', 'Opción 1': '', 'Valor 1': '' })
    const elegir = (nombre: string) =>
      fireEvent.change(document.getElementById('csv-upload')!, { target: { files: [new File([nombre], nombre)] } })
    const siguiente = async () => fireEvent.click(await screen.findByRole('button', { name: 'actions.next' }))
    /** Llega a «Siguiente» con A.csv, que se queda leyendo; devuelve cómo soltarla. */
    async function leyendoA() {
      let soltar = () => {}
      importar.importMenu.mockReset().mockResolvedValue({ success: true, message: 'ok' })
      importar.parseRawCSV.mockReset().mockReturnValueOnce(new Promise(r => (soltar = () => r({ data: [fila('3')], filas: [] }))))
      const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const ventana = (open: boolean) => (
        <QueryClientProvider client={cliente}>
          <MenuImportDialog open={open} onOpenChange={() => undefined} />
        </QueryClientProvider>
      )
      const { rerender } = render(ventana(true))
      elegir('A.csv')
      await siguiente()
      await waitFor(() => expect(importar.parseRawCSV).toHaveBeenCalledTimes(1))
      return { soltar: () => act(async () => soltar()), abrir: (open: boolean) => rerender(ventana(open)) }
    }

    it('🔴 con «Atrás» y B.csv, se importa B.csv aunque A.csv termine después', async () => {
      const { soltar } = await leyendoA()
      fireEvent.click(screen.getByRole('button', { name: 'actions.back' }))
      importar.parseRawCSV.mockResolvedValue({ data: [fila('30')], filas: [] })
      elegir('B.csv')
      await siguiente()
      await screen.findByText('validation.valid')
      await soltar()
      expect(screen.getByText('B.csv')).toBeInTheDocument()
      fireEvent.click(botonImportar()!)
      await waitFor(() => expect(importar.importMenu).toHaveBeenCalled())
      expect(importar.importMenu.mock.calls[0][1][0].products[0].price).toBe(30)
    })

    it('🔴 con «Atrás» y nada elegido, no ofrece importar', async () => {
      const { soltar } = await leyendoA()
      fireEvent.click(screen.getByRole('button', { name: 'actions.back' }))
      await soltar()
      expect(botonImportar()).toBeNull()
      expect(document.getElementById('csv-upload')).toBeInTheDocument()
    })

    it('🔴 cerrada mientras leía, al volver a abrirla empieza de cero', async () => {
      const { soltar, abrir } = await leyendoA()
      abrir(false)
      await act(() => new Promise(r => setTimeout(r, 350)))
      await soltar()
      abrir(true)
      expect(botonImportar()).toBeNull()
      expect(document.getElementById('csv-upload')).toBeInTheDocument()
    })

    it('🔴 si termina de leer justo cuando la ventana cerrada se vacía, no queda nada que importar (Codex r13)', async () => {
      const { soltar, abrir } = await leyendoA()
      abrir(false)
      await act(async () => {
        await new Promise(r => setTimeout(r, 320))
        void soltar()
      })
      abrir(true)
      expect(botonImportar()).toBeNull()
      expect(document.getElementById('csv-upload')).toBeInTheDocument()
    })

    it('🔴 cerrada y abierta enseguida: no se queda «leyendo» para siempre', async () => {
      const { soltar, abrir } = await leyendoA()
      abrir(false)
      await soltar()
      abrir(true)
      expect(screen.getByRole('button', { name: 'actions.next' })).toBeEnabled()
      importar.parseRawCSV.mockResolvedValue({ data: [fila('3')], filas: [] })
      await siguiente()
      expect(await screen.findByText('validation.valid')).toBeInTheDocument()
    })

    // Codex r12 #1: la columna cambiada justo al terminar de leer se veía en pantalla, pero se importaba la de antes.
    it('🔴 mientras lee, las columnas no se pueden cambiar', async () => {
      const { soltar } = await leyendoA()
      const columnas = screen.getAllByRole('combobox')
      expect(columnas.length).toBeGreaterThan(3)
      columnas.forEach(c => expect(c).toBeDisabled())
      await soltar()
      fireEvent.click(await screen.findByRole('button', { name: /reviewMapping|mapping\.review|Columnas|Mapping/i }))
      screen.getAllByRole('combobox').forEach(c => expect(c).toBeEnabled())
    })

    it('🔴 A.csv que termina tarde no da por leído B.csv', async () => {
      const { soltar } = await leyendoA()
      fireEvent.click(screen.getByRole('button', { name: 'actions.back' }))
      importar.parseRawCSV.mockReturnValueOnce(new Promise(() => undefined))
      elegir('B.csv')
      await siguiente()
      await waitFor(() => expect(importar.parseRawCSV).toHaveBeenCalledTimes(2))
      await soltar()
      expect(screen.getByRole('button', { name: 'actions.next' })).toBeDisabled()
      screen.getAllByRole('combobox').forEach(c => expect(c).toBeDisabled())
    })

    it('🔴 «Atrás» mientras leía no deja «Revisando…» para siempre', async () => {
      await leyendoA()
      fireEvent.click(screen.getByRole('button', { name: 'actions.back' }))
      expect(screen.queryByText('validation.checking')).toBeNull()
    })

    // Codex r12 #2: quedaban a la vista las columnas de A.csv con «Siguiente» muerto.
    it('🔴 B.csv soltado encima de A.csv y que no se puede leer: regresa a elegir archivo', async () => {
      let soltarA = () => {}
      let fallarB = () => {}
      importar.previewCSV
        .mockReset()
        .mockReturnValueOnce(new Promise(r => (soltarA = () => r({ headers: ['name'], data: [] }))))
        .mockReturnValueOnce(new Promise((_, no) => (fallarB = () => no(new Error('roto')))))
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MenuImportDialog open onOpenChange={() => undefined} />
        </QueryClientProvider>,
      )
      const zona = document.getElementById('csv-upload')!.parentElement!
      elegir('A.csv')
      await act(async () => {
        soltarA()
        for (let i = 0; i < 5; i++) await Promise.resolve()
        fireEvent.drop(zona, { dataTransfer: { files: [new File(['B'], 'B.csv')] } })
      })
      await act(async () => fallarB())
      expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'errors.parseError' }))
      expect(screen.queryByRole('button', { name: 'actions.next' })).toBeNull()
      expect(document.getElementById('csv-upload')).toBeInTheDocument()
    })

    // Codex r12 #3: el navegador no avisa si se elige otra vez el mismo archivo y el campo todavía lo recuerda.
    it('🔴 el campo suelta el archivo, para poder elegir el mismo ya corregido', () => {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MenuImportDialog open onOpenChange={() => undefined} />
        </QueryClientProvider>,
      )
      const poner = vi.spyOn(document.getElementById('csv-upload') as HTMLInputElement, 'value', 'set')
      elegir('A.csv')
      expect(poner).toHaveBeenCalledWith('')
    })
  })

  it('«Asignar Columnas» dice cuáles columnas del archivo no se importan (hz:274c81db:D1)', async () => {
    const fila = { name: 'Latte', sku: 'LAT', price: '65', category: 'Bebidas', shipping_cost: '99', Existencias: '12', '': '' }
    importar.previewCSV.mockResolvedValue({ headers: Object.keys(fila), data: [fila] })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MenuImportDialog open onOpenChange={() => undefined} />
      </QueryClientProvider>,
    )
    fireEvent.change(document.querySelector('#csv-upload')!, { target: { files: [new File(['x'], 'menu.csv')] } })
    expect(await screen.findByText('mapping.sinAsignar:shipping_cost, Existencias')).toBeInTheDocument()
  })
})
