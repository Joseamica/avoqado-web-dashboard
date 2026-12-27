/**
 * «Continuar con Google» en el alta (founder, 24-sep).
 *
 * 🔴 Lo que se protege: el botón exige la MISMA casilla de consentimiento que el alta por correo,
 * y ANTES de salir a Google deja guardado el intento con la versión legal, la campaña resuelta y
 * los UTM — que es lo único que hace que quien llegó de un anuncio conserve su oferta.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const track = vi.fn()
vi.mock('@/lib/posthog', () => ({ track: (...args: unknown[]) => track(...args), startSessionReplay: vi.fn(), stopSessionReplay: vi.fn() }))
const signup = vi.fn()
const loginWithGoogle = vi.fn()
const resolveLaunchCampaignCode = vi.fn()

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ signup, loginWithGoogle, isLoading: false }) }))
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ search: window.location.search, state: window.history.state }),
  useNavigate: () => vi.fn(),
}))
const pro = { onSale: true, displayName: 'Pro', requiresCard: false, trialDays: 30 }
const offer = vi.fn()
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => offer() }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ refetchQueries: vi.fn() }) }))
vi.mock('@/lib/gtag', () => ({ trackSignup: vi.fn() }))
vi.mock('@/services/launchOffer.service', () => ({
  resolveLaunchCampaignCode: (...a: unknown[]) => resolveLaunchCampaignCode(...a),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => (typeof o?.defaultValue === 'string' ? o.defaultValue : k) }),
  Trans: ({ defaults }: { defaults?: string }) => <span>{defaults ?? ''}</span>,
}))
vi.mock('@/components/layouts/SetupWizardLayout', () => ({
  SetupWizardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import SignupWizard from '../SignupWizard'
import { ACQUISITION_STORAGE_KEY } from '@/lib/acquisition'
import { GOOGLE_SIGNUP_INTENT_KEY } from '@/lib/googleSignupIntent'
import { LEGAL_DOCS_VERSION } from '@/config/legal'

let datos: Map<string, string>
function sembrar(offerParam: string | null, utm: Record<string, string> = {}, referrer: string | null = null) {
  datos = new Map<string, string>()
  if (offerParam || Object.keys(utm).length || referrer) {
    datos.set(ACQUISITION_STORAGE_KEY, JSON.stringify({ offerParam, utm, referrer, savedAt: new Date().toISOString() }))
  }
  Object.defineProperty(window, 'sessionStorage', {
    value: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
    writable: true,
    configurable: true,
  })
}

/** `/signup?plan=…` con un navegador que sí guarda: el `localStorage` del setup es un simulacro vacío. */
function llegarConLiga(liga: string) {
  const guardado = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => void guardado.set(k, v),
      removeItem: (k: string) => void guardado.delete(k),
    },
    writable: true,
    configurable: true,
  })
  window.history.replaceState(null, '', `/signup?plan=${liga}`)
}

const botonGoogle = () => screen.getByRole('button', { name: /google/i })

