import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import i18n from '@/i18n'
import type { BusinessPanel } from '@/services/auth.service'
import { VenuesSwitcher } from '../venues-switcher'

// El selector de sucursal para quien tiene varias: primer renglón fijo, un renglón por negocio y buscador. Todo inventado.
const m = vi.hoisted(() => ({ auth: {} as Record<string, unknown>, switchVenue: vi.fn(), sesion: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => m.auth }))
vi.mock('@/services/auth.service', async real => ({ ...(await real<object>()), switchVenue: (...a: unknown[]) => m.sesion(...a) }))
vi.mock('@/services/impersonation.service', () => ({ default: { getStatus: async () => ({ isImpersonating: false }) } }))
vi.mock('@/services/chatService', () => ({ notifyVenueChange: vi.fn() }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenuePlanTier: () => ({ tier: null, basic: false, nombre: null }) }))
vi.mock('@/hooks/use-current-organization', () => ({
  useCurrentOrganization: () => ({ organization: null, orgId: 'a', isOwner: (m.auth.user as { role: string }).role === 'OWNER' }),
}))
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => ({ estado: 'cargando' }) }))
vi.mock('../add-venue-dialog', () => ({ AddVenueDialog: () => null }))

const sucursal = (name: string, organizationId = 'a', o: Record<string, unknown> = {}) => ({
  id: `id-${name}`,
  name,
  slug: name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, ''),
  organizationId,
  organization: { id: organizationId, name: { a: 'Negocio Norte', b: 'Negocio Sur', c: 'Negocio Ajeno' }[organizationId] },
  role: 'OWNER',
  status: 'ACTIVE',
  ...o,
})
const CENTRO = sucursal('Centro')
const TODAS = [CENTRO, sucursal('Jardín'), sucursal('Almacén'), sucursal('Puerto', 'b'), sucursal('Esquina', 'c', { role: 'WAITER' })]
const ALL = { entry: { kind: 'ALL' }, organizations: [] } as BusinessPanel
const SOLO_A = { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations: [] } as BusinessPanel

/** Su registro en cada negocio: dueña de Norte y Sur, nunca del ajeno. */
const DUENA = ['a', 'b'].map(organizationId => ({ organizationId, role: 'OWNER' }))

const Donde = () => <output data-testid="ruta">{useLocation().pathname}</output>
const ruta = () => screen.getByTestId('ruta').textContent

