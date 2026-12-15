// hz:25800c00:D2: en las pantallas que piden una dirección, lo tecleado a mano cuenta como escrito, y mientras Google contesta la sugerencia
// elegida no se puede seguir (viajaría el pedazo tecleado). Campo real; sólo se finge Google.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog } from '@/components/ui/dialog'
import { AddVenueDialog } from '@/components/Sidebar/add-venue-dialog'
import { BusinessInfoStep } from '@/pages/Setup/steps/BusinessInfoStep'
import { IdentityStep } from '@/pages/Setup/steps/IdentityStep'
import { TpvConfiguration } from '@/pages/playtelecom/TpvConfig/TpvConfiguration'

const h = vi.hoisted(() => ({
  geocode: vi.fn(),
  toast: vi.fn(),
  post: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  put: vi.fn(async (_url: string, _body: unknown) => ({ data: {} })),
  // La misma referencia en cada pintada, como la da AuthContext.
  auth: {
    user: { id: 'u1', role: 'OWNER', email: 'prueba@avoqado.io' },
    activeVenue: { id: 'v1', name: 'Tienda', slug: 'tienda', address: 'Centro 1', city: 'Puebla', state: 'Puebla', zipCode: '72000' },
  },
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/hooks/use-google-maps', () => ({ useGoogleMaps: () => ({ isLoaded: true }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => h.auth }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'tienda' }) }))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
vi.mock('@/api', () => ({ default: { get: async () => ({ data: {} }), post: h.post, put: h.put, patch: async () => ({ data: {} }) } }))
vi.mock('@/hooks/useStoresAnalysis', () => ({ useStoresStorePerformance: () => ({ data: undefined }) }))
vi.mock('@/services/stockDashboard.service', () => ({ getItemCategories: async () => ({}) }))
vi.mock('@/services/tpv-messages.service', () => ({ getTpvMessages: async () => ({}) }))
vi.mock('@/pages/playtelecom/Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/TpvConfig/components/OrgCategoryConfigSection', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/TpvConfig/components', () => ({
  ModuleToggles: () => null,
  CategoryEditor: () => null,
  PhonePreview: () => null,
  TerminalManagement: () => null,
  MessagesSection: () => null,
  OrgMessagesSection: () => null,
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
// La lista de giros es un Select de Radix, que jsdom no abre.
vi.mock('@/components/ui/select', () => ({
  Select: ({ onValueChange }: { onValueChange: (v: string) => void }) => (
    <button type="button" onClick={() => onValueChange('RETAIL_STORE')}>
      giro
    </button>
  ),
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}))
vi.mock('use-places-autocomplete', async () => {
  const React = await import('react')
  return {
    default: function usePlacesDePrueba() {
      const [value, setValue] = React.useState('')
      const sugerencia = {
        place_id: 'p1',
        description: 'Reforma 12, CDMX',
        structured_formatting: { main_text: 'Reforma 12', secondary_text: 'CDMX' },
      }
      return {
        ready: true,
        value,
        setValue: (v: string) => setValue(v),
        suggestions: { status: value ? 'OK' : '', data: value ? [sugerencia] : [] },
        clearSuggestions: () => {},
        init: () => {},
      }
    },
    getGeocode: h.geocode,
    getLatLng: () => ({ lat: 19.4, lng: -99.1 }),
  }
})

configure({ asyncUtilTimeout: 5_000 })
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red'))) // la zona horaria es opcional
afterAll(() => vi.unstubAllGlobals())

/** Lo que contesta Google a la sugerencia elegida. */
const lugarDeGoogle = [
  {
    formatted_address: 'Reforma 12, 06600 CDMX',
    address_components: [
      { types: ['locality'], long_name: 'Ciudad de México', short_name: 'CDMX' },
      { types: ['postal_code'], long_name: '06600', short_name: '06600' },
    ],
  },
]

const onNext = vi.fn()
beforeEach(() => {
  for (const f of [h.geocode, h.toast, onNext]) f.mockReset()
  h.post.mockClear()
  h.put.mockClear()
})

const Envuelto = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={['/wl/venues/tienda/tpv-config']}>{children}</MemoryRouter>
  </QueryClientProvider>
)

interface Pantalla {
  nombre: string
  abrir: () => Promise<void>
  campo: string
  /** Con qué se sigue: «Siguiente» o «Guardar». */
  seguir: string
  /** Lo que salió de la pantalla, con `address` ya con el mismo nombre en las cuatro. */
  salio: () => Record<string, unknown> | undefined
}

const pantallas: Pantalla[] = [
  {
    nombre: 'alta, «Cuéntanos de tu negocio»',
    abrir: async () => {
      render(<BusinessInfoStep data={{ businessName: 'Negocio', phone: '+525512345678' }} onNext={onNext} />, { wrapper: Envuelto })
    },
    campo: 'step2.addressPlaceholder',
    seguir: 'wizard.next',
    salio: () => onNext.mock.lastCall?.[0],
  },
  {
    nombre: 'alta, datos legales',
    abrir: async () => {
      render(<IdentityStep data={{ legalFirstName: 'Ana', legalLastName: 'Ruiz' }} onNext={onNext} />, { wrapper: Envuelto })
    },
    campo: 'step5.legalAddressPlaceholder',
    seguir: 'wizard.next',
    salio: () => {
      const d = onNext.mock.lastCall?.[0]
      return d && { address: d.legalAddress, city: d.legalCity, zipCode: d.legalZipCode }
    },
  },
  {
    nombre: '«Agregar sucursal»',
    abrir: async () => {
      render(
        <Dialog open>
          <AddVenueDialog onClose={() => {}} navigate={() => {}} />
        </Dialog>,
        { wrapper: Envuelto },
      )
      await userEvent.type(screen.getByPlaceholderText('addDialog.fields.namePlaceholder'), 'Sucursal')
      await userEvent.click(screen.getByText('giro'))
    },
    campo: 'addDialog.fields.addressPlaceholder',
    seguir: 'save',
    salio: () => h.post.mock.lastCall?.[1] as Record<string, unknown> | undefined,
  },
  {
    nombre: 'configuración de terminales, «Información de la tienda»',
    abrir: async () => {
      render(<TpvConfiguration />, { wrapper: Envuelto })
    },
    campo: 'Buscar direccion...',
    seguir: 'common:saveChanges',
    salio: () => h.put.mock.lastCall?.[1] as Record<string, unknown> | undefined,
  },
]

describe.each(pantallas)('dirección escrita a mano · $nombre', ({ abrir, campo, seguir, salio }) => {
  const direccion = () => screen.getByPlaceholderText(campo) as HTMLInputElement
  const boton = () => screen.getByRole('button', { name: seguir }) as HTMLButtonElement
  const escribir = async (texto: string) => {
    await userEvent.clear(direccion())
    await userEvent.type(direccion(), texto)
  }

  it('sin elegir sugerencia, sale lo que se escribió', async () => {
    await abrir()
    await escribir('Calle 5, local 3')
    await userEvent.click(boton())
    await waitFor(() => expect(salio()).toMatchObject({ address: 'Calle 5, local 3' }))
  })

  it('con una sugerencia elegida, espera a Google: no sale el pedazo tecleado', async () => {
    let contestar = (_: unknown) => {}
    h.geocode.mockImplementationOnce(() => new Promise(ok => (contestar = ok)))
    await abrir()
    await escribir('Refor')
    await userEvent.click(await screen.findByText('Reforma 12'))
    expect(boton()).toBeDisabled()

    await act(async () => contestar(lugarDeGoogle))
    await waitFor(() => expect(boton()).toBeEnabled())
    await userEvent.click(boton())
    await waitFor(() => expect(salio()).toMatchObject({ address: 'Reforma 12, 06600 CDMX', city: 'Ciudad de México' }))
  })
})

it('alta: el error de «obligatoria» se quita al escribir, y sin dirección sigue saliendo', async () => {
  await pantallas[0].abrir()
  await userEvent.click(screen.getByRole('button', { name: 'wizard.next' }))
  expect(screen.getByText('step2.addressRequired')).toBeInTheDocument()
  expect(onNext).not.toHaveBeenCalled()
  await userEvent.type(screen.getByPlaceholderText('step2.addressPlaceholder'), 'C')
  expect(screen.queryByText('step2.addressRequired')).not.toBeInTheDocument()
})

// En estas tres la ciudad y el CP no se ven: si se quedan los de otra dirección, nadie se entera.
describe.each(pantallas.slice(0, 3))('ciudad y CP de la dirección elegida · $nombre', ({ abrir, campo, seguir, salio }) => {
  const elegirYEscribir = async (cambio: (campo: HTMLElement) => Promise<void>) => {
    h.geocode.mockResolvedValueOnce(lugarDeGoogle)
    await abrir()
    await userEvent.type(screen.getByPlaceholderText(campo), 'Refor')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(screen.getByPlaceholderText(campo)).toHaveValue('Reforma 12, 06600 CDMX'))
    await cambio(screen.getByPlaceholderText(campo))
    await userEvent.click(screen.getByRole('button', { name: seguir }))
    await waitFor(() => expect(salio()).toBeTruthy())
    return salio()!
  }

  it('agregarle «local 3» los conserva', async () => {
    const d = await elegirYEscribir(c => userEvent.type(c, ', local 3'))
    expect(d).toMatchObject({ address: 'Reforma 12, 06600 CDMX, local 3', city: 'Ciudad de México', zipCode: '06600' })
  })

  it('escribir otra encima los quita: nunca la calle nueva con el CP de antes', async () => {
    const d = await elegirYEscribir(async c => {
      await userEvent.clear(c)
      await userEvent.type(c, 'Calle 5')
    })
    expect(d.address).toBe('Calle 5')
    expect(d.city || '').toBe('')
    expect(d.zipCode || '').toBe('')
  })
})

it('alta: «no tengo local físico» a media búsqueda deja seguir y no manda el pedazo tecleado', async () => {
  h.geocode.mockImplementationOnce(() => new Promise(() => {}))
  await pantallas[0].abrir()
  await userEvent.type(screen.getByPlaceholderText('step2.addressPlaceholder'), 'Refor')
  await userEvent.click(await screen.findByText('Reforma 12'))
  await userEvent.click(screen.getByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: 'wizard.next' }))
  expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ noPhysicalAddress: true, address: '' }))
})

