// hz:025bca09:D3: «Información básica» manda sólo lo que cambió respecto de lo que leyó. Entre el 200 de «Guardar» y la relectura, lo
// leído era lo de ANTES de guardar: regresar un dato a su valor anterior no viajaba y la pantalla decía «actualizada»; y lo que se
// escribía en ese rato lo borraba la relectura. La regla: sólo se edita sobre lo que el SERVIDOR contestó después del último «Guardar».
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

configure({ asyncUtilTimeout: 5_000 }) // con la máquina cargada, 1 s no alcanza para abrir la ficha

// hz:eb913fed:D3: TanStack avisa fuera de `act`, y React pinta la ficha en dos pasos (primero se prende, luego toma lo leído): con la máquina
// cargada, una prueba leía en medio y salía roja sin error. Dentro de `act`, cada aviso deja la pantalla ya asentada.
notifyManager.setNotifyFunction(avisar => void act(() => avisar()))

type Acciones = { onSave: () => void; onCancel: () => void; isDirty: boolean; isLoading: boolean; canEdit: boolean }

const h = vi.hoisted(() => ({
  acciones: {} as Acciones,
  fila: {} as Record<string, unknown>,
  get: vi.fn(),
  put: vi.fn(),
  toast: vi.fn(),
  setActions: (a: unknown) => {
    h.acciones = a as Acciones
  },
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({ default: { get: h.get, put: h.put } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'cancun', fullBasePath: '/venues/cancun' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Cancun' } }) }))
vi.mock('../../VenueEditLayout', () => ({ useVenueEditActions: () => ({ setActions: h.setActions }) }))
vi.mock('@/components/address-autocomplete', () => ({
  AddressAutocomplete: ({
    value,
    disabled,
    onTextChange,
    onAddressSelect,
    onBuscando,
  }: {
    value?: string
    disabled?: boolean
    onTextChange?: (t: string) => void
    onAddressSelect: (p: unknown) => void
    onBuscando?: (b: boolean) => void
  }) => (
    <>
      <input aria-label="direccion" data-apagada={disabled} value={value} onChange={e => onTextChange?.(e.target.value)} />
      <button type="button" onClick={() => onBuscando?.(true)}>
        elegir
      </button>
      <button
        type="button"
        onClick={() => {
          onAddressSelect({
            address: 'Reforma 12',
            city: 'CDMX',
            state: 'CDMX',
            country: 'MX',
            zipCode: '06600',
            latitude: 19.123456789,
            longitude: -99.5,
          })
          onBuscando?.(false)
        }}
      >
        google-contesta
      </button>
    </>
  ),
}))
vi.mock('@/components/timezone-combobox', () => ({ TimezoneCombobox: () => null }))
vi.mock('../components/CashReconciliationSetting', () => ({ CashReconciliationSetting: () => null }))
vi.mock('../components/ExchangesSetting', () => ({ ExchangesSetting: () => null, StoreCreditSetting: () => null }))
vi.mock('../components/ManagerPinOverrideSetting', () => ({ ManagerPinOverrideSetting: () => null }))

const SIN_RED = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const nombre = () => screen.getByPlaceholderText('edit.placeholders.name') as HTMLInputElement
const ciudad = () => screen.getByPlaceholderText('edit.placeholders.city') as HTMLInputElement
/** Las lecturas de la ficha (los ajustes de abajo leen lo suyo). */
const lecturas = () => h.get.mock.calls.filter(([url]) => url === '/api/v1/dashboard/venues/v1')
const avisos = () => h.toast.mock.calls.map(([a]) => a.title)
const ACTUALIZADA = 'edit.toast.updateSuccess'
const ERROR = 'edit.toast.updateErrorTitle'
const pantalla = (qc: QueryClient) => (
  <QueryClientProvider client={qc}>
    <MemoryRouter>
      <BasicInfo />
    </MemoryRouter>
  </QueryClientProvider>
)

async function escribir(campo: HTMLInputElement, valor: string) {
  await userEvent.clear(campo)
  await userEvent.type(campo, valor)
}

/** Toca «Guardar» como la barra de arriba (apagado si no hay cambios o si está guardando) y devuelve lo que viajó. */
async function tocarGuardar() {
  expect(h.acciones.isDirty && !h.acciones.isLoading, '«Guardar» está apagado').toBe(true)
  const antes = h.put.mock.calls.length
  act(() => h.acciones.onSave())
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(antes + 1))
  return h.put.mock.calls[antes][1] as Record<string, unknown>
}
async function guardar() {
  const viajo = await tocarGuardar()
  await waitFor(() => expect(h.acciones.isLoading).toBe(false))
  return viajo
}

async function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const vista = render(pantalla(qc))
  await waitFor(() => expect(nombre().value).toBe('Smoke Shop'))
  return { qc, vista }
}

const leer = async () => ({ data: { ...h.fila, settings: {} } })
/** Una petición que se queda en camino hasta que la prueba la suelta. */
function enCamino<T>() {
  let soltar = (_: T | Promise<T>) => {}
  const promesa = new Promise<T>(ok => (soltar = ok))
  return { promesa, soltar: (v: T | Promise<T>) => act(async () => soltar(v)) }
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
    latitude: '19.4326',
    longitude: '-99.1332',
  }
  h.toast.mockReset()
  h.get.mockReset().mockImplementation(leer)
  h.put.mockReset().mockImplementation(async (_url: string, cuerpo: Record<string, unknown>) => {
    h.fila = { ...h.fila, ...cuerpo }
    return { data: { success: true } }
  })
})

const reintentar = () => screen.getByRole('button', { name: 'retry' })

describe('Información básica: sólo se edita sobre lo releído después de guardar (hz:025bca09:D3)', () => {
  it('apagada hasta releer, con lo escrito a la vista; después, regresar el nombre sí viaja', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await escribir(ciudad(), 'Mérida')
    const relectura = enCamino<Awaited<ReturnType<typeof leer>>>()
    h.get.mockImplementationOnce(() => relectura.promesa)
    expect(await guardar()).toEqual({ name: 'Smoke Shop Norte', city: 'Mérida' })
    expect(avisos()).toEqual([ACTUALIZADA])

    expect(nombre()).toBeDisabled()
    expect(nombre().closest('form')).toHaveAttribute('inert')
    expect(h.acciones.isDirty).toBe(false) // «Guardar» apagado y sin «Cancelar»
    await userEvent.type(nombre(), ' XX')
    expect(nombre().value).toBe('Smoke Shop Norte')

    await relectura.soltar(leer())
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect(nombre().closest('form')).not.toHaveAttribute('inert')
    expect(h.acciones.isDirty).toBe(false)

    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
    expect(h.fila).toMatchObject({ name: 'Smoke Shop', city: 'Mérida' })
  })

  it('mientras viaja «Guardar» también está apagada', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.put.mockReturnValueOnce(new Promise(() => {}))
    await tocarGuardar()
    expect(h.acciones.isLoading).toBe(true)
    expect(nombre()).toBeDisabled()
  })

  it('«Cancelar» después de guardar vuelve a lo recién guardado', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(nombre()).toBeEnabled())
    await escribir(ciudad(), 'Otra')
    act(() => h.acciones.onCancel())
    expect([nombre().value, ciudad().value]).toEqual(['Smoke Shop Norte', 'Cancún'])
  })

  it('si la relectura falla no se edita a ciegas: sale el aviso, y dos toques en «Reintentar» tampoco la abren con lo de antes', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.get.mockRejectedValue(SIN_RED())
    await guardar()
    expect(avisos()).toEqual([ACTUALIZADA])
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('loadFailure.empty'))
    expect(nombre()).toBeDisabled()
    expect(nombre().value).toBe('Smoke Shop Norte')

    await userEvent.dblClick(reintentar())
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(nombre()).toBeDisabled()
    h.get.mockReset().mockImplementation(leer)
    await userEvent.click(reintentar())
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect(nombre().value).toBe('Smoke Shop Norte')
    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
  })

  it('un motivo de descuento a medio escribir no se pierde si la relectura falla', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const relectura = enCamino<never>()
    h.get.mockImplementationOnce(() => relectura.promesa).mockRejectedValue(SIN_RED())
    const put = enCamino<unknown>()
    h.put.mockImplementationOnce(() => put.promesa)
    await tocarGuardar()
    const motivo = screen.getByPlaceholderText(/discountReasons/) as HTMLInputElement
    await userEvent.type(motivo, 'Vecino')
    await put.soltar({ data: { success: true } })
    await relectura.soltar(Promise.reject(SIN_RED()) as never)
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    h.get.mockReset().mockImplementation(leer)
    await userEvent.click(reintentar())
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect((screen.getByPlaceholderText(/discountReasons/) as HTMLInputElement).value).toBe('Vecino')
  })

  it('si al releer ya no hay acceso, dice el motivo y no ofrece «Reintentar»', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.get.mockRejectedValue({ response: { status: 403, data: {} } })
    await guardar()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('loadFailure.forbidden'))
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
  })

  it('si al releer la sucursal ya no existe, lo dice', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.get.mockRejectedValue({ response: { status: 404, data: {} } })
    await guardar()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('loadFailure.notFound'))
    expect(nombre()).toBeDisabled()
  })

  it('si el reloj del equipo se atrasa, igual relee y se abre', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const reloj = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 3_600_000)
    await guardar()
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect(lecturas()).toHaveLength(2)
    reloj.mockRestore()
  })

  it('una lectura que empezó antes de guardar y llega después no abre la ficha con lo de antes', async () => {
    const { qc } = await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const deAntes = enCamino<Awaited<ReturnType<typeof leer>>>()
    const vieja = await leer()
    h.get.mockImplementationOnce(() => deAntes.promesa).mockReturnValue(new Promise(() => {}))
    act(() => void qc.refetchQueries({ queryKey: ['get-venue-data', 'v1'] })) // volver a la ventana
    await guardar()
    await deAntes.soltar(vieja)
    expect(nombre()).toBeDisabled()
    expect(nombre().value).toBe('Smoke Shop Norte')
  })

  it('salir a otra pestaña y volver a media espera no la abre antes de releer, y la barra de arriba queda vacía al salir', async () => {
    const { qc, vista } = await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    const put = enCamino<unknown>()
    h.put.mockImplementationOnce(() => put.promesa)
    await tocarGuardar()
    vista.unmount()
    expect(h.acciones).toEqual({})

    render(pantalla(qc))
    await waitFor(() => expect(nombre().value).toBe('Smoke Shop'))
    expect(nombre()).toBeDisabled()
    h.fila = { ...h.fila, name: 'Smoke Shop Norte' }
    await put.soltar({ data: { success: true } })
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect(nombre().value).toBe('Smoke Shop Norte')
  })
})

