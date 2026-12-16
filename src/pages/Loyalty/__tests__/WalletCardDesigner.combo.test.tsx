import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ReactElement } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import commonEs from '@/locales/es/common.json'
import loyaltyEs from '@/locales/es/loyalty.json'
import WalletCardDesigner from '../WalletCardDesigner'

// hz:ca384958:D3 · premio combo en «¿Qué se regala?». Se mockea `@/api` (la capa de red): se ve el cuerpo real que manda al guardar.
const m = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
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
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('../components/CounterPosterCard', () => ({ default: () => null }))
vi.mock('../components/WalletCardPreview', () => ({ WalletCardPreview: () => null }))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))
// El menú de Radix no abre en jsdom: cada `<Select name="x">` pasa a ser un `<select aria-label="x">` nativo.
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
  stampRulesOutdatedDevices: [] as unknown[],
}

const ok = (data: unknown) => Promise.resolve({ data })

function responder(config: Record<string, unknown>) {
  m.get.mockReset()
  m.put.mockReset()
  m.get.mockImplementation((url: string) => {
    const u = new URL(url, 'http://servidor')
    if (/loyalty\/config/.test(u.pathname)) return ok(config)
    if (/menucategories/.test(u.pathname)) return ok(CATEGORIAS)
    if (/modifier-linkable-products/.test(u.pathname)) {
      const q = (u.searchParams.get('search') ?? '').toLowerCase()
      const data = [CAFE, PAN]
        .filter(p => p.name.toLowerCase().includes(q))
        .map(p => ({
          id: p.id,
          name: p.name,
          active: true,
          categoryName: null,
          inventoryMethod: null,
          linkable: true,
          blockedReason: null,
        }))
      return ok({ data, total: data.length, hasMore: false, nextCursor: null })
    }
    return ok({ backgroundColor: '#112233', foregroundColor: '#ffffff', labelColor: '#ffffff', stampShape: 'CIRCLE' })
  })
  m.put.mockImplementation((_url: string, body: Record<string, unknown>) => ok({ ...config, ...body }))
}

async function pintar(config: Record<string, unknown>) {
  responder(config)
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({
    lng: 'es',
    ns: ['loyalty', 'common'],
    defaultNS: 'loyalty',
    resources: { es: { loyalty: loyaltyEs, common: commonEs } },
    interpolation: { escapeValue: false },
  })
  const user = userEvent.setup()
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WalletCardDesigner />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  await screen.findByRole('button', { name: 'Guardar programa' })
  return { user }
}

const guardar = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Guardar programa' }))
const cuerpoGuardado = async () => {
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  return m.put.mock.calls[0][1] as Record<string, unknown>
}
const COMBO_GUARDADO = [
  { tipo: 'PRODUCTO', productId: CAFE.id, name: CAFE.name, archived: false },
  { tipo: 'CATEGORIA', categoryId: 'cat-postres', name: 'Postres', archived: false },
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

  it('un combo guardado se vuelve a leer con el nombre que trae la propia parte (no está en el catálogo buscado)', async () => {
    await pintar({
      ...configBase,
      stampRewardParts: [
        { tipo: 'PRODUCTO', productId: 'p-raro', name: 'Croissant de la casa', archived: false },
        { tipo: 'CATEGORIA', categoryId: 'cat-postres', name: 'Postres', archived: false },
      ],
    })
    expect(await screen.findByText('Croissant de la casa')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'parteCategoria-1' })).toHaveValue('cat-postres')
    expect(screen.queryByText(/Producto elegido/)).not.toBeInTheDocument()
    expect(screen.queryByText(/ya no se vende|ya no existe|Ya no existe/)).not.toBeInTheDocument()
  })

  it('una parte archivada o «Ya no existe» avisa que hay que cambiarla; no bloquea guardar', async () => {
    const { user } = await pintar({
      ...configBase,
      stampRewardParts: [
        { tipo: 'PRODUCTO', productId: 'p-viejo', name: 'Ya no existe', archived: true },
        { tipo: 'CATEGORIA', categoryId: 'cat-postres', name: 'Postres', archived: false },
      ],
    })
    expect(await screen.findByText('Producto que ya no existe')).toBeInTheDocument()
    expect(
      screen.getByText('Una parte del combo ya no existe o ya no se vende: cámbiala para que el premio se pueda canjear.'),
    ).toBeInTheDocument()
    await guardar(user)
    await waitFor(() => expect(m.put).toHaveBeenCalled())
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
    // El aviso general de la fase 1 trae la misma caja: con el rechazo del combo a la vista no se repite.
    const { user } = await pintar({
      ...configBase,
      stampRewardParts: COMBO_GUARDADO,
      stampRulesOutdatedDevices: [{ name: 'Caja uno', platform: 'POS_ANDROID', appVersion: '2.25.60' }],
    })
    expect(screen.getByText('1 caja todavía no aplica esta regla')).toBeInTheDocument()
    m.put.mockImplementation(() =>
      rechazo('STAMP_COMBO_OUTDATED_TERMINALS', 'Actualiza estas cajas antes de guardar un combo: Caja uno', {
        cajas: [{ name: 'Caja uno', platform: 'POS_ANDROID', appVersion: '2.25.60' }],
        minVersion: '2.26.9',
        total: 1,
      }),
    )
    await guardar(user)
    expect(await screen.findByText('1 caja todavía no puede canjear un combo')).toBeInTheDocument()
    expect(screen.getAllByText('Caja uno')).toHaveLength(1)
    expect(screen.getByText('Actualiza las de Android y Windows a la 2.26.9 o más nueva.')).toBeInTheDocument()
    expect(screen.queryByText(/2\.25\.70/)).not.toBeInTheDocument()
    // El recuadro habla del combo, no de la regla de la fase 1 (una caja vieja no enseña el combo; no «regala lo más caro»).
    expect(screen.getByText('1 caja todavía no puede canjear un combo')).toBeInTheDocument()
    expect(screen.queryByText(/artículo más caro/)).not.toBeInTheDocument()
  })

  it('el rechazo «los combos todavía no están disponibles» se ve en la pantalla', async () => {
    const { user } = await pintar({ ...configBase, stampRewardParts: COMBO_GUARDADO })
    m.put.mockImplementation(() => rechazo('STAMP_COMBO_NOT_AVAILABLE', 'texto del servidor'))
    await guardar(user)
    expect(await screen.findByText('Los combos todavía no están disponibles')).toBeInTheDocument()
  })
})
