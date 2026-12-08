import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ReactElement } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import commonEn from '@/locales/en/common.json'
import loyaltyEn from '@/locales/en/loyalty.json'
import commonEs from '@/locales/es/common.json'
import loyaltyEs from '@/locales/es/loyalty.json'
import WalletCardDesigner from '../WalletCardDesigner'

// hz:ca384958:D3 · premio combo en «¿Qué se regala?». Se mockea `@/api` (la capa de red), no los servicios:
// así se ve la URL real que pide la pantalla (búsqueda en el SERVIDOR, de 50 en 50) y el cuerpo real que manda al guardar.
const m = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  // `archived`: ya no se vende (el SERVIDOR no lo devuelve en la búsqueda); `porPeso`: se vende por peso.
  productos: [] as { id: string; name: string; archived?: boolean; porPeso?: boolean }[],
  categorias: [] as { id: string; name: string; archived?: boolean }[],
  hayMas: false,
  buscadorCaido: false,
  /** Un SERVIDOR anterior: la configuración sólo trae ids, sin los nombres. */
  servidorViejo: false,
  /** Cuántas lecturas de categorías fallan antes de contestar bien. */
  categoriasFallan: 0,
  /** Permisos que el usuario NO tiene: el `PermissionGate` de la prueba esconde lo que los pide. */
  sinPermisos: [] as string[],
  venue: {
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    fullBasePath: '/venues/mi-negocio',
    venue: { id: 'v1', name: 'Mi negocio', timezone: 'America/Mexico_City' },
  },
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/components/PermissionGate', () => ({
  PermissionGate: ({ permission, children }: { permission?: string; children: ReactElement }) =>
    permission && m.sinPermisos.includes(permission) ? null : children,
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('../components/CounterPosterCard', () => ({ default: () => null }))
vi.mock('../components/WalletCardPreview', () => ({ WalletCardPreview: () => null }))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
// El menú de Radix no abre en jsdom (captura de puntero): cada `<Select name="x">` pasa a ser un `<select aria-label="x">` nativo.
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

const CAFE = { id: 'p-cafe', name: 'Café' }
const PAN = { id: 'p-pan', name: 'Pan dulce' }
const CATEGORIAS = [
  { id: 'cat-bebidas', name: 'Bebidas' },
  { id: 'cat-postres', name: 'Postres' },
]

const configBase = {
  active: true,
  stampsEnabled: true,
  stampsRequired: 7,
  stampRewardType: 'FREE_PRODUCT',
  stampRewardValue: null,
  stampRewardLabel: '',
  maxStampsPerDay: 1,
  stampRewardProductId: null,
  stampRewardCategoryId: null,
  stampEarnProductIds: [] as string[],
  stampEarnCategoryIds: [] as string[],
  // Foto interna del servidor: el panel ni la muestra ni la manda.
  stampEarnCategoryProductIds: ['interno-1'],
  // D1b: un SERVIDOR nuevo con todas las cajas al día (sin aviso de cajas viejas).
  stampRulesOutdatedDevices: [] as unknown[],
}

const ok = (data: unknown) => Promise.resolve({ data })

type Ficha = { id: string; name: string; archived: boolean }
/** Lo que hace el SERVIDOR nuevo: los nombres de lo elegido en la MISMA respuesta. Un id que no existe sale «Ya no existe». */
function fichaDe(lista: { id: string; name: string; archived?: boolean }[], id: string): Ficha {
  const x = lista.find(i => i.id === id)
  return x ? { id, name: x.name, archived: !!x.archived } : { id, name: 'Ya no existe', archived: true }
}
function conNombres(config: Record<string, unknown>) {
  if (m.servidorViejo) return config
  const ids = (k: string) => (config[k] as string[] | undefined) ?? []
  const uno = (k: string) => config[k] as string | null | undefined
  return {
    ...config,
    stampEarnProducts: ids('stampEarnProductIds').map(id => fichaDe(m.productos, id)),
    stampEarnCategories: ids('stampEarnCategoryIds').map(id => fichaDe(m.categorias, id)),
    stampRewardProduct: uno('stampRewardProductId') ? fichaDe(m.productos, uno('stampRewardProductId')!) : null,
    stampRewardCategory: uno('stampRewardCategoryId') ? fichaDe(m.categorias, uno('stampRewardCategoryId')!) : null,
  }
}

