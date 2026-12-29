import * as React from 'react'
// D5 (30-oct): al guardar otra zona horaria en Configuración, el panel seguía con la anterior hasta recargar, sin decir
// nada. Ahora la zona guardada queda en la copia de la sesión y `AvisoDeZonaHoraria` ofrece recargar (hz:5c5a6715:D9). No recarga
// sola: al terminar un guardado puede caer encima de algo a medio capturar.
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void; onCancel: () => void },
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  toast: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({
  default: {
    get: async () => ({
      data: {
        id: 'v1',
        name: 'Smoke Shop',
        address: 'Centro',
        city: 'Cancún',
        state: 'Quintana Roo',
        country: 'MX',
        zipCode: '77500',
        type: 'RETAIL_STORE',
        timezone: 'America/Cancun',
        currency: 'MXN',
        settings: {},
      },
    }),
    put: h.put,
    post: async () => ({ data: {} }),
    patch: async () => ({ data: {} }),
  },
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'cancun', fullBasePath: '/venues/cancun' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Cancun' } }) }))
vi.mock('../../VenueEditLayout', () => ({
  useVenueEditActions: () => ({ setActions: (a: { onSave: () => void; onCancel: () => void }) => (h.acciones = a) }),
}))
vi.mock('@/components/address-autocomplete', () => ({
  AddressAutocomplete: ({ onBuscando }: { onBuscando?: (buscando: boolean) => void }) => {
    // Como el real: al quitarse el campo, su búsqueda se cancela.
    const buscando = React.useRef(false)
    React.useEffect(() => () => void (buscando.current && onBuscando?.(false)), [])
    return (
      <button type="button" onClick={() => onBuscando?.((buscando.current = true))}>
        google-busca
      </button>
    )
  },
}))
vi.mock('@/components/timezone-combobox', () => ({
  TimezoneCombobox: ({ onValueChange, disabled }: { onValueChange: (v: string) => void; disabled?: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => onValueChange('America/Tijuana')}>
      zona-tijuana
    </button>
  ),
}))
// El Select de Radix no se abre en jsdom: cada opción es un botón «opcion-<valor>» que elige ese valor (para el papel de la sucursal).
vi.mock('@/components/ui/select', async () => {
  const React = await import('react')
  const Elegir = React.createContext<(v: string) => void>(() => {})
  const Apagado = React.createContext(false)
  const Pasa = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Select: ({
      onValueChange,
      disabled,
      children,
    }: {
      onValueChange?: (v: string) => void
      disabled?: boolean
      children?: React.ReactNode
    }) => (
      <Apagado.Provider value={!!disabled}>
        <Elegir.Provider value={onValueChange ?? (() => {})}>{children}</Elegir.Provider>
      </Apagado.Provider>
    ),
    SelectTrigger: Pasa,
    SelectContent: Pasa,
    SelectValue: () => null,
    SelectItem: ({ value }: { value: string }) => {
      const elegir = React.useContext(Elegir)
      const apagado = React.useContext(Apagado)
      return (
        <button type="button" disabled={apagado} onClick={() => elegir(value)}>
          {`opcion-${value}`}
        </button>
      )
    },
  }
})
vi.mock('../components/CashReconciliationSetting', () => ({ CashReconciliationSetting: () => null }))
vi.mock('../components/ExchangesSetting', () => ({ ExchangesSetting: () => null, StoreCreditSetting: () => null }))
vi.mock('../components/ManagerPinOverrideSetting', () => ({ ManagerPinOverrideSetting: () => null }))
vi.mock('../components/CorteQueCuadraSetting', () => ({ CorteQueCuadraSetting: () => null }))

const recargar = vi.fn()
const ubicacionReal = window.location
beforeEach(() => {
  recargar.mockReset()
  h.put.mockClear()
  h.toast.mockClear()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...ubicacionReal, reload: recargar } })
})
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: ubicacionReal })
})

let qc: QueryClient
async function abrir() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <BasicInfo />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('button', { name: 'zona-tijuana' })
}

