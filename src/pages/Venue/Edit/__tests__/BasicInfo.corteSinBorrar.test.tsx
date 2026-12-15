import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void },
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  toast: vi.fn(),
  venue: {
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
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({
  default: {
    // Como en la red: nunca contesta en el mismo instante.
    get: async () => {
      await new Promise(r => setTimeout(r, 20))
      return { data: h.venue }
    },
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
  useVenueEditActions: () => ({ setActions: (a: { onSave: () => void }) => (h.acciones = a) }),
}))
vi.mock('@/components/address-autocomplete', () => ({ AddressAutocomplete: () => null }))
vi.mock('@/components/timezone-combobox', () => ({
  TimezoneCombobox: ({ onValueChange }: { onValueChange: (v: string) => void }) => (
    <button type="button" onClick={() => onValueChange('America/Tijuana')}>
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

const VENUE = {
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
}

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
  return screen.findByDisplayValue('Smoke Shop')
}

// hz:80ad6cb1:D1 (Codex r7 #5): «Corte que cuadra» se guarda solo y vuelve a leer la sucursal; esa lectura no debe borrar lo escrito.
describe('Ajustes de la sucursal: el formulario y los switches que se guardan solos', () => {
  it('P1 una lectura nueva que sólo cambia el switch del corte no borra el nombre escrito sin guardar', async () => {
    const nombre = await abrir()
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Smoke Shop Centro')
    await act(async () => {
      qc.setQueryData(['get-venue-data', 'v1'], { ...VENUE, settings: { corteQueCuadraEnabled: true } })
      await new Promise(r => setTimeout(r, 50)) // la consulta avisa a la pantalla en el siguiente tic
    })
    expect(screen.getByDisplayValue('Smoke Shop Centro')).toBeInTheDocument()
  })

  it('una lectura nueva que cambia un dato DEL formulario sí lo pinta (como antes)', async () => {
    await abrir()
    act(() => qc.setQueryData(['get-venue-data', 'v1'], { ...VENUE, name: 'Smoke Shop Norte' }))
    await waitFor(() => expect(screen.getByDisplayValue('Smoke Shop Norte')).toBeInTheDocument())
  })

  it('tras «Guardar» se ve lo que quedó en el servidor, aunque conteste lo mismo que había antes', async () => {
    const nombre = await abrir()
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Smoke Shop Centro')
    act(() => h.acciones?.onSave())
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    // El servidor no tomó el nombre: la pantalla no puede seguir enseñando el escrito como si fuera el guardado.
    await waitFor(() => expect(screen.getByDisplayValue('Smoke Shop')).toBeInTheDocument())
    expect(screen.queryByDisplayValue('Smoke Shop Centro')).not.toBeInTheDocument()
  })
})
