// hz:025bca09:D3: «Información básica» manda sólo lo que cambió respecto de lo que leyó. Entre el 200 de «Guardar» y la relectura, lo
// leído era lo de ANTES de guardar: regresar un dato a su valor anterior no viajaba y la pantalla decía «actualizada». Aquí la relectura
// nunca llega (o falla), así que todo lo que pasa tras el 200 pasa en ese intervalo.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

type Acciones = { onSave: () => void; onCancel: () => void; isDirty: boolean; isLoading: boolean }

const h = vi.hoisted(() => ({
  acciones: null as null | Acciones,
  venueId: 'v1',
  fila: {} as Record<string, unknown>,
  get: vi.fn(),
  put: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({ default: { get: h.get, put: h.put } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: h.venueId, venueSlug: 'cancun', fullBasePath: '/venues/cancun' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Cancun' } }) }))
vi.mock('../../VenueEditLayout', () => ({ useVenueEditActions: () => ({ setActions: (a: Acciones) => (h.acciones = a) }) }))
vi.mock('@/components/address-autocomplete', () => ({ AddressAutocomplete: () => null }))
vi.mock('@/components/timezone-combobox', () => ({ TimezoneCombobox: () => null }))
vi.mock('../components/CashReconciliationSetting', () => ({ CashReconciliationSetting: () => null }))
vi.mock('../components/ExchangesSetting', () => ({ ExchangesSetting: () => null, StoreCreditSetting: () => null }))
vi.mock('../components/ManagerPinOverrideSetting', () => ({ ManagerPinOverrideSetting: () => null }))

const nombre = () => screen.getByPlaceholderText('edit.placeholders.name') as HTMLInputElement
const ciudad = () => screen.getByPlaceholderText('edit.placeholders.city') as HTMLInputElement

async function escribir(campo: HTMLInputElement, valor: string) {
  await userEvent.clear(campo)
  await userEvent.type(campo, valor)
}

/** Toca «Guardar» como la barra de arriba (apagado si no hay cambios o si está guardando) y espera la respuesta. */
async function guardar() {
  expect(h.acciones!.isDirty && !h.acciones!.isLoading, '«Guardar» está apagado').toBe(true)
  const antes = h.put.mock.calls.length
  act(() => h.acciones!.onSave())
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(antes + 1))
  await waitFor(() => expect(h.acciones!.isLoading).toBe(false))
  return h.put.mock.calls[antes][1] as Record<string, unknown>
}

let qc: QueryClient
const arbol = () => (
  <QueryClientProvider client={qc}>
    <MemoryRouter>
      <BasicInfo />
    </MemoryRouter>
  </QueryClientProvider>
)
async function abrir() {
  qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const vista = render(arbol())
  await waitFor(() => expect(nombre().value).toBe('Smoke Shop'))
  return vista
}

/** Toca «Guardar» y deja la respuesta en camino: el SERVIDOR ya guardó; `contesta()` la entrega. */
async function guardarSinRespuesta() {
  const normal = h.put.getMockImplementation()!
  let contesta!: () => Promise<void>
  h.put.mockImplementationOnce((...a: unknown[]) => {
    const lista = normal(...a)
    return new Promise(ok => (contesta = () => act(async () => ok(await lista))))
  })
  const antes = h.put.mock.calls.length
  act(() => h.acciones!.onSave())
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(antes + 1))
  return contesta
}

beforeEach(() => {
  h.fila = {
    id: 'v1',
    name: 'Smoke Shop',
    address: 'Centro',
    city: 'Cancún',
    state: 'Quintana Roo',
    country: 'MX',
    zipCode: '77500',
    type: 'RETAIL_STORE',
    operationalRole: 'STORE',
    salesEnabled: true,
    timezone: 'America/Cancun',
    currency: 'MXN',
    latitude: null,
    longitude: null,
  }
  h.venueId = 'v1'
  h.toast.mockReset()
  h.get.mockReset()
  // La primera lectura contesta; la relectura que sigue a «Guardar» se queda en camino.
  h.get.mockResolvedValueOnce({ data: { ...h.fila, settings: {} } }).mockReturnValue(new Promise(() => {}))
  // El SERVIDOR guarda lo que llega y contesta la fila como quedó (sin las relaciones que sí trae la lectura, como `settings`).
  h.put.mockReset().mockImplementation(async (_url: string, cuerpo: Record<string, unknown>) => {
    h.fila = { ...h.fila, ...cuerpo }
    return { data: { success: true, data: { ...h.fila } } }
  })
})

describe('Información básica: regresar un dato justo después de guardar (hz:025bca09:D3)', () => {
  it('con dos datos cambiados, el que se regresa sí viaja: nunca dice «actualizada» con el otro valor guardado', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await escribir(ciudad(), 'Mérida')
    expect(await guardar()).toEqual({ name: 'Smoke Shop Norte', city: 'Mérida' })

    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
    expect(h.fila).toMatchObject({ name: 'Smoke Shop', city: 'Mérida' })
  })

  it('con un solo dato, «Guardar» se prende al regresarlo', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    expect(h.acciones!.isDirty).toBe(false)

    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
  })

  it('«Cancelar» regresa a lo que se acaba de guardar, no a lo de antes', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await escribir(ciudad(), 'Mérida')
    act(() => h.acciones!.onCancel())
    expect(nombre().value).toBe('Smoke Shop Norte')
    expect(ciudad().value).toBe('Cancún')
  })

  it('igual si la relectura falla', async () => {
    await abrir()
    h.get.mockReset().mockRejectedValue(new Error('Network Error'))
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(h.get).toHaveBeenCalledTimes(3)) // la relectura y sus 2 reintentos
    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
  })

  it('manda lo que CONTESTÓ el SERVIDOR, no lo enviado: si guardó otra cosa, eso se ve', async () => {
    h.put.mockImplementation(async () => ({ data: { success: true, data: { ...h.fila, name: 'Como lo guardó el servidor' } } }))
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(nombre().value).toBe('Como lo guardó el servidor'))
  })

  it('lo escrito en otro campo mientras decía «Guardando…» se queda, y se puede guardar (Codex r1 #2)', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const contesta = await guardarSinRespuesta()
    await escribir(ciudad(), 'Mérida')
    await contesta()
    await waitFor(() => expect(h.acciones!.isLoading).toBe(false))
    expect(nombre().value).toBe('Smoke Shop Norte')
    expect(ciudad().value).toBe('Mérida')
    expect(await guardar()).toEqual({ city: 'Mérida' })
  })

  it('regresar el mismo dato mientras decía «Guardando…» tampoco se pierde', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const contesta = await guardarSinRespuesta()
    await escribir(nombre(), 'Smoke Shop')
    await contesta()
    await waitFor(() => expect(h.acciones!.isLoading).toBe(false))
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
  })

  it('un ajuste que se prendió mientras tanto sigue prendido, y no deja «Guardar» encendido sin nada que mandar (Codex r1 #3)', async () => {
    const interruptor = () => screen.getByText('edit.operations.tableOwnershipTitle').closest('div.flex')!.querySelector('[role=switch]')!
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const contesta = await guardarSinRespuesta()
    await userEvent.click(interruptor())
    await waitFor(() => expect(interruptor().getAttribute('aria-checked')).toBe('true'))
    await contesta()
    await waitFor(() => expect(h.acciones!.isLoading).toBe(false))
    expect(interruptor().getAttribute('aria-checked')).toBe('true')
    expect(h.acciones!.isDirty).toBe(false)
  })

  it('no toca la copia que leen las otras pantallas (Contacto e imágenes, Asistencia, marca): ésa la pone al día la relectura (Codex r1 #1)', async () => {
    await abrir()
    const antes = qc.getQueryData(['get-venue-data', 'v1'])
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    expect(qc.getQueryData(['get-venue-data', 'v1'])).toBe(antes)
  })

  it('si mientras guarda llega otra lectura con un dato que cambió otra persona, ese dato no queda como pendiente de mandar', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const contesta = await guardarSinRespuesta()
    act(() => void qc.setQueryData(['get-venue-data', 'v1'], { ...h.fila, city: 'Tulum', settings: {} }))
    await waitFor(() => expect(ciudad().value).toBe('Tulum'))
    await contesta()
    await waitFor(() => expect(h.acciones!.isLoading).toBe(false))
    expect(ciudad().value).toBe('Tulum')
    expect(h.acciones!.isDirty).toBe(false)
  })

  it('si la respuesta llega cuando ya se ve otra sucursal, no le pone los datos de la primera', async () => {
    const vista = await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const contesta = await guardarSinRespuesta()
    h.get
      .mockReset()
      .mockResolvedValueOnce({ data: { ...h.fila, id: 'v2', name: 'Otra', settings: {} } })
      .mockReturnValue(new Promise(() => {}))
    h.venueId = 'v2'
    vista.rerender(arbol())
    await waitFor(() => expect(nombre().value).toBe('Otra'))
    await contesta()
    expect(nombre().value).toBe('Otra')
    expect(h.acciones!.isDirty).toBe(false)
  })

  it('un guardado que falla no cambia la base: lo escrito se queda y vuelve a viajar', async () => {
    await abrir()
    h.put.mockRejectedValueOnce({ response: { status: 500, data: {} } })
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    expect(nombre().value).toBe('Smoke Shop Norte')
    expect(await guardar()).toEqual({ name: 'Smoke Shop Norte' })
  })
})