describe('Información básica: cuando «Guardar» no contesta, la relectura dice cómo quedó (hz:025bca09:D3)', () => {
  const guardaYPierdeLaRespuesta = (error: unknown) =>
    h.put.mockImplementationOnce(async (_url: string, cuerpo: Record<string, unknown>) => {
      h.fila = { ...h.fila, ...cuerpo }
      throw error
    })

  it.each([
    ['se perdió la respuesta', SIN_RED()],
    ['5xx', { response: { status: 502, data: {} } }],
    ['un 403 en el reintento automático', { response: { status: 403, data: {} }, config: { _retry: true } }],
  ])('%s, pero sí quedó: dice «actualizada» y regresar el dato viaja', async (_caso, error) => {
    await abrir()
    guardaYPierdeLaRespuesta(error)
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(avisos()).toEqual([ACTUALIZADA]))
    expect(nombre()).toBeEnabled()
    await escribir(nombre(), 'Smoke Shop')
    expect(await guardar()).toEqual({ name: 'Smoke Shop' })
  })

  it('no quedó: dice el error, conserva lo escrito y se puede volver a guardar', async () => {
    await abrir()
    h.put.mockRejectedValueOnce(SIN_RED())
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(avisos()).toEqual([ERROR]))
    expect(nombre()).toBeEnabled()
    expect(nombre().value).toBe('Smoke Shop Norte')
    expect(await guardar()).toEqual({ name: 'Smoke Shop Norte' })
  })

  it('no quedó y mientras tanto otra persona cambió la ciudad: se ve la ciudad nueva y lo escrito no se pierde', async () => {
    await abrir()
    h.put.mockImplementationOnce(async () => {
      h.fila = { ...h.fila, city: 'Tulum' }
      throw SIN_RED()
    })
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(avisos()).toEqual([ERROR]))
    expect([nombre().value, ciudad().value]).toEqual(['Smoke Shop Norte', 'Tulum'])
    expect(await guardar()).toEqual({ name: 'Smoke Shop Norte' })
  })

  it.each([
    ['sí quedó', true, ACTUALIZADA],
    ['no quedó', false, ERROR],
  ])('tampoco contesta la relectura: no dice nada que no sepa; al «Reintentar» dice que %s', async (_caso, queda, aviso) => {
    const { qc } = await abrir()
    const invalida = vi.spyOn(qc, 'invalidateQueries')
    if (queda) guardaYPierdeLaRespuesta(SIN_RED())
    else h.put.mockRejectedValueOnce(SIN_RED())
    h.get.mockRejectedValue(SIN_RED())
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('loadFailure.empty'))
    expect(avisos()).toEqual([])
    expect(invalida).toHaveBeenCalledWith({ queryKey: ['organization', 'venues'] })

    h.get.mockReset().mockImplementation(leer)
    await userEvent.click(reintentar())
    await waitFor(() => expect(nombre()).toBeEnabled())
    expect(avisos()).toEqual([aviso])
    expect(nombre().value).toBe('Smoke Shop Norte')
    expect(h.acciones.isDirty).toBe(!queda)
  })

  it('«ya ha vendido» en el reintento automático: las ventas regresan a prendidas, como en el rechazo directo', async () => {
    await abrir()
    const ventas = () => screen.getAllByRole('switch')[0]
    h.put.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'VENUE_ALREADY_SOLD', message: 'Esta sucursal ya ha vendido' } },
      config: { _retry: true },
    })
    await userEvent.click(ventas())
    expect(ventas()).toHaveAttribute('aria-checked', 'false')
    await escribir(ciudad(), 'Mérida')
    await guardar()
    await waitFor(() => expect(avisos()).toEqual([ERROR]))
    expect(ventas()).toHaveAttribute('aria-checked', 'true')
    expect(ciudad().value).toBe('Mérida')
  })

  it('un rechazo (4xx) no guardó nada: se prende enseguida, sin releer', async () => {
    await abrir()
    h.put.mockRejectedValueOnce({ response: { status: 400, data: {} } })
    await escribir(nombre(), 'Smoke Shop Norte')
    await guardar()
    expect(avisos()).toEqual([ERROR])
    expect(lecturas()).toHaveLength(1)
    expect(nombre()).toBeEnabled()
    expect(nombre().value).toBe('Smoke Shop Norte')
    await escribir(nombre(), 'Smoke Shop')
    expect(h.acciones.isDirty).toBe(false)
  })

  it('una dirección con más de 8 decimales también cuenta como guardada', async () => {
    await abrir()
    h.put.mockImplementationOnce(async (_url: string, cuerpo: Record<string, unknown>) => {
      h.fila = { ...h.fila, ...cuerpo, latitude: '19.12345679', longitude: '-99.5' }
      throw SIN_RED()
    })
    await userEvent.click(screen.getByRole('button', { name: 'google-contesta' }))
    await guardar()
    await waitFor(() => expect(avisos()).toEqual([ACTUALIZADA]))
  })

  it('«Guardar» y las lecturas tienen plazo, y una lectura que lo agota no se repite sola', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.get.mockRejectedValue(Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' }))
    await guardar()
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(h.put.mock.calls[0][2]).toEqual({ timeout: 15_000 })
    expect(lecturas().map(l => l[1])).toEqual([{ timeout: 15_000 }, { timeout: 15_000 }])
  })
})