function responder(config: Record<string, unknown>) {
  m.get.mockReset()
  m.put.mockReset()
  m.get.mockImplementation((url: string) => {
    const u = new URL(url, 'http://servidor')
    if (/loyalty\/config/.test(u.pathname)) return ok(conNombres(config))
    if (/menucategories/.test(u.pathname)) {
      if (m.categoriasFallan > 0) {
        m.categoriasFallan--
        return Promise.reject(new Error('sin servicio'))
      }
      return ok(m.categorias.filter(c => !c.archived))
    }
    if (/modifier-linkable-products/.test(u.pathname)) {
      if (m.buscadorCaido) return Promise.reject(new Error('sin servicio'))
      const q = (u.searchParams.get('search') ?? '').toLowerCase()
      // Como el SERVIDOR: lo borrado no sale, y lo que se vende por peso sale con su motivo.
      const data = m.productos
        .filter(p => !p.archived && p.name.toLowerCase().includes(q))
        .map(p => ({
          id: p.id,
          name: p.name,
          active: true,
          categoryName: null,
          inventoryMethod: null,
          linkable: !p.porPeso,
          blockedReason: p.porPeso ? 'SOLD_BY_WEIGHT' : null,
        }))
      return ok({ data, total: m.hayMas ? 120 : data.length, hasMore: m.hayMas, nextCursor: m.hayMas ? 'x' : null })
    }
    return ok({ backgroundColor: '#112233', foregroundColor: '#ffffff', labelColor: '#ffffff', stampShape: 'CIRCLE' })
  })
  m.put.mockImplementation((_url: string, body: Record<string, unknown>) => ok({ ...config, ...body }))
}

async function pintar(
  config: Record<string, unknown>,
  opciones: {
    productos?: typeof m.productos
    categorias?: typeof m.categorias
    hayMas?: boolean
    buscadorCaido?: boolean
    servidorViejo?: boolean
    categoriasFallan?: number
    sinPermisos?: string[]
    idioma?: 'es' | 'en'
  } = {},
) {
  m.productos = opciones.productos ?? [CAFE, PAN]
  m.categorias = opciones.categorias ?? CATEGORIAS
  m.servidorViejo = opciones.servidorViejo ?? false
  m.categoriasFallan = opciones.categoriasFallan ?? 0
  m.sinPermisos = opciones.sinPermisos ?? []
  m.hayMas = opciones.hayMas ?? false
  m.buscadorCaido = opciones.buscadorCaido ?? false
  responder(config)
  const idioma = opciones.idioma ?? 'es'
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({
    lng: idioma,
    ns: ['loyalty', 'common'],
    defaultNS: 'loyalty',
    resources: { es: { loyalty: loyaltyEs, common: commonEs }, en: { loyalty: loyaltyEn, common: commonEn } },
    interpolation: { escapeValue: false },
  })
  const user = userEvent.setup()
  const { unmount } = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WalletCardDesigner />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  // Sin `loyalty:update` el botón no está: se espera a que cargue la sección (el interruptor sale con la configuración).
  if (m.sinPermisos.length > 0) await screen.findByRole('switch', { name: 'Tarjeta de sellos activa' })
  else await screen.findByRole('button', { name: idioma === 'en' ? 'Save program' : 'Guardar programa' })
  return { user, unmount }
}

/** Teclea en «Productos, servicios o clases» y elige uno: espera a que llegue la respuesta del SERVIDOR a lo tecleado, no a la lista inicial. */
async function elegirProducto(user: ReturnType<typeof userEvent.setup>, texto: string, nombre: string) {
  await user.type(screen.getByPlaceholderText('Busca por nombre…'), texto)
  await waitFor(() => expect(m.get.mock.calls.some(c => String(c[0]).includes(`search=${texto}`))).toBe(true))
  await waitFor(() => expect(screen.queryByText(PAN.name, { selector: '[cmdk-item]' })).not.toBeInTheDocument())
  await user.click(await screen.findByText(nombre, { selector: '[cmdk-item]' }))
}

/** ¿Se pidió algún producto por su id (`GET /products/:id`)? Es el fan-out que se quitó: ya no debe pasar nunca. */

const guardar = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Guardar programa' }))
const cuerpoGuardado = async () => {
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  return m.put.mock.calls[0][1] as Record<string, unknown>
}
const COMBO_GUARDADO = [
  { tipo: 'PRODUCTO', productId: CAFE.id, nombre: CAFE.name, archived: false },
  { tipo: 'CATEGORIA', categoryId: 'cat-postres', nombre: 'Postres', archived: false },
]
const rechazo = (code: string, message: string, details?: unknown) =>
  Promise.reject({ response: { status: 400, data: { code, message, details } } })

/** Teclea en el buscador de la parte `n` (de 0) y elige el producto: espera a que el SERVIDOR conteste a lo tecleado. */
async function elegirProductoDeParte(user: ReturnType<typeof userEvent.setup>, n: number, texto: string, nombre: string) {
  await user.type(screen.getAllByPlaceholderText('Busca el producto que se regala')[n], texto)
  await waitFor(() => expect(m.get.mock.calls.some(c => String(c[0]).includes(`search=${texto}`))).toBe(true))
  await user.click(await screen.findByText(nombre, { selector: '[cmdk-item]' }))
}

