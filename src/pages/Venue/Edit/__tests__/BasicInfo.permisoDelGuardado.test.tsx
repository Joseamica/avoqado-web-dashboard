// hz:f32fb920:D6: «Editar sucursal» guarda los datos de la sucursal en PUT /venues/:id, que pide venues:manage, y los ajustes
// operativos en PUT /venues/:id/settings, que pide venues:update. Cada parte de la pantalla se habilita con el permiso de SU ruta:
// antes todo pedía venues:update y un puesto con sólo ese permiso veía «Guardar» y recibía 403.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import BasicInfo from '../BasicInfo'

const h = vi.hoisted(() => ({
  acciones: null as null | { onSave: () => void; canEdit: boolean },
  permisos: [] as string[],
  lecturas: 0, // cada lectura trae un dato distinto: así el refresco sí vuelve a pintar el formulario
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  toast: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/api', () => ({
  default: {
    get: async () => ({
      data: {
        id: 'v1',
        lecturas: ++h.lecturas,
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
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Cancun' } }) }))
vi.mock('../../VenueEditLayout', () => ({
  useVenueEditActions: () => ({ setActions: (a: { onSave: () => void; canEdit: boolean }) => (h.acciones = a) }),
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
  const Pasa = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Select: ({ onValueChange, children }: { onValueChange?: (v: string) => void; children?: React.ReactNode }) => (
      <Elegir.Provider value={onValueChange ?? (() => {})}>{children}</Elegir.Provider>
    ),
    SelectTrigger: Pasa,
    SelectContent: Pasa,
    SelectValue: () => null,
    SelectItem: ({ value }: { value: string }) => {
      const elegir = React.useContext(Elegir)
      return (
        <button type="button" onClick={() => elegir(value)}>
          {`opcion-${value}`}
        </button>
      )
    },
  }
})
vi.mock('../components/CashReconciliationSetting', () => ({ CashReconciliationSetting: () => null }))
vi.mock('../components/ExchangesSetting', () => ({ ExchangesSetting: () => null, StoreCreditSetting: () => null }))
vi.mock('../components/ManagerPinOverrideSetting', () => ({ ManagerPinOverrideSetting: () => null }))

let qc: QueryClient
async function abrir(permisos: string[]) {
  h.permisos = permisos
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <BasicInfo />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return screen.findByPlaceholderText('edit.placeholders.name')
}

const bloqueDe = (el: HTMLElement) => el.closest('fieldset') as HTMLFieldSetElement

describe('Editar sucursal: cada parte pide el permiso de su ruta (D6)', () => {
  it('con sólo venues:update: los datos de la sucursal quedan de lectura y sin «Guardar»; los ajustes operativos sí se cambian', async () => {
    const nombre = await abrir(['venues:read', 'venues:update'])
    expect(bloqueDe(nombre).disabled).toBe(true)
    expect(h.acciones!.canEdit).toBe(false)
    expect(screen.getByText('edit.readOnly')).toBeTruthy()
    expect(bloqueDe(screen.getByText('Sistema de Turnos')).disabled).toBe(false)
  })

  it('con sólo venues:manage: se editan y guardan los datos de la sucursal; los ajustes operativos no', async () => {
    const nombre = await abrir(['venues:read', 'venues:manage'])
    expect(bloqueDe(nombre).disabled).toBe(false)
    expect(h.acciones!.canEdit).toBe(true)
    expect(screen.queryByText('edit.readOnly')).toBeNull()
    expect(bloqueDe(screen.getByText('Sistema de Turnos')).disabled).toBe(true)
  })

  it('los ajustes operativos van fuera del formulario de la sucursal: un botón suyo («Agregar» un motivo) no la guarda también', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    expect(nombre.closest('form')).not.toBeNull()
    expect(screen.getByText('Sistema de Turnos').closest('form')).toBeNull()
    expect(screen.getByText('edit.dangerZone.title').closest('form')).toBeNull()
  })

  it('Enter en un campo de la sucursal no manda nada: no hay botón de envío escondido ni ajeno dentro del formulario (Codex r2 #2)', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    expect(nombre.closest('form')!.querySelector('button[type="submit"], button:not([type])')).toBeNull()
  })

  it('un ajuste que guarda solo y vuelve a leer la sucursal no borra lo escrito arriba sin guardar (Codex r2 #3)', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Nombre nuevo')
    await act(async () => {
      await qc.invalidateQueries()
    })
    await waitFor(() => expect(h.acciones!.canEdit).toBe(true))
    expect(screen.getByPlaceholderText('edit.placeholders.name')).toHaveProperty('value', 'Nombre nuevo')
  })

  it('con los dos (dueño y administrador de fábrica): todo se edita, como antes', async () => {
    const nombre = await abrir(['venues:read', 'venues:update', 'venues:manage'])
    expect(bloqueDe(nombre).disabled).toBe(false)
    expect(h.acciones!.canEdit).toBe(true)
    expect(bloqueDe(screen.getByText('Sistema de Turnos')).disabled).toBe(false)
  })
})
