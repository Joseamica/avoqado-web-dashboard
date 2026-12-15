// hz:25800c00:D2: en las pantallas que piden una dirección, lo tecleado a mano cuenta como escrito, y mientras Google contesta la sugerencia
// elegida no se puede seguir (viajaría el pedazo tecleado). Campo real; sólo se finge Google.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog } from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { AddVenueDialog } from '@/components/Sidebar/add-venue-dialog'
import { BusinessInfoStep } from '@/pages/Setup/steps/BusinessInfoStep'
import { IdentityStep } from '@/pages/Setup/steps/IdentityStep'
import { TpvConfiguration } from '@/pages/playtelecom/TpvConfig/TpvConfiguration'
import { TerminalPurchaseWizard } from '@/pages/Tpv/components/purchase-wizard/TerminalPurchaseWizard'
import { Step2ShippingInfo, type Step2Data } from '@/pages/Tpv/components/purchase-wizard/wizard-steps/Step2ShippingInfo'
import { AUTH_STATUS_QUERY_KEY } from '@/services/auth.service'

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
  /** La sucursal que lee la compra de terminal. */
  ficha: undefined as object | undefined,
  /** `GET /auth/status`: la copia que se relee al guardar. `activeVenue` se queda con la de cuando se entró. */
  sesion: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock('@/hooks/use-google-maps', () => ({ useGoogleMaps: () => ({ isLoaded: true }) }))
vi.mock('@/context/AuthContext', async () => {
  const { useQuery } = await import('@tanstack/react-query')
  const { AUTH_STATUS_QUERY_KEY } = await import('@/services/auth.service')
  return {
    useAuth: () => {
      const { data } = useQuery<any>({ queryKey: AUTH_STATUS_QUERY_KEY, queryFn: h.sesion })
      return { ...h.auth, allVenues: data?.allVenues ?? [] }
    },
  }
})
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'tienda', venue: h.ficha }) }))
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

const sesionCon = (tienda: object) => ({ authenticated: true, user: { venues: [tienda] }, allVenues: [tienda, { id: 'v2' }] })
const nuncaContesta = () => new Promise(() => {})

const onNext = vi.fn()
beforeEach(() => {
  for (const f of [h.geocode, h.toast, onNext]) f.mockReset()
  h.ficha = h.auth.activeVenue
  h.sesion.mockReset().mockResolvedValue(sesionCon(h.auth.activeVenue))
  h.post.mockClear()
  h.put.mockClear()
})

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})
const Envuelto = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>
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

  it('cambiarla por error y volver a dejarla igual no los pierde', async () => {
    const d = await elegirYEscribir(async c => {
      await userEvent.type(c, '{Backspace}')
      expect(c).toHaveValue('Reforma 12, 06600 CDM')
      await userEvent.type(c, 'X')
    })
    expect(d).toMatchObject({ address: 'Reforma 12, 06600 CDMX', city: 'Ciudad de México', zipCode: '06600' })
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
  expect(h.put.mock.lastCall![1]).toEqual({ address: 'Centro 1, local 3' })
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
  h.sesion.mockImplementation(nuncaContesta) // la relectura no puede dejar la ficha apagada
  await act(async () => responder({ data: {} }))
  await waitFor(() => expect(direccion).toBeEnabled())
  expect(direccion).toHaveValue('Centro 1, local 3')
})

it('configuración de terminales: enseña la copia fresca, no la de cuando se entró', async () => {
  h.sesion.mockResolvedValue(sesionCon({ ...h.auth.activeVenue, address: 'Centro 1, local 3' }))
  await pantallas[3].abrir()
  await waitFor(() => expect(screen.getByPlaceholderText('Buscar direccion...')).toHaveValue('Centro 1, local 3'))
})

it('configuración de terminales: al confirmar el guardado, la copia de la sesión ya trae lo nuevo aunque la relectura no llegue', async () => {
  await pantallas[3].abrir()
  await waitFor(() => expect(qc.getQueryData(AUTH_STATUS_QUERY_KEY)).toBeTruthy())
  h.sesion.mockImplementation(nuncaContesta)
  await userEvent.type(screen.getByPlaceholderText('Buscar direccion...'), ', local 3')
  await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  await waitFor(() =>
    expect(qc.getQueryData(AUTH_STATUS_QUERY_KEY)).toEqual(sesionCon({ ...h.auth.activeVenue, address: 'Centro 1, local 3' })),
  )
})

