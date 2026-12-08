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

// hz:ca384958:D2 · «¿Qué da sello?» y «¿Qué se regala?» del programa de sellos. Se mockea `@/api` (la capa de red), no los servicios:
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
const pidioProductoPorId = () => m.get.mock.calls.some(c => /\/products\/[^/?]+/.test(c[0] as string))

const guardar = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Guardar programa' }))
const cuerpoGuardado = async () => {
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  return m.put.mock.calls[0][1] as Record<string, unknown>
}

describe('Programa de sellos · qué da sello y qué se regala', () => {
  it('guarda qué da sello vacío como todas las compras', async () => {
    const { user } = await pintar({ ...configBase, stampEarnProductIds: [PAN.id], stampRewardProductId: CAFE.id })
    const ficha = (await screen.findByText(PAN.name)).closest('div') as HTMLElement
    expect(screen.queryByText('Todas las compras dan sello')).not.toBeInTheDocument()

    await user.click(within(ficha).getByRole('button'))
    expect(screen.getByText('Todas las compras dan sello')).toBeInTheDocument()

    await guardar(user)
    const cuerpo = await cuerpoGuardado()
    expect(cuerpo).toMatchObject({ stampEarnProductIds: [], stampEarnCategoryIds: [] })
    // La foto interna de las categorías la arma el servidor: el panel nunca la manda.
    expect(cuerpo).not.toHaveProperty('stampEarnCategoryProductIds')
  })

  it('un doble clic en «Guardar programa» manda UNA sola petición, y el siguiente clic, ya terminada, sí guarda otra vez', async () => {
    const { user } = await pintar({ ...configBase, stampRewardProductId: CAFE.id })
    let terminar: () => void = () => undefined
    m.put.mockImplementation(
      () =>
        new Promise(resolver => {
          terminar = () => resolver({ data: {} })
        }),
    )
    const boton = screen.getByRole('button', { name: 'Guardar programa' })

    // Dos clics en el MISMO act: `isPending` de TanStack Query llega con un setTimeout y el botón sigue vivo hasta el redibujo.
    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
    terminar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar programa' })).toBeEnabled())
    expect(m.put).toHaveBeenCalledTimes(1)

    await guardar(user)
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
    terminar()
  })

  it('un usuario sin loyalty:update no ve «Guardar programa» (la sección sí se ve)', async () => {
    await pintar(configBase, { sinPermisos: ['loyalty:update'] })
    expect(screen.getByText('Tu programa de sellos')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar programa' })).not.toBeInTheDocument()
  })

  it('con loyalty:update sí ve «Guardar programa»; quitarle otro permiso no lo esconde (pide exactamente loyalty:update)', async () => {
    const { unmount } = await pintar(configBase)
    expect(screen.getByRole('button', { name: 'Guardar programa' })).toBeEnabled()
    unmount()

    await pintar(configBase, { sinPermisos: ['loyalty:delete'] })
    expect(screen.getByRole('button', { name: 'Guardar programa' })).toBeEnabled()
  })

  it('los buscadores de «¿Qué da sello?» y «¿Qué se regala?» tienen nombre accesible que dice a qué sirven', async () => {
    await pintar(configBase)
    expect(screen.getByRole('combobox', { name: 'Buscar productos, servicios o clases que dan sello' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Buscar categorías que dan sello' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Buscar qué se regala' })).toBeInTheDocument()
  })

  it('guarda una categoría como premio', async () => {
    const { user } = await pintar(configBase)
    await user.click(screen.getByRole('button', { name: '1 de una categoría' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'stampRewardCategory' }), 'cat-postres')

    await guardar(user)
    expect(await cuerpoGuardado()).toMatchObject({
      stampRewardType: 'FREE_PRODUCT',
      stampRewardCategoryId: 'cat-postres',
      // El producto se manda en null a propósito: el servidor no acepta los dos a la vez.
      stampRewardProductId: null,
    })
  })

  it('no deja guardar producto gratis sin elegir qué se regala', async () => {
    const { user } = await pintar(configBase)
    await guardar(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige qué se regala')
    expect(m.put).not.toHaveBeenCalled()
  })

  it('con el programa apagado deja guardar sin elegir qué se regala: apagar nunca se bloquea', async () => {
    const { user } = await pintar({ ...configBase, stampsEnabled: false })
    await guardar(user)
    expect(await cuerpoGuardado()).toMatchObject({ stampsEnabled: false, stampRewardProductId: null, stampRewardCategoryId: null })
  })

  it('muestra el aviso a un negocio sin producto elegido', async () => {
    await pintar(configBase)
    expect(screen.getByText('Elige qué se regala: hoy se descuenta el artículo más caro de la cuenta')).toBeInTheDocument()
  })

  it('el aviso se va cuando ya hay qué regalar', async () => {
    await pintar({ ...configBase, stampRewardProductId: CAFE.id })
    expect(await screen.findByText(CAFE.name)).toBeInTheDocument()
    expect(screen.queryByText(/hoy se descuenta el artículo más caro/)).not.toBeInTheDocument()
    expect(screen.getByText(/Se regala exactamente lo que elijas/)).toBeInTheDocument()
  })

  it('sugiere el texto del premio', async () => {
    const { user } = await pintar({ ...configBase, stampRewardProductId: CAFE.id, stampRewardLabel: '' })
    await user.click(await screen.findByRole('button', { name: 'Usar «Café gratis»' }))
    expect(screen.getByPlaceholderText('Un café gratis')).toHaveValue('Café gratis')
    expect(screen.queryByRole('button', { name: /^Usar «/ })).not.toBeInTheDocument()
  })

  it('no sugiere nada si el texto del premio ya está escrito', async () => {
    await pintar({ ...configBase, stampRewardProductId: CAFE.id, stampRewardLabel: 'Tu café va por la casa' })
    await screen.findByText(CAFE.name)
    expect(screen.queryByRole('button', { name: /^Usar «/ })).not.toBeInTheDocument()
  })

  it('busca los productos en el servidor, de 50 en 50, y guarda lo que se elige', async () => {
    const { user } = await pintar({ ...configBase, stampRewardProductId: PAN.id })
    await elegirProducto(user, 'caf', CAFE.name)

    const busquedas = m.get.mock.calls
      .map(c => c[0] as string)
      .filter(u => /modifier-linkable-products/.test(u))
      .map(u => new URL(u, 'http://servidor').searchParams)
    expect(busquedas.some(q => q.get('search') === 'caf')).toBe(true)
    // Todas, hasta la que se hace al enfocar el campo, piden página de 50: nunca el menú entero.
    expect(busquedas.every(q => q.get('limit') === '50')).toBe(true)
    // Nunca el menú entero: la lista completa de productos no se pide.
    expect(m.get.mock.calls.some(c => /\/products(\?|$)/.test(c[0] as string))).toBe(false)

    await guardar(user)
    expect(await cuerpoGuardado()).toMatchObject({ stampEarnProductIds: [CAFE.id] })
  })

  it('si hay más resultados que los 50, lo dice', async () => {
    const { user } = await pintar(configBase, { hayMas: true })
    await user.type(screen.getByPlaceholderText('Busca por nombre…'), 'a')
    expect(await screen.findByText(/Mostrando los primeros 50 de 120/)).toBeInTheDocument()
  })

  it('sin coincidencias lo dice, y un fallo del servidor se dice distinto y no deja el campo cargando', async () => {
    const { user } = await pintar(configBase)
    await user.type(screen.getByPlaceholderText('Busca por nombre…'), 'zzz')
    expect(await screen.findByText('Ningún producto se llama así.')).toBeInTheDocument()
    expect(screen.queryByText(/No pudimos buscar/)).not.toBeInTheDocument()
  })

  it('si el servidor no contesta la búsqueda, avisa que no pudo buscar (no «ningún producto»)', async () => {
    const { user } = await pintar(configBase, { buscadorCaido: true })
    await user.type(screen.getByPlaceholderText('Busca por nombre…'), 'caf')
    expect(await screen.findByText('No pudimos buscar. Intenta de nuevo.')).toBeInTheDocument()
    expect(screen.queryByText('Ningún producto se llama así.')).not.toBeInTheDocument()
    expect(screen.queryByText('Buscando…')).not.toBeInTheDocument()
  })

  it('guarda, vuelve a abrir y los nombres siguen ahí, sin pedir producto por producto', async () => {
    const primera = await pintar({ ...configBase, stampRewardProductId: PAN.id })
    await elegirProducto(primera.user, 'caf', CAFE.name)
    await primera.user.click(screen.getByRole('combobox', { name: 'Buscar categorías que dan sello' }))
    await primera.user.click(await screen.findByText('Bebidas', { selector: '[cmdk-item]' }))
    await guardar(primera.user)
    const guardado = await cuerpoGuardado()
    expect(guardado).toMatchObject({ stampEarnProductIds: [CAFE.id], stampEarnCategoryIds: ['cat-bebidas'], stampRewardProductId: PAN.id })
    primera.unmount()

    // Otra visita a la pantalla: el SERVIDOR trae los nombres en la misma respuesta de la configuración.
    await pintar({ ...configBase, ...guardado })
    expect(await screen.findByText(CAFE.name)).toBeInTheDocument()
    expect(screen.getByText('Bebidas')).toBeInTheDocument()
    expect(screen.getByText(PAN.name)).toBeInTheDocument()
    expect(pidioProductoPorId()).toBe(false)
    expect(m.get.mock.calls.some(c => /\/products(\?|$)/.test(c[0] as string))).toBe(false)
  })

  // ── Ronda 1 · arreglos de la revisión ────────────────────────────────────────────────────────────────────────────────────────
  describe('los nombres vienen en la configuración (H11)', () => {
    it('pinta lo elegido con los nombres que trae el SERVIDOR y no pide ningún producto por su id', async () => {
      const muchos = Array.from({ length: 30 }, (_, i) => ({ id: `p-${i}`, name: `Producto ${i}` }))
      await pintar(
        { ...configBase, stampEarnProductIds: muchos.map(p => p.id), stampRewardProductId: CAFE.id },
        { productos: [...muchos, CAFE] },
      )
      expect(await screen.findByText('Producto 29')).toBeInTheDocument()
      expect(screen.getByText('Producto 0')).toBeInTheDocument()
      expect(screen.getByText(CAFE.name)).toBeInTheDocument()
      // Antes eran hasta 201 lecturas al abrir la pantalla.
      expect(pidioProductoPorId()).toBe(false)
    })

    it('con un SERVIDOR anterior (sin nombres) muestra un texto neutro con el id y tampoco pide uno por uno', async () => {
      await pintar(
        { ...configBase, stampEarnProductIds: ['cproducto000000000000abc12'], stampRewardProductId: 'cproducto000000000000xyz98' },
        { servidorViejo: true },
      )
      expect(await screen.findByText('Producto elegido (…abc12)')).toBeInTheDocument()
      expect(screen.getByText('Producto elegido (…xyz98)')).toBeInTheDocument()
      expect(pidioProductoPorId()).toBe(false)
    })

    it('un producto que ya no existe se ve así, no como un id', async () => {
      await pintar({ ...configBase, stampEarnProductIds: ['p-fantasma'], stampRewardProductId: CAFE.id })
      expect(await screen.findByText('Producto que ya no existe')).toBeInTheDocument()
    })

    it('lo archivado que ya está elegido se ve con su nombre y «(archivado)», en lo que da sello también', async () => {
      const viejo = { id: 'p-viejo', name: 'Pastel de temporada', archived: true }
      await pintar({ ...configBase, stampEarnProductIds: [viejo.id], stampRewardProductId: CAFE.id }, { productos: [CAFE, viejo] })
      expect(await screen.findByText('Pastel de temporada (archivado)')).toBeInTheDocument()
    })
  })

  describe('qué se regala: lo que el SERVIDOR rechazaría no se puede elegir (Minor 4)', () => {
    const queso = { id: 'p-queso', name: 'Queso por kilo', porPeso: true }

    it('un producto por peso sale atenuado y no se puede elegir como premio', async () => {
      const { user } = await pintar(configBase, { productos: [CAFE, queso] })
      await user.type(screen.getByPlaceholderText('Busca el producto que se regala'), 'queso')
      const opcion = await screen.findByText('Queso por kilo · se vende por peso, no se puede regalar', { selector: '[cmdk-item]' })
      expect(opcion).toHaveAttribute('aria-disabled', 'true')

      await user.click(opcion)
      await guardar(user)
      // Sigue sin elegir qué se regala: no se eligió y no sale ningún PUT.
      expect(await screen.findByRole('alert')).toHaveTextContent('Elige qué se regala')
      expect(m.put).not.toHaveBeenCalled()
    })

    it('lo que se vende por peso SÍ puede dar sello: ahí no se atenúa', async () => {
      const { user } = await pintar({ ...configBase, stampRewardProductId: CAFE.id }, { productos: [CAFE, queso] })
      await user.type(screen.getByPlaceholderText('Busca por nombre…'), 'queso')
      const opcion = await screen.findByText('Queso por kilo', { selector: '[cmdk-item]' })
      expect(opcion).not.toHaveAttribute('aria-disabled', 'true')
    })

    // El SERVIDOR no rechaza reenviar sin cambios el premio que se archivó después, y apagar nunca se bloquea: la pantalla avisa, no encierra.
    it('un producto archivado ya elegido como premio se ve con su nombre y «(archivado)», dice qué hacer y SÍ deja guardar', async () => {
      const viejo = { id: 'p-viejo', name: 'Pastel de temporada', archived: true }
      const { user } = await pintar({ ...configBase, stampRewardProductId: viejo.id }, { productos: [CAFE, viejo] })
      expect(await screen.findByText('Pastel de temporada (archivado)')).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent('Ese producto ya no se vende: elige otro para que el premio se pueda canjear.')
      expect(screen.getByRole('button', { name: 'Guardar programa' })).toBeEnabled()
      await guardar(user)
      // Reenvía el mismo premio, sin cambios: es lo que el SERVIDOR deja pasar.
      expect(await cuerpoGuardado()).toMatchObject({ stampRewardProductId: viejo.id })
    })

    it('apagar la tarjeta con el premio archivado sí guarda (manda el PUT)', async () => {
      const viejo = { id: 'p-viejo', name: 'Pastel de temporada', archived: true }
      const { user } = await pintar({ ...configBase, stampRewardProductId: viejo.id }, { productos: [CAFE, viejo] })
      await screen.findByText('Pastel de temporada (archivado)')
      await user.click(screen.getByRole('switch', { name: 'Tarjeta de sellos activa' }))
      await guardar(user)
      expect(await cuerpoGuardado()).toMatchObject({ stampsEnabled: false, stampRewardProductId: viejo.id })
    })

    it('cambiar el producto archivado por otro quita el aviso y guarda el nuevo', async () => {
      const viejo = { id: 'p-viejo', name: 'Pastel de temporada', archived: true }
      const { user } = await pintar({ ...configBase, stampRewardProductId: viejo.id }, { productos: [CAFE, viejo] })
      await screen.findByText('Pastel de temporada (archivado)')
      await user.type(screen.getByPlaceholderText('Busca el producto que se regala'), 'caf')
      await user.click(await screen.findByText(CAFE.name, { selector: '[cmdk-item]' }))
      await waitFor(() => expect(screen.queryByText(/ya no se vende/)).not.toBeInTheDocument())
      await guardar(user)
      expect(await cuerpoGuardado()).toMatchObject({ stampRewardProductId: CAFE.id })
    })
  })

  describe('«1 de una categoría» sin categorías que elegir (Minor 1)', () => {
    it('sin categorías avisa qué hacer en vez de dejar un desplegable vacío', async () => {
      const { user } = await pintar(configBase, { categorias: [] })
      await user.click(screen.getByRole('button', { name: '1 de una categoría' }))
      expect(await screen.findByText(/Aún no tienes categorías: créalas en Creador de menú › Categorías/)).toBeInTheDocument()
      expect(screen.queryByRole('combobox', { name: 'stampRewardCategory' })).not.toBeInTheDocument()
    })

    it('si no cargaron lo dice aparte (no «no tienes») y «Reintentar» las vuelve a pedir', async () => {
      const { user } = await pintar(configBase, { categoriasFallan: 1 })
      await user.click(screen.getByRole('button', { name: '1 de una categoría' }))
      expect(await screen.findByText('No pudimos cargar las categorías.')).toBeInTheDocument()
      expect(screen.queryByText(/Aún no tienes categorías/)).not.toBeInTheDocument()
      expect(screen.queryByRole('combobox', { name: 'stampRewardCategory' })).not.toBeInTheDocument()

      await user.click(screen.getAllByRole('button', { name: 'Reintentar' })[0])
      expect(await screen.findByRole('combobox', { name: 'stampRewardCategory' })).toBeInTheDocument()
      expect(screen.queryByText('No pudimos cargar las categorías.')).not.toBeInTheDocument()
    })

    it('una categoría ya borrada que estaba elegida se ve como «ya no existe», dice qué hacer y SÍ deja guardar otro campo', async () => {
      const borrada = { id: 'cat-vieja', name: 'Temporada pasada', archived: true }
      const { user } = await pintar({ ...configBase, stampRewardCategoryId: borrada.id }, { categorias: [...CATEGORIAS, borrada] })
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Esa categoría ya no existe: elige otra para que el premio se pueda canjear.',
      )
      expect(screen.getByRole('button', { name: 'Guardar programa' })).toBeEnabled()

      // Cambiar otro campo (los sellos que pide la cartilla) guarda y reenvía la categoría sin cambios.
      const sellos = screen.getByDisplayValue('7')
      await user.clear(sellos)
      await user.type(sellos, '9')
      await guardar(user)
      expect(await cuerpoGuardado()).toMatchObject({ stampsRequired: 9, stampRewardCategoryId: borrada.id, stampRewardProductId: null })
    })

    it('cambiar la categoría borrada por otra quita el aviso y guarda la nueva', async () => {
      const borrada = { id: 'cat-vieja', name: 'Temporada pasada', archived: true }
      const { user } = await pintar({ ...configBase, stampRewardCategoryId: borrada.id }, { categorias: [...CATEGORIAS, borrada] })
      await screen.findByRole('status')
      await user.selectOptions(screen.getByRole('combobox', { name: 'stampRewardCategory' }), 'cat-postres')
      await waitFor(() => expect(screen.queryByText(/ya no existe: elige otra/)).not.toBeInTheDocument())
      await guardar(user)
      expect(await cuerpoGuardado()).toMatchObject({ stampRewardCategoryId: 'cat-postres', stampRewardProductId: null })
    })
  })
})

// D1b (hz:ca384958:D2): una caja anterior regala lo más caro de la cuenta y no respeta «qué da sello». El SERVIDOR dice cuáles
// (`stampRulesOutdatedDevices`); el panel las lista junto al selector en cuanto la regla está en uso.
describe('cajas que todavía no aplican la regla (D1b)', () => {
  const BARRA = { name: 'Barra', platform: 'POS_ANDROID', appVersion: '2.25.60' }
  const IPAD = { name: 'iPad de recepción', platform: 'POS_IOS', appVersion: '1.15.12' }
  const conPremio = { ...configBase, stampRewardProductId: CAFE.id }

  it('🔴 con un producto de premio lista las cajas viejas con su app y su versión, y qué hacer', async () => {
    await pintar({ ...conPremio, stampRulesOutdatedDevices: [BARRA, IPAD] })
    const aviso = await screen.findByRole('status', { name: '2 cajas todavía no aplican esta regla' })
    expect(within(aviso).getByText('Barra')).toBeInTheDocument()
    expect(within(aviso).getByText('POS Android · versión 2.25.60')).toBeInTheDocument()
    expect(within(aviso).getByText('iPad de recepción')).toBeInTheDocument()
    expect(within(aviso).getByText('POS iPad o iPhone · versión 1.15.12')).toBeInTheDocument()
    expect(within(aviso).getByText(/regalan el artículo más caro de la cuenta/)).toBeInTheDocument()
    expect(within(aviso).getByText(/Actualiza las de Android y Windows a la 2\.25\.70/)).toBeInTheDocument()
    expect(within(aviso).getByText(/En iPad o iPhone todavía no hay una versión/)).toBeInTheDocument()
  })

  it('una sola caja de Android: singular, sin la línea de iPad, y «versión desconocida» si no la reportó', async () => {
    await pintar({ ...conPremio, stampRulesOutdatedDevices: [{ ...BARRA, appVersion: null }] })
    const aviso = await screen.findByRole('status', { name: '1 caja todavía no aplica esta regla' })
    expect(within(aviso).getByText('POS Android · versión desconocida')).toBeInTheDocument()
    expect(within(aviso).queryByText(/En iPad o iPhone/)).not.toBeInTheDocument()
  })

  it('con más de 5 cajas enseña 5 y dice cuántas faltan', async () => {
    const siete = Array.from({ length: 7 }, (_, i) => ({ ...BARRA, name: `Caja ${i + 1}` }))
    await pintar({ ...conPremio, stampRulesOutdatedDevices: siete })
    const aviso = await screen.findByRole('status', { name: '7 cajas todavía no aplican esta regla' })
    expect(within(aviso).getByText('Caja 5')).toBeInTheDocument()
    expect(within(aviso).queryByText('Caja 6')).not.toBeInTheDocument()
    expect(within(aviso).getByText('y 2 más')).toBeInTheDocument()
  })

  it('todas las cajas al día: no hay aviso', async () => {
    await pintar({ ...conPremio, stampRulesOutdatedDevices: [] })
    expect(await screen.findByText(CAFE.name)).toBeInTheDocument()
    expect(screen.queryByText(/todavía no aplica/)).not.toBeInTheDocument()
  })

  it('si el SERVIDOR no supo (null) o es anterior (sin el campo), dice el aviso general sin lista', async () => {
    const general = /Las cajas de Android o Windows anteriores a la 2\.25\.70 y las de iPad o iPhone todavía no aplican esta regla/
    const { unmount } = await pintar({ ...conPremio, stampRulesOutdatedDevices: null })
    expect(await screen.findByText(general)).toBeInTheDocument()
    unmount()
    const { stampRulesOutdatedDevices: _sinElCampo, ...servidorAnterior } = conPremio
    await pintar(servidorAnterior)
    expect(await screen.findByText(general)).toBeInTheDocument()
  })

  it('«qué da sello» también es regla nueva: con un monto fijo de premio, el aviso sale igual', async () => {
    await pintar({
      ...configBase,
      stampRewardType: 'FIXED_AMOUNT',
      stampRewardValue: 50,
      stampEarnProductIds: [PAN.id],
      stampRulesOutdatedDevices: [BARRA],
    })
    expect(await screen.findByRole('status', { name: '1 caja todavía no aplica esta regla' })).toBeInTheDocument()
  })

  it('sin reglas nuevas (monto fijo y toda venta da sello) las cajas viejas sí lo aplican: no hay aviso', async () => {
    await pintar({ ...configBase, stampRewardType: 'FIXED_AMOUNT', stampRewardValue: 50, stampRulesOutdatedDevices: [BARRA] })
    expect(screen.queryByText(/todavía no aplica/)).not.toBeInTheDocument()
  })

  it('sigue lo que el dueño elige en pantalla: cambiar el premio a monto fijo quita el aviso', async () => {
    const { user } = await pintar({ ...conPremio, stampRulesOutdatedDevices: [BARRA] })
    expect(await screen.findByRole('status', { name: '1 caja todavía no aplica esta regla' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Un monto fijo' }))
    expect(screen.queryByText(/todavía no aplica/)).not.toBeInTheDocument()
  })

  it('con el programa apagado no hay aviso (las cajas no regalan nada)', async () => {
    await pintar({ ...conPremio, stampsEnabled: false, stampRulesOutdatedDevices: [BARRA] })
    expect(await screen.findByText(CAFE.name)).toBeInTheDocument()
    expect(screen.queryByText(/todavía no aplica/)).not.toBeInTheDocument()
  })
})

// hz:ca384958:D4 · fase 3: la llegada a una clase pagada con paquete también suma. El panel lo dice bajo «¿Qué da sello?» sólo si el
// negocio vende paquetes (`sellsCreditPacks`, campo nuevo y opcional del SERVIDOR) y la tarjeta de sellos está prendida.
describe('la llegada con paquete (fase 3)', () => {
  const NO_SUMAN = 'Las clases con paquete no suman al llegar. Para eso, elige aquí las clases o su categoría.'
  const TAMBIEN_SUMA =
    'Si una clase o servicio de esta lista lo pagó uno de sus paquetes, la clienta también suma al llegar, con el mismo tope por día.'
  const conPaquetes = { ...configBase, stampRewardProductId: CAFE.id, sellsCreditPacks: true }

  it('con paquetes y la lista vacía dice que las clases con paquete no suman al llegar', async () => {
    await pintar(conPaquetes)
    expect(screen.getByText(NO_SUMAN)).toBeInTheDocument()
    expect(screen.queryByText(TAMBIEN_SUMA)).not.toBeInTheDocument()
  })

  it('con una clase elegida dice que la llegada con paquete también suma, con el mismo tope', async () => {
    await pintar({ ...conPaquetes, stampEarnProductIds: [PAN.id] })
    expect(screen.getByText(TAMBIEN_SUMA)).toBeInTheDocument()
    expect(screen.queryByText(NO_SUMAN)).not.toBeInTheDocument()
  })

  it('en inglés dice lo mismo', async () => {
    const { unmount } = await pintar(conPaquetes, { idioma: 'en' })
    expect(
      screen.getByText("Package classes don't earn a stamp on arrival. To make them earn, pick the classes or their category here."),
    ).toBeInTheDocument()
    unmount()
    await pintar({ ...conPaquetes, stampEarnProductIds: [PAN.id] }, { idioma: 'en' })
    expect(
      screen.getByText(
        'If one of your packages paid for a class or service on this list, the client also earns on arrival, within the same daily limit.',
      ),
    ).toBeInTheDocument()
  })

  it('con los sellos apagados no dice nada, y sigue al interruptor de la pantalla', async () => {
    const { unmount } = await pintar({ ...conPaquetes, stampsEnabled: false })
    expect(screen.queryByText(NO_SUMAN)).not.toBeInTheDocument()
    unmount()

    const { user } = await pintar(conPaquetes)
    expect(screen.getByText(NO_SUMAN)).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Tarjeta de sellos activa' }))
    expect(screen.queryByText(NO_SUMAN)).not.toBeInTheDocument()
  })

  it('sin paquetes (false) o con un SERVIDOR anterior (sin el campo) no dice nada', async () => {
    const { unmount } = await pintar({ ...conPaquetes, sellsCreditPacks: false })
    expect(screen.queryByText(NO_SUMAN)).not.toBeInTheDocument()
    unmount()
    const { sellsCreditPacks: _sinElCampo, ...servidorAnterior } = conPaquetes
    await pintar({ ...servidorAnterior, stampEarnProductIds: [PAN.id] })
    expect(await screen.findByText(PAN.name)).toBeInTheDocument()
    expect(screen.queryByText(TAMBIEN_SUMA)).not.toBeInTheDocument()
  })

  it('guardar manda el mismo cuerpo: el campo sólo se lee, nunca se manda', async () => {
    const { user } = await pintar(conPaquetes)
    await guardar(user)
    expect(await cuerpoGuardado()).not.toHaveProperty('sellsCreditPacks')
  })
})