function montar(businessPanel: BusinessPanel | null | undefined, venues = TODAS, role = 'OWNER', suyo = {}) {
  m.auth = {
    user: {
      role,
      venues,
      organizationMemberships: role === 'OWNER' ? DUENA : [],
      ...(businessPanel !== undefined && { businessPanel }),
      ...suyo,
    },
    allVenues: venues,
    activeVenue: venues[0],
    isAuthenticated: true,
    isLoading: false,
    checkVenueAccess: () => true,
    switchVenue: m.switchVenue,
    getVenueBySlug: (slug: string) => venues.find(v => v.slug === slug) ?? null,
    getVenueBasePath: (v: { slug: string }) => `/venues/${v.slug}`,
  }
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/venues/${venues[0].slug}/orders`]}>
        <SidebarProvider>
          <VenuesSwitcher venues={venues as never} defaultVenue={venues[0] as never} />
        </SidebarProvider>
        <Donde />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const abrir = async () => {
  await userEvent.click(screen.getByRole('button', { name: /Centro/ }))
  return within(await screen.findByRole('dialog'))
}
const renglones = (lista: ReturnType<typeof within>) => lista.getAllByRole('option').map(r => r.textContent)

beforeAll(async () => void (await i18n.changeLanguage('es')))
beforeEach(() => {
  localStorage.clear()
  m.switchVenue.mockReset().mockResolvedValue(undefined)
  m.sesion.mockReset().mockResolvedValue({})
})

describe('selector de quien tiene varias sucursales', () => {
  it('el navegador no tiene espacio para recordar la sucursal: la pantalla abre igual (hz:dffff673:D3)', () => {
    vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
      throw new DOMException('lleno', 'QuotaExceededError')
    })
    montar(ALL, TODAS, 'OWNER')
    expect(screen.getByRole('button', { name: /Centro/ })).toBeInTheDocument()
  })

  it('el catálogo maestro abre sus productos, el primer renglón de su menú', async () => {
    const membresia = { organizationId: 'a', organizationName: 'Negocio Norte', role: 'OWNER', masterCatalogVisible: true }
    montar(ALL, TODAS, 'OWNER', { organizationMemberships: [membresia] })
    await userEvent.click((await abrir()).getByRole('option', { name: /Catálogo maestro/ }))
    expect(ruta()).toBe('/organizations/a/master-catalog/items')
  })

  it('entry ALL: primer renglón «Todos mis negocios»; ORGANIZATION: «Todas mis sucursales»; null o sin campo: no sale', async () => {
    const casos: [BusinessPanel | null | undefined, string | null, string | null, typeof TODAS?][] = [
      [ALL, 'Todos mis negocios', '/my-businesses'],
      [SOLO_A, 'Todas mis sucursales', '/organizations/a', TODAS.slice(0, 3)],
      [{ entry: null, organizations: [] }, null, null],
      [null, null, null],
      [undefined, null, null],
    ]
    for (const [campo, nombre, destino, suyas] of casos) {
      const { unmount } = montar(campo, suyas)
      const lista = await abrir()
      if (nombre) {
        expect(renglones(lista)[0]).toContain(nombre)
        await userEvent.click(lista.getByRole('option', { name: new RegExp(nombre) }))
        expect(ruta()).toBe(destino)
      } else {
        expect(lista.queryByText(/^Tod[oa]s mis/)).toBeNull()
      }
      unmount()
    }
  })

  it('el renglón de cada negocio se toca completo y abre /organizations/:id', async () => {
    montar(ALL)
    const lista = await abrir()
    expect(lista.queryByText('Ir a org')).toBeNull()
    await userEvent.click(lista.getByRole('option', { name: /Negocio Sur/ }))
    expect(ruta()).toBe('/organizations/b')
  })

  it('su negocio es un renglón con sus sucursales, aunque ahí su puesto sea ADMIN', async () => {
    const venues = [{ ...CENTRO, role: 'ADMIN' }, sucursal('Jardín', 'a', { role: 'ADMIN' }), sucursal('Puerto', 'b')]
    montar(SOLO_A, venues)
    const lista = await abrir()
    expect(lista.getByRole('option', { name: /Negocio Norte/ })).toHaveTextContent('2 sucursales')
    expect(lista.queryByText('Otras sucursales')).toBeNull()
    await userEvent.click(lista.getByRole('option', { name: /Negocio Norte/ }))
    expect(ruta()).toBe('/organizations/a')
  })

  it('el almacén y la sucursal donde es mesera siguen en el selector', async () => {
    montar(ALL)
    const lista = await abrir()
    expect(lista.getByRole('option', { name: 'Almacén' })).toBeInTheDocument()
    expect(lista.getByText('Otras sucursales')).toBeInTheDocument()
    expect(lista.getByRole('option', { name: /^Esquina/ })).toBeInTheDocument()
    // No es dueña ahí: su negocio no es un renglón.
    expect(lista.queryByRole('option', { name: /^N?Negocio Ajeno/ })).toBeNull()
  })

  // hz:0817eb11:D2: ve y opera sus sucursales; el negocio no es suyo y no se le ofrece.
  it('dueña de dos sucursales de un negocio ajeno: «Todas mis sucursales» y las suyas, sin el renglón del negocio', async () => {
    const suyas = [CENTRO, sucursal('Jardín')]
    montar({ entry: { kind: 'ALL' }, organizations: [{ id: 'a', name: 'Negocio Norte' }] }, suyas, 'OWNER', {
      organizationMemberships: [{ organizationId: 'a', role: 'MEMBER' }],
    })
    const lista = await abrir()
    expect(renglones(lista)).toEqual(['Todas mis sucursales2 sucursales', 'Centro', 'Jardín'])
    await userEvent.click(lista.getByRole('option', { name: /Todas mis sucursales/ }))
    expect(ruta()).toBe('/my-businesses')
  })

  it('abre marcando donde está, no el primer renglón', async () => {
    montar(ALL)
    const lista = await abrir()
    expect(lista.getByRole('option', { selected: true })).toHaveTextContent(/^Centro$/)
    // Al buscar, Intro abre lo primero que encontró.
    await userEvent.type(lista.getByPlaceholderText('Buscar negocio o sucursal…'), 'negocio sur{Enter}')
    expect(ruta()).toBe('/organizations/b')
  })

  it('los otros negocios salen cerrados y se despliegan sin salir de donde está', async () => {
    montar(ALL)
    const lista = await abrir()
    expect(lista.queryByRole('option', { name: 'Puerto' })).toBeNull()
    await userEvent.click(lista.getByRole('button', { name: 'Ver sucursales de Negocio Sur' }))
    expect(ruta()).toBe('/venues/centro/orders')
    await userEvent.click(lista.getByRole('option', { name: 'Puerto' }))
    // Estando ya en una sucursal se cambia como siempre: se queda en la misma página.
    expect(m.switchVenue).toHaveBeenCalledWith('puerto')
  })

  it('con el teclado: flecha derecha despliega el negocio marcado e izquierda lo pliega', async () => {
    montar(ALL)
    const lista = await abrir()
    const sur = () => lista.getByRole('option', { name: /Negocio Sur/ })
    expect(sur()).toHaveAttribute('aria-expanded', 'false')
    expect(lista.getByRole('option', { name: 'Centro' })).not.toHaveAttribute('aria-expanded')
    await userEvent.keyboard('{ArrowRight}') // en una sucursal no hay nada que desplegar
    while (sur().getAttribute('aria-selected') !== 'true') await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowRight}')
    expect(sur()).toHaveAttribute('aria-expanded', 'true')
    expect(sur()).toHaveAttribute('aria-selected', 'true')
    expect(lista.getByRole('option', { name: 'Puerto' })).toBeInTheDocument()
    await userEvent.keyboard('{ArrowLeft}')
    expect(sur()).toHaveAttribute('aria-expanded', 'false')
    expect(lista.queryByRole('option', { name: 'Puerto' })).toBeNull()
    // Con texto en el buscador, las flechas son del cursor: al borrarlo, el negocio sigue como estaba.
    const buscador = lista.getByPlaceholderText('Buscar negocio o sucursal…')
    await userEvent.type(buscador, 'negocio sur{ArrowRight}')
    expect(lista.getByRole('option', { selected: true })).toHaveTextContent('Negocio Sur1 sucursal')
    await userEvent.clear(buscador)
    expect(sur()).toHaveAttribute('aria-expanded', 'false')
  })

  it('busca negocios y sucursales sin acentos, dice de qué negocio es cada una y no pierde el foco', async () => {
    montar(ALL)
    const lista = await abrir()
    const buscador = lista.getByPlaceholderText('Buscar negocio o sucursal…')
    await userEvent.type(buscador, 'jardin')
    expect(buscador).toHaveFocus()
    expect(buscador).toHaveValue('jardin')
    expect(renglones(lista)).toEqual(['JardínNegocio Norte'])
    await userEvent.clear(buscador)
    await userEvent.type(buscador, 'puerto') // su negocio está cerrado
    expect(renglones(lista)).toEqual(['PuertoNegocio Sur'])
    await userEvent.clear(buscador)
    await userEvent.type(buscador, 'negocio sur')
    expect(lista.getByRole('option', { name: /1 sucursal/ })).toHaveTextContent('Negocio Sur')
    await userEvent.clear(buscador)
    await userEvent.type(buscador, 'zzz')
    expect(lista.getByText('No encontramos ese negocio o sucursal.')).toBeInTheDocument()
  })

  /** Nueve en Negocio Norte: se ven las cinco primeras por nombre y la de ahora; quedan escondidas Siete, Tres y Uno. */
  const muchas = (siete = {}) => [
    sucursal('Zona Centro'),
    ...['Centro', 'Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'].map(n => sucursal(n)),
    sucursal('Siete', 'a', siete),
    sucursal('Puerto', 'b'),
  ]

  it('un negocio con muchas enseña las primeras, la de ahora y «y N más»', async () => {
    // La de ahora es la última por nombre: se ve aunque no esté entre las primeras.
    montar(ALL, muchas())
    const lista = await abrir()
    const zona = lista.getByRole('option', { name: 'Zona Centro' })
    expect(zona).toHaveAttribute('aria-current', 'page')
    await userEvent.click(lista.getByRole('option', { name: 'y 3 más' }))
    // Sigue en su lugar: marca la primera que apareció, y otro Intro abre ésa y no el primer renglón.
    const aparecio = lista.getByRole('option', { selected: true })
    expect(aparecio).toHaveTextContent(/^Siete$/)
    expect(aparecio.previousElementSibling).toHaveTextContent(/^Seis$/)
    expect(lista.getByRole('option', { name: 'Uno' })).toBeInTheDocument()
    expect(lista.queryByRole('option', { name: /^y \d+ más/ })).toBeNull()
    await userEvent.keyboard('{Enter}')
    expect(m.switchVenue).toHaveBeenCalledWith('siete')
  })

  it('si la primera escondida está cerrada, «y N más» deja marcada la siguiente que sí se abre', async () => {
    montar(ALL, muchas({ status: 'CLOSED' }))
    const lista = await abrir()
    await userEvent.click(lista.getByRole('option', { name: 'y 3 más' }))
    expect(lista.getByRole('option', { selected: true })).toHaveTextContent(/^Tres$/)
    await userEvent.keyboard('{Enter}')
    expect(m.switchVenue).toHaveBeenCalledWith('tres')
  })

  it('si todas las escondidas están cerradas, «y N más» sigue ahí', async () => {
    const cerradas = ['Y', 'Z'].map(n => sucursal(n, 'a', { status: 'CLOSED' }))
    montar(ALL, [CENTRO, ...['A', 'B', 'D', 'E'].map(n => sucursal(n)), ...cerradas, sucursal('Puerto', 'b')])
    const lista = await abrir()
    await userEvent.click(lista.getByRole('option', { name: 'y 2 más' }))
    expect(lista.getByRole('option', { name: /^Z/ })).toHaveTextContent('Cerrada')
  })

  it.each([
    ['sin tocar «y 3 más»', false],
    ['después de tocarlo', true],
  ])('el buscador encuentra la primera escondida (%s)', async (_, tocar) => {
    montar(ALL, muchas())
    const lista = await abrir()
    if (tocar) await userEvent.click(lista.getByRole('option', { name: 'y 3 más' }))
    const antes = renglones(lista)
    const buscador = lista.getByPlaceholderText('Buscar negocio o sucursal…')
    await userEvent.type(buscador, 'siete')
    expect(renglones(lista)).toEqual(['SieteNegocio Norte'])
    await userEvent.clear(buscador)
    expect(renglones(lista)).toEqual(antes)
    // Buscando salen todas: «y N más» no es un resultado.
    await userEvent.type(buscador, 'negocio norte')
    expect(renglones(lista)).toHaveLength(10)
    expect(lista.queryByRole('option', { name: /^y \d+ más/ })).toBeNull()
  })

  it('la suspendida lo dice y la cerrada no se puede abrir (el SERVIDOR no deja entrar)', async () => {
    montar(ALL, [
      CENTRO,
      sucursal('Lago', 'a', { status: 'SUSPENDED' }),
      sucursal('Vieja', 'a', { status: 'CLOSED' }),
      sucursal('Puerto', 'b'),
    ])
    const lista = await abrir()
    expect(lista.getByRole('option', { name: /Lago/ })).toHaveTextContent('Suspendida')
    const vieja = lista.getByRole('option', { name: /Vieja/ })
    expect(vieja).toHaveTextContent('Cerrada')
    expect(vieja).toHaveAttribute('aria-disabled', 'true')
  })

  it('con un solo negocio no se repite su renglón: «Todas mis sucursales» y sus sucursales', async () => {
    montar(SOLO_A, TODAS.slice(0, 3))
    expect(renglones(await abrir())).toEqual(['Todas mis sucursales3 sucursales', 'Almacén', 'Centro', 'Jardín'])
  })

  // Aquel renglón contaba las sucursales de los dos y abría sólo el que ya vende.
  it('con otro negocio que todavía no vende no sale «Todas mis sucursales»: un renglón por negocio, y cada uno abre el suyo', async () => {
    montar(SOLO_A, TODAS.slice(0, 4))
    const lista = await abrir()
    expect(lista.queryByText(/^Tod[oa]s mis/)).toBeNull()
    expect(lista.getByRole('option', { name: /Negocio Norte/ })).toHaveTextContent('3 sucursales')
    await userEvent.click(lista.getByRole('option', { name: /Negocio Sur/ }))
    expect(ruta()).toBe('/organizations/b')
  })
})

it('en inglés dice «locations», como el panel', async () => {
  await i18n.changeLanguage('en')
  try {
    montar(ALL)
    const texto = (await screen.findByRole('button', { name: /Centro/ }), await abrir()).getByRole('listbox').textContent
    expect(texto).toMatch(/4 locations.*Other locations/)
    expect(texto).not.toMatch(/venue/i)
  } finally {
    await i18n.changeLanguage('es')
  }
})

describe('para los demás no cambia nada', () => {
  it.each([
    ['una sola sucursal', [CENTRO], 'WAITER', undefined],
    ['SERVIDOR anterior, dueña de varias', TODAS, 'OWNER', undefined],
    ['no se pudo leer el panel', TODAS, 'OWNER', null],
  ] as const)('%s: el selector de siempre', async (_, venues, role, campo) => {
    montar(campo, venues as never, role)
    const lista = await abrir()
    expect(lista.getByPlaceholderText('Buscar sucursales...')).toBeInTheDocument()
    expect(renglones(lista)).toHaveLength(venues.length)
    // «Ir a org», sólo en el negocio del que es dueña.
    expect(lista.queryAllByText('Ir a org')).toHaveLength(venues.length > 1 ? 1 : 0)
    // Tocar la de ahora sólo cierra.
    await userEvent.click(lista.getByRole('option', { name: /Centro/ }))
    expect(ruta()).toBe('/venues/centro/orders')
    expect(m.switchVenue).not.toHaveBeenCalled()
  })
})

// Hoy, 2 de las 5: `zonePanel` lo manda el SERVIDOR a quien ve varias sin ser su dueño, y dice cuántas enseña la pantalla.
describe('quien lleva varias sucursales sin ser su dueño', () => {
  const SUYAS = ['Centro', 'Jardín'].map(n => sucursal(n, 'a', { role: 'MANAGER' }))
  const zonePanel = { venues: 2 }

  it('el selector de siempre gana arriba «Todas mis sucursales», con cuántas, y no ofrece la organización', async () => {
    montar(undefined, SUYAS, 'MANAGER', { zonePanel })
    const lista = await abrir()
    expect(lista.getByPlaceholderText('Buscar sucursales...')).toBeInTheDocument()
    expect(renglones(lista)[0]).toBe('Todas mis sucursales2 sucursales')
    expect(renglones(lista)).toHaveLength(3)
    expect(lista.queryByText('Ir a org')).toBeNull()
    await userEvent.click(lista.getByRole('option', { name: /Todas mis sucursales/ }))
    expect(ruta()).toBe('/my-businesses')
  })

  it.each([
    ['sin el campo (con una, o con el SERVIDOR anterior) no hay renglón', {}],
    ['si no se pudo leer no hay renglón', { zonePanel: null }],
  ])('%s', async (_, campo) => {
    montar(undefined, SUYAS, 'MANAGER', campo)
    const lista = await abrir()
    expect(renglones(lista)).toHaveLength(2)
    expect(lista.queryByText('Ir a org')).toBeNull()
  })

  it('dueña de una sucursal y mesera en otra del mismo negocio: sus dos sucursales, sin «Ir a org»', async () => {
    montar(undefined, [CENTRO, sucursal('Jardín', 'a', { role: 'WAITER' })], 'OWNER', {
      organizationMemberships: [{ organizationId: 'a', role: 'MEMBER' }],
    })
    const lista = await abrir()
    expect(renglones(lista)).toHaveLength(2)
    expect(lista.queryByText('Ir a org')).toBeNull()
  })

  it('dueño de un negocio y gerente en otro: «Ir a org» sólo en el suyo', async () => {
    const venues = [CENTRO, sucursal('Jardín'), ...['Muelle', 'Puerto'].map(n => sucursal(n, 'b', { role: 'MANAGER' }))]
    montar(null, venues, 'OWNER', { zonePanel: { venues: 4 }, organizationMemberships: DUENA.slice(0, 1) })
    const lista = await abrir()
    expect(renglones(lista)[0]).toBe('Todas mis sucursales4 sucursales')
    expect(lista.getByText('Negocio Sur')).toBeInTheDocument()
    expect(lista.getByText('Ir a org').closest('button')).toHaveTextContent('Negocio Norte')
  })

  const SUYAS_Y_AJENA = [...TODAS.slice(0, 3), sucursal('Esquina', 'c', { role: 'MANAGER' })]

  it('con el selector del dueño, un renglón más: «Todas donde trabajo»; el de su negocio sigue igual', async () => {
    montar(SOLO_A, SUYAS_Y_AJENA, 'OWNER', { zonePanel: { venues: 4 } })
    const lista = await abrir()
    expect(renglones(lista).slice(0, 2)).toEqual(['Todas mis sucursales3 sucursales', 'Todas donde trabajo4 sucursales'])
    await userEvent.click(lista.getByRole('option', { name: /Todas donde trabajo/ }))
    expect(ruta()).toBe('/my-businesses')
  })

  it('si ya tiene «Todos mis negocios» no hay otro renglón: abre lo mismo, y cuenta las que enseña', async () => {
    montar(ALL, TODAS, 'OWNER', { zonePanel: { venues: 5 } })
    const lista = await abrir()
    expect(renglones(lista)[0]).toBe('Todos mis negocios5 sucursales')
    expect(lista.queryByText(/^Todas/)).toBeNull()
  })

  it('en inglés', async () => {
    await i18n.changeLanguage('en')
    try {
      montar(undefined, SUYAS, 'MANAGER', { zonePanel })
      expect(renglones(await abrir())[0]).toBe('All my locations2 locations')
    } finally {
      await i18n.changeLanguage('es')
    }
  })
})