it('configuración de terminales: una relectura no pisa lo que se está escribiendo', async () => {
  await pantallas[3].abrir()
  await userEvent.type(screen.getByPlaceholderText('Buscar direccion...'), ', local 3')
  act(() => void qc.setQueryData(AUTH_STATUS_QUERY_KEY, sesionCon({ ...h.auth.activeVenue, phone: '5512345678' })))
  expect(screen.getByPlaceholderText('Buscar direccion...')).toHaveValue('Centro 1, local 3')
  expect(screen.getByRole('button', { name: 'common:saveChanges' })).toBeEnabled()
})

it('configuración de terminales: sólo viaja lo que se tocó; salir y volver a medio guardado no regresa la dirección de antes', async () => {
  let confirmar = (_: { data: object }) => {}
  h.put.mockImplementationOnce(() => new Promise(ok => (confirmar = ok)))
  const { unmount } = render(<TpvConfiguration />, { wrapper: Envuelto })
  await userEvent.type(screen.getByPlaceholderText('Buscar direccion...'), ', local 3')
  await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  expect(h.put.mock.lastCall![1]).toEqual({ address: 'Centro 1, local 3' })

  // Sale, vuelve y empieza a cambiar el nombre ANTES de que el SERVIDOR confirme la dirección.
  h.sesion.mockImplementation(nuncaContesta)
  unmount()
  render(<TpvConfiguration />, { wrapper: Envuelto })
  await userEvent.type(screen.getByPlaceholderText('Nombre de la tienda'), ' Norte')
  await act(async () => confirmar({ data: {} }))
  await waitFor(() => expect(screen.getByPlaceholderText('Buscar direccion...')).toHaveValue('Centro 1, local 3'))
  expect(screen.getByPlaceholderText('Nombre de la tienda')).toHaveValue('Tienda Norte')
  await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
  expect(h.put.mock.lastCall![1]).toEqual({ name: 'Tienda Norte' })
})

it('configuración de terminales: la ubicación sólo viaja con una sugerencia elegida (la sesión no la trae: iba null y la borraba)', async () => {
  await pantallas[3].abrir()
  const direccion = screen.getByPlaceholderText('Buscar direccion...')
  const guardar = () => userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
  await userEvent.type(direccion, ', local 3')
  await guardar()
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(1))
  expect(h.put.mock.lastCall![1]).not.toHaveProperty('latitude')
  expect(h.put.mock.lastCall![1]).not.toHaveProperty('longitude')

  h.geocode.mockResolvedValueOnce(lugarDeGoogle)
  await waitFor(() => expect(direccion).toBeEnabled())
  await userEvent.type(direccion, 'x')
  await userEvent.click(await screen.findByText('Reforma 12'))
  await waitFor(() => expect(direccion).toHaveValue('Reforma 12, 06600 CDMX'))
  await guardar()
  await waitFor(() => expect(h.put).toHaveBeenCalledTimes(2))
  expect(h.put.mock.lastCall![1]).toMatchObject({ latitude: 19.4, longitude: -99.1 })
})

