import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFERTA_CON_LISTAS as OFERTA_CON_LISTAS_TIPADA, OFERTA_V1_CON_LISTAS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

// La fixture se tipa como la unión de la oferta; aquí se lee como la versión del servidor (con sus planes).
const OFERTA_CON_LISTAS = OFERTA_CON_LISTAS_TIPADA as any
import {
  previewCustomerDisplay,
  uploadCustomerDisplayLogo,
  type CustomerDisplayFicha,
  type CustomerDisplayView,
} from '@/services/customerDisplay.service'
import { DEFAULT_TPV_SETTINGS } from '@/services/tpv-settings.service'
import { CustomerDisplayEditor } from '../CustomerDisplayEditor'
import { enderezarLogo } from '../enderezarLogo'
import { medirImagen } from '../medirImagen'
import { DISENO_DE_FABRICA } from '../model'

// Planes libres: sin v2 (como hoy); el plan de las promos sale de la oferta simulada abajo.
const venueTier = vi.hoisted(() => ({ valor: {} as Record<string, unknown> }))
vi.mock('@/hooks/use-tier-feature-access', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-tier-feature-access')>()),
  useVenueTier: () => venueTier.valor,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
// La oferta de planes la manda el SERVIDOR: aquí se simula, con la v1 por default.
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
afterEach(() => {
  ofertaActual.valor = OFERTA_V1_CON_LISTAS
})
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/customerDisplay.service', () => ({
  getCustomerDisplay: vi.fn(),
  previewCustomerDisplay: vi.fn(),
  saveCustomerDisplay: vi.fn(),
  resetCustomerDisplay: vi.fn(),
  uploadCustomerDisplayLogo: vi.fn(),
}))
vi.mock('../medirImagen', () => ({ medirImagen: vi.fn() }))
// Por defecto deja pasar el archivo tal cual (PNG o JPEG derecho); `enderezarLogo.test.ts` prueba el enderezado en sí.
vi.mock('../enderezarLogo', () => ({ enderezarLogo: vi.fn(async (archivo: File) => archivo) }))

const ficha = (extra: Partial<CustomerDisplayFicha> = {}): CustomerDisplayFicha => ({
  schemaVersion: 1,
  fingerprint: 'fp',
  theme: 'LIGHT',
  accent: { custom: false },
  logo: null,
  welcomeText: null,
  thanksText: null,
  slides: [],
  slideSeconds: 8,
  promotionCards: { enabled: false },
  poweredBy: true,
  ...extra,
})
function vistaDePrueba(extra: Partial<CustomerDisplayView> = {}): CustomerDisplayView {
  return {
    terminal: { id: 't1', name: 'Caja 1' },
    editToken: 'factory',
    design: { ...DISENO_DE_FABRICA },
    ficha: ficha(),
    entitlements: { slides: false, promotionCards: false },
    assetRejected: [],
    device: {
      presence: 'SUPPORTED',
      stale: false,
      capabilitiesObservedAt: null,
      lastHeartbeat: null,
      designVersion: 1,
      ack: null,
      installationWarning: false,
    },
    ...extra,
  }
}

async function pintar(view = vistaDePrueba(), pasos = DEFAULT_TPV_SETTINGS, pasosConocidos = true) {
  const onClose = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  // Dentro de un router de DATOS, como en la app: el editor detiene la navegación con cambios (useBlocker).
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <QueryClientProvider client={qc}>
          <CustomerDisplayEditor
            onClose={onClose}
            venueId="v1"
            terminalId="t1"
            deviceName="Caja 1"
            venueName="Testarudo"
            view={view}
            pasos={pasos}
            pasosConocidos={pasosConocidos}
          />
        </QueryClientProvider>
      ),
    },
  ])
  // `act` asíncrono: la vista previa que sale al montar se resuelve aquí adentro (sin avisos de act sueltos).
  await act(async () => {
    render(<RouterProvider router={router} future={{ v7_startTransition: true }} />)
  })
  return { onClose }
}
const ultimoCuerpo = () => vi.mocked(previewCustomerDisplay).mock.lastCall?.[2]

beforeEach(() => {
  // El server «pinta» lo que le mandan: así la prueba ve que la vista previa sale de SU respuesta.
  vi.mocked(previewCustomerDisplay).mockImplementation(async (_v, _t, design, previewSeq) => ({
    ficha: ficha({
      fingerprint: `fp-${previewSeq}`,
      theme: design.theme,
      welcomeText: design.welcomeText || null,
      accent: design.accentColor ? { custom: true, color: '#0A5C4C', on: '#FFFFFF' } : { custom: false },
    }),
    assetRejected: [],
    previewSeq,
  }))
})