it('«Agregar sucursal»: lo que quedó en blanco no viaja como texto vacío (el SERVIDOR lo rechaza con 400)', async () => {
  await pantallas[2].abrir()
  await userEvent.type(screen.getByPlaceholderText('addDialog.fields.addressPlaceholder'), 'Calle 5, local 3')
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() => expect(h.post).toHaveBeenCalled())
  expect(Object.entries(h.post.mock.lastCall![1] as object).filter(([, v]) => v === '')).toEqual([])
})

it('configuración de terminales: escribir «local 3» no borra la ciudad, el estado ni el CP de la tienda', async () => {
  await pantallas[3].abrir()
  await userEvent.type(screen.getByPlaceholderText('Buscar direccion...'), ', local 3')
  await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  await waitFor(() => expect(h.put).toHaveBeenCalled())
  expect(h.put.mock.lastCall![1]).toMatchObject({ address: 'Centro 1, local 3', city: 'Puebla', state: 'Puebla', zipCode: '72000' })
})

it('configuración de terminales: mientras guarda no se edita (se perdía lo corregido con «guardada» en pantalla)', async () => {
  let responder = (_: { data: object }) => {}
  h.put.mockImplementationOnce(() => new Promise(ok => (responder = ok)))
  await pantallas[3].abrir()
  const direccion = screen.getByPlaceholderText('Buscar direccion...')
  await userEvent.type(direccion, ', local 3')
  await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  await waitFor(() => expect(direccion).toBeDisabled())
  expect(screen.getByPlaceholderText('Nombre de la tienda')).toBeDisabled()
  await act(async () => responder({ data: {} }))
  await waitFor(() => expect(direccion).toBeEnabled())
  expect(direccion).toHaveValue('Centro 1, local 3')
})