describe('configuración de terminales: la ciudad, el estado y el CP se ven y se corrigen', () => {
  const ciudad = () => screen.getByLabelText('venue:edit.labels.city')
  const cp = () => screen.getByLabelText('venue:edit.labels.zipCode')
  const elegirOtraCiudad = async () => {
    h.geocode.mockResolvedValueOnce(lugarDeGoogle)
    await pantallas[3].abrir()
    const direccion = screen.getByPlaceholderText('Buscar direccion...')
    expect(ciudad()).toHaveValue('Puebla')
    await userEvent.type(direccion, 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(ciudad()).toHaveValue('Ciudad de México'))
    expect(cp()).toHaveValue('06600')
    return direccion
  }
  const guardar = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'common:saveChanges' }))
    await waitFor(() => expect(h.put).toHaveBeenCalled())
    return h.put.mock.lastCall![1]
  }

  it('corregirle el número a la sugerencia conserva su ciudad y su ubicación', async () => {
    const direccion = await elegirOtraCiudad()
    await userEvent.clear(direccion)
    await userEvent.type(direccion, 'Reforma 14, 06600 CDMX')
    expect(await guardar()).toMatchObject({ address: 'Reforma 14, 06600 CDMX', city: 'Ciudad de México', zipCode: '06600', latitude: 19.4 })
  })

  it('arrepentirse: se guarda la ciudad que quedó a la vista, sin la ubicación de la otra', async () => {
    const direccion = await elegirOtraCiudad()
    await userEvent.clear(direccion)
    await userEvent.type(direccion, 'CENTRO 1')
    await userEvent.clear(ciudad())
    await userEvent.type(ciudad(), 'Puebla')
    await userEvent.clear(cp())
    await userEvent.type(cp(), '72000')
    const enviado = await guardar()
    expect(enviado).toMatchObject({ address: 'CENTRO 1', city: 'Puebla', zipCode: '72000' })
    expect(enviado).not.toHaveProperty('latitude')
  })

  it('mientras Google contesta no se corrigen: la respuesta los pisaría', async () => {
    let contestar = (_: unknown) => {}
    h.geocode.mockImplementationOnce(() => new Promise(ok => (contestar = ok)))
    await pantallas[3].abrir()
    await userEvent.type(screen.getByPlaceholderText('Buscar direccion...'), 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    expect(ciudad()).toBeDisabled()
    expect(cp()).toBeDisabled()
    await act(async () => contestar(lugarDeGoogle))
    await waitFor(() => expect(ciudad()).toBeEnabled())
    expect(ciudad()).toHaveValue('Ciudad de México')
  })

  it('completar o corregir el CP de la sugerencia no le quita la ubicación (Google a veces no lo trae)', async () => {
    await elegirOtraCiudad()
    await userEvent.clear(cp())
    await userEvent.type(cp(), '06610')
    expect(await guardar()).toMatchObject({ address: 'Reforma 12, 06600 CDMX', zipCode: '06610', latitude: 19.4, longitude: -99.1 })
  })

  it('ponerle el CP a una tienda que no lo tiene manda sólo el CP', async () => {
    h.sesion.mockResolvedValue(sesionCon({ ...h.auth.activeVenue, zipCode: null }))
    await pantallas[3].abrir()
    await waitFor(() => expect(cp()).toHaveValue(''))
    await userEvent.type(cp(), '72000')
    expect(await guardar()).toEqual({ zipCode: '72000' })
  })
})