describe('Información básica: la dirección escrita a mano se guarda (hz:25800c00:D1)', () => {
  const direccion = () => screen.getByLabelText('direccion') as HTMLInputElement

  it('sin elegir una sugerencia: prende «Guardar», viaja sola y queda', async () => {
    await abrir()
    await userEvent.type(direccion(), ', local 3')
    expect(await guardar()).toEqual({ address: 'Centro, local 3' })
    expect(h.fila).toMatchObject({ address: 'Centro, local 3', city: 'Cancún', latitude: '19.4326' })
  })

  it('al elegir una sugerencia, «Guardar» espera a que Google conteste la ciudad y el CP', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'elegir' }))
    expect(h.acciones.canEdit).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'google-contesta' }))
    expect(h.acciones.canEdit).toBe(true)
    expect(await guardar()).toMatchObject({ address: 'Reforma 12', city: 'CDMX', zipCode: '06600' })
  })

  it('mientras guarda, la dirección también queda apagada (su lista vive fuera del formulario)', async () => {
    await abrir()
    await escribir(nombre(), 'Smoke Shop Norte')
    h.put.mockReturnValueOnce(new Promise(() => {}))
    await tocarGuardar()
    expect(direccion().dataset.apagada).toBe('true')
  })

  it('«Cancelar» regresa la dirección guardada', async () => {
    await abrir()
    await userEvent.type(direccion(), ', local 3')
    act(() => h.acciones.onCancel())
    expect(direccion().value).toBe('Centro')
  })
})