describe('Guardar la información del local (D5)', () => {
  // De la zona que queda en la copia de la sesión sale el aviso de recargar (hz:5c5a6715:D9).
  const sesionCon = (timezone: string) => ({
    authenticated: true,
    user: {
      venues: [
        { id: 'v1', timezone },
        { id: 'v2', timezone: 'America/Cancun' },
      ],
    },
    allVenues: [{ id: 'v1', timezone }],
  })
  const abrirConSesion = async (leer: () => Promise<unknown>) => {
    await abrir()
    qc.setQueryData(['status'], sesionCon('America/Cancun'), { updatedAt: 1 })
    const dejar = new QueryObserver(qc, { queryKey: ['status'], queryFn: leer, staleTime: Infinity }).subscribe(() => {})
    onTestFinished(dejar)
  }
  const enLaSesion = () => qc.getQueryData(['status'])

  it('al guardar otra zona manda sólo la zona, la deja en la sesión aunque releerla falle, y no recarga sola', async () => {
    const leer = vi.fn().mockRejectedValue(new Error('503'))
    await abrirConSesion(leer)
    await userEvent.click(screen.getByRole('button', { name: 'zona-tijuana' }))
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(leer).toHaveBeenCalledTimes(1))
    expect(enLaSesion()).toEqual(sesionCon('America/Tijuana'))
    expect(h.put.mock.calls[0].slice(0, 2)).toEqual(['/api/v1/dashboard/venues/v1', { timezone: 'America/Tijuana' }])
    expect(recargar).not.toHaveBeenCalled()
  })

  it('una lectura de la sesión que ya venía con la zona de antes no pisa la guardada', async () => {
    let llega!: (v: unknown) => void
    const leer = vi.fn(async (): Promise<unknown> => sesionCon('America/Tijuana')).mockReturnValueOnce(new Promise(r => (llega = r)))
    await abrirConSesion(leer)
    void qc.refetchQueries({ queryKey: ['status'] }) // volvió a la pestaña
    await userEvent.click(screen.getByRole('button', { name: 'zona-tijuana' }))
    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(leer).toHaveBeenCalledTimes(2))
    await act(async () => llega(sesionCon('America/Cancun')))

    expect(enLaSesion()).toEqual(sesionCon('America/Tijuana'))
  })

  it('si guardó otra cosa, la sesión ni se escribe ni se da por recién leída', async () => {
    const leer = vi.fn()
    await abrirConSesion(leer)
    await userEvent.type(screen.getByDisplayValue('Smoke Shop'), ' 2')
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.updateSuccess' })))
    expect(h.put.mock.calls[0][1]).not.toHaveProperty('timezone')
    expect(qc.getQueryState(['status'])?.dataUpdatedAt).toBe(1)
    expect(leer).not.toHaveBeenCalled()
  })

  // hz:ddfcd1d0:D5 (Codex r11 #2): una pestaña abierta antes de que el DUEÑO apagara las ventas no las vuelve a prender al guardar otra cosa.
  it('si no tocó «Ventas habilitadas» ni el papel de la sucursal, el guardado no los manda', async () => {
    await abrir()
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    const cuerpo = h.put.mock.calls[0][1] as Record<string, unknown>
    expect(cuerpo).not.toHaveProperty('salesEnabled')
    expect(cuerpo).not.toHaveProperty('operationalRole')
  })

  // hz:ddfcd1d0:D5 (Codex r12 #2): cambiar sólo el papel no manda «Ventas habilitadas» (una pestaña vieja las prendería otra vez).
  it('si sólo cambió el papel de la sucursal, manda el papel y no «Ventas habilitadas»', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'opcion-HYBRID' }))
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    const cuerpo = h.put.mock.calls[0][1] as Record<string, unknown>
    expect(cuerpo).toMatchObject({ operationalRole: 'HYBRID' })
    expect(cuerpo).not.toHaveProperty('salesEnabled')
  })

  // hz:ddfcd1d0:D5 (rumbo A): el SERVIDOR sólo apaga una sucursal sin estrenar; si ya vendió, su mensaje sale tal cual y el
  // interruptor regresa a prendido.
  it('si el SERVIDOR no deja apagar las ventas (ya ha vendido), muestra su mensaje y el interruptor regresa a prendido', async () => {
    const mensaje = 'Esta sucursal ya ha vendido. Para convertirla en almacén, escribe a soporte de Avoqado.'
    h.put.mockRejectedValueOnce({ response: { status: 409, data: { code: 'VENUE_ALREADY_SOLD', message: mensaje } } })
    await abrir()
    const interruptor = document.querySelector('[data-tour="venue-sales-enabled"]') as HTMLElement
    expect(interruptor).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(interruptor)
    expect(interruptor).toHaveAttribute('aria-checked', 'false')
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: mensaje, variant: 'destructive' })))
    expect(h.put.mock.calls[0][1]).toMatchObject({ salesEnabled: false })
    await waitFor(() => expect(interruptor).toHaveAttribute('aria-checked', 'true'))
  })

  // hz:ddfcd1d0:D5 (Codex r13 #6): el 409 regresa sólo lo que puso el apagado; el «Tipo de local» que eligió la persona se queda.
  it('con el 409 de «ya ha vendido», el tipo de local elegido a mano se queda y el interruptor regresa', async () => {
    h.put.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'VENUE_ALREADY_SOLD', message: 'Esta sucursal ya ha vendido.' } },
    })
    await abrir()
    const interruptor = document.querySelector('[data-tour="venue-sales-enabled"]') as HTMLElement
    await userEvent.click(screen.getByRole('button', { name: 'opcion-RESTAURANT' }))
    await userEvent.click(interruptor)
    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(interruptor).toHaveAttribute('aria-checked', 'true'))

    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    const cuerpo = h.put.mock.calls[1][1] as Record<string, unknown>
    expect(cuerpo).toMatchObject({ type: 'RESTAURANT' })
    expect(cuerpo).not.toHaveProperty('salesEnabled')
  })

  it('con el 409 al volverla almacén, el papel y el tipo que puso ese paso regresan a como están guardados', async () => {
    h.put.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'VENUE_ALREADY_SOLD', message: 'Esta sucursal ya ha vendido.' } },
    })
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'opcion-CEDIS' }))
    await act(async () => h.acciones!.onSave())
    expect(h.put.mock.calls[0][1]).toMatchObject({ operationalRole: 'CEDIS', salesEnabled: false, type: 'OTHER' })
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))

    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
    const cuerpo = h.put.mock.calls[1][1] as Record<string, unknown>
    // El tipo regresó a lo guardado: ya no es un cambio de la persona, así que tampoco se manda (hz:f32fb920:D5).
    expect(cuerpo).not.toHaveProperty('type')
    expect(cuerpo).not.toHaveProperty('operationalRole')
    expect(cuerpo).not.toHaveProperty('salesEnabled')
  })

  // hz:f32fb920:D5: dos clics en «Guardar» en el mismo instante mandaban dos PUT iguales (dos avisos y dos registros).
  it('dos clics en «Guardar» en el mismo instante mandan un solo guardado', async () => {
    let terminar!: () => void
    h.put.mockImplementationOnce(() => new Promise(r => (terminar = () => r({ data: {} }))))
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'zona-tijuana' }))
    await act(async () => {
      h.acciones!.onSave()
      h.acciones!.onSave()
    })
    await act(async () => h.acciones!.onSave())
    expect(h.put).toHaveBeenCalledTimes(1)

    await act(async () => terminar())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.toast.updateSuccess' })))
    // Ya terminó: guardar otra vez sí manda.
    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
  })

  it('si el guardado falla, el candado se abre y se puede volver a guardar', async () => {
    h.put.mockRejectedValueOnce({ response: { status: 500, data: {} } })
    await abrir()
    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    await act(async () => h.acciones!.onSave())
    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
  })

  // hz:f32fb920:D5: una pestaña vieja no pisa nombre, dirección ni tipo con lo que leyó al abrir: sólo manda lo que la persona cambió.
  it('al cambiar sólo la zona horaria, el guardado no manda nombre, dirección, tipo ni lo demás', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'zona-tijuana' }))
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
    expect(h.put.mock.calls[0][1]).toEqual({ timezone: 'America/Tijuana' })
  })

  // hz:b82ca1b7:D2: el SERVIDOR nunca guardó la moneda y el panel decía «actualizado». Ahora el selector sale apagado y lo explica.
  it('«Moneda» no se puede cambiar: sale apagada y dice que se fija al crear la sucursal', async () => {
    await abrir()
    expect(screen.getByRole('button', { name: 'opcion-USD' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'opcion-MXN' })).toBeDisabled()
    expect(screen.getByText('edit.descriptions.currencyFixed')).toBeInTheDocument()
  })

  // hz:ddfcd1d0:D5 (Codex r7 #6): «Visión Global» usa la lista de sucursales de la organización (con su papel, almacén o tienda).
  it('al guardar, la lista de sucursales de la organización se vuelve a pedir (Visión Global no cuenta un almacén recién marcado)', async () => {
    await abrir()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    await act(async () => h.acciones!.onSave())

    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['organization', 'venues'] }))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['organization', 'stats'] })
  })

  it('mientras Google contesta la sugerencia, ciudad, estado, país y CP no se corrigen (hz:25800c00:D3)', async () => {
    await abrir()
    await screen.findByDisplayValue('Cancún') // el formulario se llena después de pintarse
    const campos = () => [
      screen.getByDisplayValue('Cancún'),
      screen.getByDisplayValue('Quintana Roo'),
      screen.getByDisplayValue('77500'),
      screen.getByRole('button', { name: 'opcion-MX' }),
      screen.getByRole('button', { name: 'zona-tijuana' }),
    ]
    for (const c of campos()) expect(c).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'google-busca' }))
    for (const c of campos()) expect(c).toBeDisabled()
    // «Cancelar» suelta la búsqueda: la respuesta tardía ya no revive la dirección descartada.
    await act(async () => h.acciones!.onCancel())
    for (const c of campos()) expect(c).toBeEnabled()
  })
})