describe('compra de terminal, «Dirección de envío»', () => {
  const compra = (open = true) => <TerminalPurchaseWizard open={open} onOpenChange={() => {}} onSuccess={() => {}} />
  const alEnvio = async () => {
    await userEvent.click(document.querySelector('[data-tour^=tpv-cart-add-]')!)
    await userEvent.click(document.querySelector('[data-tour=tpv-wizard-next]')!)
  }
  const domicilio = () => screen.getByPlaceholderText('purchaseWizard.step2.addressPlaceholder')

  it('si la ficha cambia mientras se mira el envío, entra el domicilio nuevo; si ya se escribió, no lo pisa', async () => {
    const { rerender } = render(compra(), { wrapper: Envuelto })
    await alEnvio()
    await waitFor(() => expect(domicilio()).toHaveValue('Centro 1'))
    h.ficha = { ...h.auth.activeVenue, address: 'Centro 2' }
    rerender(compra())
    await waitFor(() => expect(domicilio()).toHaveValue('Centro 2'))

    await userEvent.type(domicilio(), ', local 3')
    h.ficha = { ...h.auth.activeVenue, address: 'Centro 9' }
    rerender(compra())
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(domicilio()).toHaveValue('Centro 2, local 3')
  })

  it('elegir la sugerencia del mismo domicilio también cuenta como escribir: regresar no la quita', async () => {
    h.geocode.mockResolvedValueOnce(lugarDeGoogle)
    render(compra(), { wrapper: Envuelto })
    await alEnvio()
    await waitFor(() => expect(domicilio()).toHaveValue('Centro 1'))
    await userEvent.type(domicilio(), 'x{Backspace}')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(domicilio()).toHaveValue('Reforma 12, 06600 CDMX'))
    await userEvent.click(screen.getByRole('button', { name: 'back' }))
    await userEvent.click(document.querySelector('[data-tour=tpv-wizard-next]')!)
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(domicilio()).toHaveValue('Reforma 12, 06600 CDMX')
  })

  it('la sugerencia del mismo domicilio trae el CP que faltaba, y se queda', async () => {
    h.ficha = { ...h.auth.activeVenue, address: 'Reforma 12, 06600 CDMX', zipCode: null }
    h.geocode.mockResolvedValueOnce(lugarDeGoogle)
    render(compra(), { wrapper: Envuelto })
    await alEnvio()
    const cp = () => screen.getByPlaceholderText('purchaseWizard.step2.postalCodePlaceholder')
    await waitFor(() => expect(domicilio()).toHaveValue('Reforma 12, 06600 CDMX'))
    expect(cp()).toHaveValue('')
    await userEvent.type(domicilio(), 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(domicilio()).toHaveValue('Reforma 12, 06600 CDMX'))
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(cp()).toHaveValue('06600')
  })

  it('cerrar y volver a abrir empieza de cero, aunque no haya sucursal de donde precargar', async () => {
    h.ficha = undefined
    const { rerender } = render(compra(), { wrapper: Envuelto })
    await alEnvio()
    await userEvent.type(domicilio(), 'Calle de otro intento')
    rerender(compra(false))
    rerender(compra())
    await alEnvio()
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(domicilio()).toHaveValue('')
  })

  it('regresar a corregir no repone el domicilio precargado', async () => {
    render(<TerminalPurchaseWizard open onOpenChange={() => {}} onSuccess={() => {}} />, { wrapper: Envuelto })
    const regresar = () => userEvent.click(screen.getByRole('button', { name: 'back' }))
    const seguir = () => userEvent.click(document.querySelector('[data-tour=tpv-wizard-next]')!)
    const campo = () => screen.getByPlaceholderText('purchaseWizard.step2.addressPlaceholder')
    await userEvent.click(document.querySelector('[data-tour^=tpv-cart-add-]')!)
    await seguir()
    await waitFor(() => expect(campo()).toHaveValue('Centro 1'))
    await act(() => new Promise(r => setTimeout(r, 30))) // el precargado entra en la siguiente vuelta
    await userEvent.type(screen.getByPlaceholderText('purchaseWizard.step2.contactEmailPlaceholder'), 'prueba@avoqado.io')
    await userEvent.type(screen.getByPlaceholderText('purchaseWizard.step2.contactPhonePlaceholder'), '5512345678')
    await userEvent.type(campo(), ', local 3')

    // Al carrito, antes de haber seguido…
    await regresar()
    await seguir()
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(campo()).toHaveValue('Centro 1, local 3')

    // …y desde el pago.
    await seguir()
    await waitFor(() => expect(screen.queryByPlaceholderText('purchaseWizard.step2.addressPlaceholder')).toBeNull())
    await regresar()
    await act(() => new Promise(r => setTimeout(r, 30)))
    expect(campo()).toHaveValue('Centro 1, local 3')
  })

  const buscando = vi.fn()
  let pedido: () => Step2Data
  function Envio() {
    const form = useForm<Step2Data>({
      defaultValues: { address: 'Centro 1', city: 'Puebla', state: 'Puebla', postalCode: '72000', country: 'MX' },
    })
    pedido = form.getValues
    return (
      <Form {...form}>
        <Step2ShippingInfo form={form} onBuscandoDireccion={buscando} />
      </Form>
    )
  }

  it('lo que se agrega al domicilio precargado va en el pedido', async () => {
    render(<Envio />)
    await userEvent.type(screen.getByPlaceholderText('purchaseWizard.step2.addressPlaceholder'), ', local 3')
    expect(pedido()).toMatchObject({ address: 'Centro 1, local 3', city: 'Puebla', postalCode: '72000' })
  })

  it('avisa mientras Google contesta, para no seguir con la calle a medias', async () => {
    let contestar = (_: unknown) => {}
    h.geocode.mockImplementationOnce(() => new Promise(ok => (contestar = ok)))
    render(<Envio />)
    await userEvent.type(screen.getByPlaceholderText('purchaseWizard.step2.addressPlaceholder'), 'x')
    await userEvent.click(await screen.findByText('Reforma 12'))
    await waitFor(() => expect(buscando).toHaveBeenCalledWith(true))
    expect(screen.getByPlaceholderText('purchaseWizard.step2.cityPlaceholder')).toBeDisabled()
    await act(async () => contestar(lugarDeGoogle))
    await waitFor(() => expect(buscando).toHaveBeenLastCalledWith(false))
    expect(pedido()).toMatchObject({ address: 'Reforma 12, 06600 CDMX', city: 'Ciudad de México', postalCode: '06600' })
  })
})