describe('CustomerDisplayEditor — campos y vista previa', () => {
  it('un texto viaja a /preview y la tablet pinta lo que devuelve el server', async () => {
    const user = userEvent.setup()
    await pintar()
    await user.type(screen.getByLabelText('editor.welcome'), '¡Hola!')
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ welcomeText: '¡Hola!' }))
    expect(await screen.findByText('¡Hola!', { selector: 'p' })).toBeInTheDocument()
  })

  it('🔴 sólo viajan los cinco campos de F1 (nunca imágenes ni promos)', async () => {
    await pintar(vistaDePrueba({ design: { ...DISENO_DE_FABRICA, slides: [{ assetId: 'a1' }], showPromotions: true } }))
    await waitFor(() => expect(previewCustomerDisplay).toHaveBeenCalled())
    expect(Object.keys(ultimoCuerpo()!).sort()).toEqual(['accentColor', 'logoAssetId', 'thanksText', 'theme', 'welcomeText'])
  })

  it('Review Focus 2: un emoji cuenta como uno y el campo no pasa de 40', async () => {
    const user = userEvent.setup()
    await pintar()
    const campo = screen.getByLabelText('editor.thanks')
    await user.click(campo)
    await user.paste('😀'.repeat(45))
    expect(campo).toHaveValue('😀'.repeat(40))
    expect(screen.getAllByText('editor.counter {"count":40,"max":40}').length).toBeGreaterThan(0)
  })

  it('Review Focus 3: un color a medio escribir no viaja; uno completo en minúsculas viaja en mayúsculas', async () => {
    const user = userEvent.setup()
    await pintar()
    const hex = screen.getByLabelText('editor.hexLabel')
    await user.type(hex, '#0e7')
    expect(screen.getByText('editor.hexInvalid')).toBeInTheDocument()
    await new Promise(r => setTimeout(r, 400))
    expect(vi.mocked(previewCustomerDisplay).mock.calls.some(c => c[2].accentColor === '#0e7' || c[2].accentColor === '#0E7')).toBe(false)
    await user.type(hex, 'c66')
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ accentColor: '#0E7C66' }))
    expect(screen.queryByText('editor.hexInvalid')).not.toBeInTheDocument()
  })

  it('una muestra fija el color y «El de siempre» lo quita', async () => {
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('button', { name: 'editor.colors.azul' }))
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ accentColor: '#2563EB' }))
    expect(screen.getByLabelText('editor.hexLabel')).toHaveValue('#2563EB')
    await user.click(screen.getByRole('button', { name: 'editor.colors.deSiempre' }))
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ accentColor: null }))
  })

  it('el tema se elige con dos botones y la tablet cambia', async () => {
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('button', { name: 'editor.themeDark' }))
    await waitFor(() => expect(screen.getByTestId('tablet-preview')).toHaveAttribute('data-tema', 'DARK'))
  })

  it('subir otro logo: manda el archivo y el borrador usa el activo nuevo', async () => {
    vi.mocked(medirImagen).mockResolvedValue({ ancho: 800, alto: 800 })
    vi.mocked(uploadCustomerDisplayLogo).mockResolvedValue({
      assetId: 'asset-1',
      url: 'https://storage.googleapis.com/b/x.png',
      sha256: 'h',
      width: 800,
      height: 800,
    })
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('radio', { name: 'editor.logoOwn' }))
    const archivo = new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' })
    await user.upload(screen.getByTestId('customer-display-logo-input'), archivo)
    await waitFor(() => expect(uploadCustomerDisplayLogo).toHaveBeenCalledWith('v1', 't1', archivo))
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ logoAssetId: 'asset-1' }))
    await user.click(screen.getByRole('radio', { name: 'editor.logoVenue' }))
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ logoAssetId: null }))
  })

  it('una imagen pesada o chica se avisa ANTES de subirla', async () => {
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('radio', { name: 'editor.logoOwn' }))
    const pesada = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByTestId('customer-display-logo-input'), pesada)
    expect(await screen.findByText('editor.logoErrors.peso')).toBeInTheDocument()
    vi.mocked(medirImagen).mockResolvedValue({ ancho: 200, alto: 200 })
    await user.upload(screen.getByTestId('customer-display-logo-input'), new File([new Uint8Array(10)], 'chica.png', { type: 'image/png' }))
    expect(await screen.findByText('editor.logoErrors.medidas')).toBeInTheDocument()
    expect(uploadCustomerDisplayLogo).not.toHaveBeenCalled()
  })

  it('🔴 un JPEG girado por EXIF sube YA enderezado: se mide y se sube el archivo nuevo, no el original (Codex bloque 3 #2)', async () => {
    const enderezado = new File([new Uint8Array(20)], 'foto.jpg', { type: 'image/jpeg' })
    vi.mocked(enderezarLogo).mockResolvedValueOnce(enderezado)
    vi.mocked(medirImagen).mockResolvedValue({ ancho: 600, alto: 800 })
    vi.mocked(uploadCustomerDisplayLogo).mockResolvedValue({
      assetId: 'asset-2',
      url: 'https://storage.googleapis.com/b/y.jpg',
      sha256: 'h2',
      width: 600,
      height: 800,
    })
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('radio', { name: 'editor.logoOwn' }))
    const original = new File([new Uint8Array(10)], 'foto.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByTestId('customer-display-logo-input'), original)
    await waitFor(() => expect(uploadCustomerDisplayLogo).toHaveBeenCalled())
    expect(vi.mocked(enderezarLogo).mock.calls[0][0]).toBe(original)
    expect(vi.mocked(medirImagen).mock.calls[0][0]).toBe(enderezado)
    expect(vi.mocked(uploadCustomerDisplayLogo).mock.calls[0][2]).toBe(enderezado)
    await waitFor(() => expect(ultimoCuerpo()).toMatchObject({ logoAssetId: 'asset-2' }))
  })

  it('el peso se revisa en el archivo que de verdad se sube: si el enderezado pasa de 5 MB, se avisa y no se sube', async () => {
    vi.mocked(enderezarLogo).mockResolvedValueOnce(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'foto.jpg', { type: 'image/jpeg' }))
    vi.mocked(medirImagen).mockResolvedValue({ ancho: 800, alto: 800 })
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('radio', { name: 'editor.logoOwn' }))
    await user.upload(screen.getByTestId('customer-display-logo-input'), new File([new Uint8Array(10)], 'foto.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByText('editor.logoErrors.peso')).toBeInTheDocument()
    expect(uploadCustomerDisplayLogo).not.toHaveBeenCalled()
  })

  it('si el server rechaza la subida, se ve SU mensaje', async () => {
    vi.mocked(medirImagen).mockResolvedValue({ ancho: 800, alto: 800 })
    vi.mocked(uploadCustomerDisplayLogo).mockRejectedValue({
      response: { status: 400, data: { message: 'El archivo no es una imagen PNG, JPG o WEBP válida' } },
    })
    const user = userEvent.setup()
    await pintar()
    await user.click(screen.getByRole('radio', { name: 'editor.logoOwn' }))
    await user.upload(screen.getByTestId('customer-display-logo-input'), new File([new Uint8Array(10)], 'x.png', { type: 'image/png' }))
    expect(await screen.findByText('El archivo no es una imagen PNG, JPG o WEBP válida')).toBeInTheDocument()
  })

  it('un logo que el server ya no acepta (assetRejected) se explica', async () => {
    vi.mocked(previewCustomerDisplay).mockImplementation(async (_v, _t, _d, previewSeq) => ({
      ficha: ficha(),
      assetRejected: ['viejo'],
      previewSeq,
    }))
    await pintar(vistaDePrueba({ design: { ...DISENO_DE_FABRICA, logoAssetId: 'viejo' }, assetRejected: ['viejo'] }))
    expect(await screen.findByText('editor.assetRejected')).toBeInTheDocument()
    await waitFor(() => expect(previewCustomerDisplay).toHaveBeenCalled())
    expect(screen.getByText('editor.assetRejected')).toBeInTheDocument()
  })

  it('promos en reposo: se ven con candado, sin botón de compra; el texto depende del plan', async () => {
    await pintar()
    expect(screen.getByText('editor.promosPro {"plan":"plan.tiers.pro.name"}')).toBeInTheDocument() // la v1: «Pro», como hoy
    expect(screen.queryByRole('button', { name: /planes|plans/i })).not.toBeInTheDocument()
  })

  it('D7 · promos en reposo: dice el plan de la versión vigente (renombrado) y, si ya ningún plan las trae, no recomienda uno', async () => {
    const nombres = { ...OFERTA_CON_LISTAS.featureNames, CUSTOMER_DISPLAY_PROMOS: { es: 'Promos', en: 'Promos', fr: 'Promos' } }
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      featureNames: nombres,
      PRO: { ...OFERTA_CON_LISTAS.PRO, features: [...OFERTA_CON_LISTAS.PRO.features, 'CUSTOMER_DISPLAY_PROMOS'] },
    } as never
    await pintar()
    expect(screen.getByText('editor.promosPro {"plan":"Plus"}')).toBeInTheDocument()
    cleanup()
    ofertaActual.valor = { ...OFERTA_CON_LISTAS, featureNames: nombres } as never
    await pintar()
    expect(screen.getByText('editor.promosNoPlan')).toBeInTheDocument()
  })

  it('🔴 Codex D1 código r2 #2: si la v2 ya no las trae en ningún plan, ni el texto ni la insignia recomiendan uno', async () => {
    // Las listas clásicas todavía ponen las promos en Pro («Plus»), pero /plan-tier dice que ningún plan de la v2 las trae.
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      PRO: { ...OFERTA_CON_LISTAS.PRO, features: [...OFERTA_CON_LISTAS.PRO.features, 'CUSTOMER_DISPLAY_PROMOS'] },
    } as never
    venueTier.valor = { escalera: [{ id: 'FREE', nombre: 'Gratis', rango: 0 }], planDeLaFuncion: () => null }
    try {
      await pintar()
      expect(screen.getByText('editor.promosNoPlan')).toBeInTheDocument()
      expect(screen.queryByText('Plus')).not.toBeInTheDocument()
    } finally {
      venueTier.valor = {}
    }
  })

  it('si el negocio ya tiene el código, el candado dice que viene incluido', async () => {
    await pintar(vistaDePrueba({ entitlements: { slides: true, promotionCards: true } }))
    expect(screen.getByText('editor.promosIncluded')).toBeInTheDocument()
  })

  it('con las estrellas apagadas no se ofrece el momento «Calificar»', async () => {
    await pintar(vistaDePrueba(), { ...DEFAULT_TPV_SETTINGS, showReviewScreen: false })
    expect(screen.getByRole('button', { name: 'preview.moments.carrito' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'preview.moments.calificar' })).not.toBeInTheDocument()
  })

  it('🔴 si no se pudieron leer los pasos del dispositivo, la vista previa lo dice en vez de presentarlos como conocidos', async () => {
    await pintar(vistaDePrueba(), DEFAULT_TPV_SETTINGS, false)
    expect(screen.getByText('preview.stepsUnknown')).toBeInTheDocument()
  })

  it('con los pasos leídos no hay aviso', async () => {
    await pintar()
    expect(screen.queryByText('preview.stepsUnknown')).not.toBeInTheDocument()
  })
  it('escribir un texto lleva la vista previa a SU momento: el de gracias a «Gracias», el de llegada a «En espera» (prototipo A)', async () => {
    const user = userEvent.setup()
    await pintar()
    const tablet = () => screen.getByTestId('tablet-preview')
    await user.click(screen.getByRole('button', { name: 'preview.moments.carrito' }))
    expect(tablet()).toHaveAttribute('data-momento', 'carrito')
    await user.type(screen.getByLabelText('editor.thanks'), 'V')
    expect(tablet()).toHaveAttribute('data-momento', 'gracias')
    expect(screen.getByRole('button', { name: 'preview.moments.gracias' })).toHaveAttribute('aria-pressed', 'true')
    await user.type(screen.getByLabelText('editor.welcome'), 'H')
    expect(tablet()).toHaveAttribute('data-momento', 'espera')
    expect(screen.getByRole('button', { name: 'preview.moments.espera' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('«El de siempre» se pinta con el acento de la TABLET para el tema elegido, no con el color del dashboard', async () => {
    const user = userEvent.setup()
    await pintar()
    const circulo = () => screen.getByRole('button', { name: 'editor.colors.deSiempre' }).querySelector('span')
    expect(circulo()).toHaveStyle({ backgroundColor: '#1C1C1E' })
    await user.click(screen.getByRole('button', { name: 'editor.themeDark' }))
    expect(circulo()).toHaveStyle({ backgroundColor: '#FFFFFF' })
  })

  it('al abrir, el foco entra al editor sin enmarcarlo (el contenedor no lleva contorno de foco)', async () => {
    await pintar()
    const editor = screen.getByRole('dialog')
    expect(document.activeElement).toBe(editor)
    expect(editor).toHaveClass('outline-none')
  })
})