describe('Programa de sellos · premio combo', () => {
  it('el combo guarda stampRewardParts y limpia producto y categoría', async () => {
    const { user } = await pintar({ ...configBase, stampRewardProductId: PAN.id })
    await user.click(screen.getByRole('button', { name: 'Combo (varias partes)' }))
    await elegirProductoDeParte(user, 0, 'Caf', CAFE.name)
    await user.selectOptions(screen.getByRole('combobox', { name: 'parteTipo-1' }), 'CATEGORIA')
    await user.selectOptions(screen.getByRole('combobox', { name: 'parteCategoria-1' }), 'cat-postres')

    await guardar(user)
    expect(await cuerpoGuardado()).toMatchObject({
      stampRewardType: 'FREE_PRODUCT',
      stampRewardProductId: null,
      stampRewardCategoryId: null,
      stampRewardParts: [
        { tipo: 'PRODUCTO', productId: CAFE.id },
        { tipo: 'CATEGORIA', categoryId: 'cat-postres' },
      ],
    })
  })

  it('no deja guardar un combo de una parte ni agregar una sexta', async () => {
    const { user } = await pintar(configBase)
    await user.click(screen.getByRole('button', { name: 'Combo (varias partes)' }))
    await elegirProductoDeParte(user, 0, 'Caf', CAFE.name)
    await guardar(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Un combo lleva de 2 a 5 partes')
    expect(m.put).not.toHaveBeenCalled()

    const agregar = screen.getByRole('button', { name: '+ Agregar parte' })
    await user.click(agregar)
    await user.click(agregar)
    await user.click(agregar)
    expect(screen.getAllByRole('combobox', { name: /^parteTipo-/ })).toHaveLength(5)
    expect(agregar).toBeDisabled()
  })

  it('se quita una parte con su botón, pero nunca se baja de 2 renglones', async () => {
    const { user } = await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    await user.click(screen.getByRole('button', { name: '+ Agregar parte' }))
    expect(screen.getAllByRole('combobox', { name: /^parteTipo-/ })).toHaveLength(3)
    await user.click(screen.getAllByRole('button', { name: 'Quitar parte' })[2])
    expect(screen.getAllByRole('combobox', { name: /^parteTipo-/ })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Quitar parte' })).not.toBeInTheDocument()
  })

  it('un combo guardado se vuelve a leer con sus nombres', async () => {
    await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    expect(await screen.findByText(CAFE.name)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'parteCategoria-1' })).toHaveValue('cat-postres')
  })

  it('volver a «Un producto» manda stampRewardParts: null', async () => {
    const { user } = await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    await user.click(screen.getByRole('button', { name: 'Un producto' }))
    await user.type(screen.getByPlaceholderText('Busca el producto que se regala'), 'Pan')
    await waitFor(() => expect(m.get.mock.calls.some(c => String(c[0]).includes('search=Pan'))).toBe(true))
    await user.click(await screen.findByText(PAN.name, { selector: '[cmdk-item]' }))

    await guardar(user)
    expect(await cuerpoGuardado()).toMatchObject({ stampRewardProductId: PAN.id, stampRewardCategoryId: null, stampRewardParts: null })
  })

  it('el rechazo por cajas viejas enseña cuáles actualizar y con qué versión; el texto «Actualizar» usa la mínima del SERVIDOR', async () => {
    const { user } = await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    m.put.mockImplementation(() =>
      rechazo('STAMP_COMBO_OUTDATED_TERMINALS', 'Actualiza estas cajas antes de guardar un combo: Caja uno', {
        cajas: [{ name: 'Caja uno', platform: 'POS_ANDROID', appVersion: '2.25.60' }],
        minVersion: '2.26.9',
        total: 1,
      }),
    )
    await guardar(user)
    expect(await screen.findByText('Caja uno')).toBeInTheDocument()
    expect(screen.getByText('Actualiza las de Android y Windows a la 2.26.9 o más nueva.')).toBeInTheDocument()
    expect(screen.queryByText(/2\.25\.70/)).not.toBeInTheDocument()
  })

  it('el rechazo «los combos todavía no están disponibles» se ve en la pantalla', async () => {
    const { user } = await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    m.put.mockImplementation(() => rechazo('STAMP_COMBO_NOT_AVAILABLE', 'texto del servidor'))
    await guardar(user)
    expect(await screen.findByText('Los combos todavía no están disponibles')).toBeInTheDocument()
  })
})