describe('SignupWizard — alta con Google', () => {
  beforeEach(() => {
    signup.mockReset()
    loginWithGoogle.mockReset().mockResolvedValue(undefined)
    resolveLaunchCampaignCode.mockReset().mockResolvedValue(null)
    sembrar(null)
  })

  it('ofrece crear la cuenta con Google', () => {
    render(<SignupWizard />)
    expect(botonGoogle()).toBeInTheDocument()
  })

  it('🔴 sin la casilla de consentimiento NO sale a Google', async () => {
    render(<SignupWizard />)
    await userEvent.setup().click(botonGoogle())
    await waitFor(() => expect(screen.getByText(/acepta|accept/i)).toBeInTheDocument())
    expect(loginWithGoogle).not.toHaveBeenCalled()
    expect(datos.has(GOOGLE_SIGNUP_INTENT_KEY)).toBe(false)
  })

  it('🔴 con la casilla, guarda el intento (versión legal + campaña + UTM) ANTES de ir a Google', async () => {
    sembrar('pos-22-mx', { utm_source: 'google', gclid: 'abc' }, 'avoqado.io')
    resolveLaunchCampaignCode.mockResolvedValue('POS22MX')
    // Se FOTOGRAFÍA lo guardado en el instante de la redirección y se compara afuera: un `expect`
    // dentro del mock lanzaría dentro del componente, cuyo `catch` se lo tragaría (el sabotaje
    // «no guardar el intento» pasaba verde por eso).
    let enLaRedireccion: string | undefined
    loginWithGoogle.mockImplementation(async () => {
      enLaRedireccion = datos.get(GOOGLE_SIGNUP_INTENT_KEY)
    })
    render(<SignupWizard />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox'))
    await user.click(botonGoogle())

    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledTimes(1))
    expect(enLaRedireccion).toBeDefined()
    expect(JSON.parse(enLaRedireccion!)).toMatchObject({
      legalVersion: LEGAL_DOCS_VERSION,
      launchCampaignCode: 'POS22MX',
      utm: { utm_source: 'google', gclid: 'abc' },
      referrer: 'avoqado.io',
    })
    expect(resolveLaunchCampaignCode).toHaveBeenCalledWith('pos-22-mx')
    expect(signup).not.toHaveBeenCalled()
  })

  it('una oferta que no resuelve deja un alta con Google NORMAL, sin campaña', async () => {
    sembrar('caducada')
    resolveLaunchCampaignCode.mockRejectedValue(new Error('sin red'))
    render(<SignupWizard />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox'))
    await user.click(botonGoogle())
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalled())
    const guardado = JSON.parse(datos.get(GOOGLE_SIGNUP_INTENT_KEY)!)
    expect(guardado.legalVersion).toBe(LEGAL_DOCS_VERSION)
    expect(guardado).not.toHaveProperty('launchCampaignCode')
    expect(guardado).not.toHaveProperty('referrer')
    expect(guardado).not.toHaveProperty('ligaDelPlan')
  })

  it('si no se pudo ir a Google, el intento no se queda colgado', async () => {
    loginWithGoogle.mockRejectedValue(new Error('sin red'))
    render(<SignupWizard />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox'))
    await user.click(botonGoogle())
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalled())
    await waitFor(() => expect(datos.has(GOOGLE_SIGNUP_INTENT_KEY)).toBe(false))
  })

  it('🔴 la liga del anuncio de un plan oculto (`?plan=`) también viaja con el alta de Google', async () => {
    llegarConLiga('Zx_9-aQ4bT7kLm2NpR5sWd')
    render(<SignupWizard />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox'))
    await user.click(botonGoogle())
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalled())
    expect(JSON.parse(datos.get(GOOGLE_SIGNUP_INTENT_KEY)!).ligaDelPlan).toBe('Zx_9-aQ4bT7kLm2NpR5sWd')
  })
})

describe('Registro móvil por anuncio', () => {
  const campaign = '/signup?utm_source=meta&utm_campaign=mx_registro_giros_t01&utm_content='
  beforeEach(() => {
    llegarConLiga('')
    sembrar(null)
    offer.mockReturnValue({ estado: 'servidor', PRO: pro, planes: [{ ...pro, id: 'PRO' }] })
    track.mockClear()
    signup.mockReset().mockResolvedValue(undefined)
    loginWithGoogle.mockReset().mockResolvedValue(undefined)
  })
  afterEach(() => {
    window.history.replaceState(null, '', '/signup')
    vi.restoreAllMocks()
  })

  it.each([
    ['cafeteria_estados_v7', 'cafe'],
    ['restaurante_estados_v7', 'restaurant'],
    ['clases_bici_v9', 'cycling'],
    ['clases_pilates_v9', 'pilates'],
    ['salon_cita_v9', 'salon'],
    ['eventos_chat_v4', 'events'],
    ['boutique_chat_v4', 'boutique'],
    ['equipo_opcional_v1', 'equipment'],
  ])('elige el mensaje de %s y conserva su origen con Google', async (ad, key) => {
    window.history.replaceState(null, '', campaign + ad)
    render(<SignupWizard />)
    expect(screen.getByRole('heading')).toHaveTextContent('signupAds.' + key + '.title')
    expect(screen.getByText('signupAds.trial')).toBeInTheDocument()
    expect(botonGoogle().compareDocumentPosition(screen.getByRole('textbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(track).toHaveBeenCalledWith('signup_screen_viewed', expect.objectContaining({ signup_ad: ad, signup_version: 'mobile_v1' }))
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(botonGoogle())
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledTimes(1))
    expect(JSON.parse(datos.get(GOOGLE_SIGNUP_INTENT_KEY)!)).toMatchObject({ utm: { utm_content: ad } })
    expect(track).toHaveBeenCalledWith('signup_attempted', expect.objectContaining({ method: 'google' }))
    expect(signup).not.toHaveBeenCalled()
  })
  it('al cancelar Google conserva la variante sin marcar la casilla', () => {
    window.history.replaceState({ signupRetry: true }, '', '/signup')
    sembrar(null, { utm_campaign: 'mx_registro_giros_t01', utm_content: 'salon_cita_v9' })
    render(<SignupWizard />)
    expect(screen.getByRole('heading')).toHaveTextContent('signupAds.salon.title')
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })
  it.each([
    '/signup',
    '/signup?utm_content=salon_cita_v9',
    campaign + 'constructor',
    campaign + 'prueba_interna_siete',
    campaign + 'clases_bici_v9&oferta=otra',
    campaign + 'salon_cita_v9&hybridOffer=especial',
    campaign + 'salon_cita_v9&plan=otro',
  ])('no muestra promesas de la campaña en %s', path => {
    window.history.replaceState(null, '', path)
    sembrar(null, { utm_campaign: 'mx_registro_giros_t01', utm_content: 'clases_bici_v9' })
    render(<SignupWizard />)
    expect(screen.getByRole('heading')).toHaveTextContent('step1.title')
    expect(screen.queryByText('signupAds.trial')).not.toBeInTheDocument()
  })
  it.each([
    { estado: 'cargando' },
    { estado: 'sinDato' },
    { estado: 'servidor', PRO: { ...pro, requiresCard: true } },
    { estado: 'servidor', PRO: pro, planes: [{ ...pro, id: 'PRO', trialDays: 7 }] },
    { estado: 'servidor', PRO: pro, planes: [] },
  ])('conserva el mensaje sin prometer la prueba si no está confirmada (%j)', data => {
    offer.mockReturnValue(data)
    window.history.replaceState(null, '', campaign + 'cafeteria_estados_v7')
    render(<SignupWizard />)
    expect(screen.getByRole('heading')).toHaveTextContent('signupAds.cafe.title')
    expect(screen.queryByText('signupAds.trial')).not.toBeInTheDocument()
    expect(screen.getByText('step1.createAccount')).toBeEnabled()
  })

  it('sin almacenamiento explica la alternativa y no sale a Google', async () => {
    window.sessionStorage.setItem = () => {
      throw new Error('blocked')
    }
    render(<SignupWizard />)
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(botonGoogle())
    expect(await screen.findByText('step1.googleStorage')).toBeInTheDocument()
    expect(loginWithGoogle).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly')
  })

  it('protege la casilla mientras resuelve una oferta lenta por correo', async () => {
    sembrar('especial')
    let finish!: (value: null) => void
    resolveLaunchCampaignCode.mockReturnValueOnce(
      new Promise<null>(r => {
        finish = r
      }),
    )
    render(<SignupWizard />)
    await userEvent.type(screen.getByRole('textbox'), 'demo@example.org')
    await userEvent.type(screen.getByLabelText('step1.passwordLabel'), 'sintetica123')
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(screen.getByText('step1.createAccount'))
    expect(screen.getByRole('checkbox')).toBeDisabled()
    finish(null)
    await waitFor(() => expect(signup).toHaveBeenCalledTimes(1))
  })

  it.each(['Instagram 350.0', '[FB_IAB/FB4A;FBAV/490.0]'])('en %s explica cómo abrir Google y deja disponible el correo', async ua => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
    window.history.replaceState(null, '', campaign + 'clases_pilates_v9')
    render(<SignupWizard />)
    await userEvent.click(screen.getByText('step1.browserButton'))
    expect(screen.getByText('step1.browserHelp')).toBeInTheDocument()
    expect(loginWithGoogle).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toBeEnabled()
    expect(track).toHaveBeenCalledWith('signup_google_browser_help', expect.objectContaining({ signup_ad: 'clases_pilates_v9' }))
  })
  it('mide intentos, errores y alta por correo sin llevar valores a PostHog', async () => {
    window.history.replaceState(null, '', campaign + 'cafeteria_estados_v7')
    const user = userEvent.setup()
    render(<SignupWizard />)
    const submit = screen.getByText('signupAds.start')
    await user.click(submit)
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'email' }))
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.type(screen.getByLabelText('step1.passwordLabel'), 'sintetica123')
    await user.click(submit)
    await waitFor(() => expect(screen.getByRole('checkbox')).toHaveFocus())
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'consent' }))
    await user.click(screen.getByRole('checkbox'))
    signup.mockRejectedValueOnce(new Error('prueba@example.org'))
    await user.click(submit)
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'request' }))
    await user.click(submit)
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith('signup_email_created', expect.objectContaining({ signup_ad: 'cafeteria_estados_v7' })),
    )
    expect(track.mock.calls.filter(([event]) => event === 'signup_started')).toHaveLength(1)
    expect(track.mock.calls.filter(([event]) => event === 'signup_attempted')).toHaveLength(4)
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/prueba@|sintetica123/)
    expect(signup.mock.calls[1][0].utm.utm_content).toBe('cafeteria_estados_v7')
  })
})
