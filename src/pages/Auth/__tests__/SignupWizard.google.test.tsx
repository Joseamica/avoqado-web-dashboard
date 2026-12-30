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
const requestEmailCode = vi.fn()
const verifyEmailCode = vi.fn()
const finishSignIn = vi.fn()
vi.mock('@/services/auth.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/auth.service')>()),
  requestEmailCode: (...args: unknown[]) => requestEmailCode(...args),
  verifyEmailCode: (...args: unknown[]) => verifyEmailCode(...args),
}))
const loginWithGoogle = vi.fn()
const resolveLaunchCampaignCode = vi.fn()

const auth = vi.hoisted((): { isLoading: boolean; sesionRevisada?: () => Promise<boolean> } => ({ isLoading: false }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ finishSignIn, loginWithGoogle, ...auth }) }))
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ search: window.location.search, state: window.history.state }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}))
const pro = { onSale: true, displayName: 'Pro', requiresCard: false, trialDays: 30, monthly: { netCents: 79900, grossCents: 92684 } }
const offer = vi.fn()
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => offer() }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ refetchQueries: vi.fn() }) }))
vi.mock('@/lib/gtag', () => ({ trackSignup: vi.fn() }))
vi.mock('@/services/launchOffer.service', () => ({
  resolveLaunchCampaignCode: (...a: unknown[]) => resolveLaunchCampaignCode(...a),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: any) => (typeof o?.defaultValue === 'string' ? o.defaultValue : o?.net ? `${k} ${o.net} ${o.gross}` : k),
  }),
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
    requestEmailCode.mockReset().mockResolvedValue({ challengeId: 'reto-sintetico' })
    verifyEmailCode.mockReset().mockResolvedValue({ businessCreated: true })
    finishSignIn.mockReset().mockResolvedValue(true)
    loginWithGoogle.mockReset().mockResolvedValue(undefined)
    resolveLaunchCampaignCode.mockReset().mockResolvedValue(null)
    sembrar(null)
  })

  it('ofrece crear la cuenta con Google', () => {
    render(<SignupWizard />)
    expect(botonGoogle()).toBeInTheDocument()
  })

  it('mientras se revisa si ya había sesión se puede escribir y aceptar; el código y Google salen cuando termina (hz:18da2479:D2)', async () => {
    for (const [boton, sale] of [[/google/i, loginWithGoogle], ['emailCode.send', requestEmailCode]] as const) {
      let termina!: (habia: boolean) => void
      Object.assign(auth, { isLoading: true, sesionRevisada: () => new Promise<boolean>(r => (termina = r)) })
      const { container, unmount } = render(<SignupWizard />)
      const user = userEvent.setup()
      await user.type(container.querySelector('#email')!, 'a@b.co')
      await user.click(screen.getByRole('checkbox'))
      await user.click(screen.getByRole('button', { name: boton }))
      await new Promise(r => setTimeout(r, 50))
      expect(sale).not.toHaveBeenCalled()
      termina(true) // el registro sigue aunque hubiera una sesión, como siempre
      await waitFor(() => expect(sale).toHaveBeenCalledTimes(1))
      unmount()
    }
    auth.isLoading = false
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
    expect(requestEmailCode).not.toHaveBeenCalled()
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
    requestEmailCode.mockReset().mockResolvedValue({ challengeId: 'reto-sintetico' })
    verifyEmailCode.mockReset().mockResolvedValue({ businessCreated: true })
    finishSignIn.mockReset().mockResolvedValue(true)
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
    // Debajo del registro: foto de su giro, qué es y cuánto cuesta después (founder, 29-dic: opción A).
    const enviar = screen.getByText('emailCode.send')
    const foto = screen.getByAltText('signupAds.explain.imageAlt')
    expect(foto).toHaveAttribute('src', expect.stringContaining(key))
    expect(screen.getByText('signupAds.' + key + '.what')).toBeInTheDocument()
    expect(screen.getByText(/^signupAds\.explain\.price .*799\.00.*926\.84/)).toBeInTheDocument()
    expect(enviar.compareDocumentPosition(foto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'signupAds.start' }))
    expect(screen.getByRole('textbox')).toHaveFocus()
    expect(requestEmailCode).not.toHaveBeenCalled()
    expect(botonGoogle().compareDocumentPosition(screen.getByRole('textbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(track).toHaveBeenCalledWith('signup_screen_viewed', expect.objectContaining({ signup_ad: ad, signup_version: 'email_code_v3' }))
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(botonGoogle())
    await waitFor(() => expect(loginWithGoogle).toHaveBeenCalledTimes(1))
    expect(JSON.parse(datos.get(GOOGLE_SIGNUP_INTENT_KEY)!)).toMatchObject({ utm: { utm_content: ad } })
    expect(track).toHaveBeenCalledWith('signup_attempted', expect.objectContaining({ method: 'google' }))
    expect(requestEmailCode).not.toHaveBeenCalled()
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
    expect(screen.queryByAltText('signupAds.explain.imageAlt')).not.toBeInTheDocument()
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
    expect(screen.getByText('signupAds.cafe.what')).toBeInTheDocument()
    expect(screen.queryByText(/signupAds\.(start|explain\.(price|noCharge))/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'step1.title' })).toBeInTheDocument()
    expect(screen.getByText('emailCode.send')).toBeEnabled()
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
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(screen.getByText('emailCode.send'))
    expect(screen.getByRole('checkbox')).toBeDisabled()
    finish(null)
    await waitFor(() => expect(requestEmailCode).toHaveBeenCalledTimes(1))
  })

  it.each(['Instagram 350.0', '[FB_IAB/FB4A;FBAV/490.0]', 'Mozilla/5.0 (Linux; Android 12; wv) Version/4.0 Chrome Safari'])(
    'en %s deja disponible el correo y oculta Google',
    ua => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
      window.history.replaceState(null, '', campaign + 'clases_pilates_v9')
      render(<SignupWizard />)
      expect(screen.queryByRole('button', { name: /google/i })).not.toBeInTheDocument()
      expect(screen.queryByText('step1.useEmail')).not.toBeInTheDocument()
      expect(screen.getByRole('textbox')).toBeEnabled()
      expect(track).toHaveBeenCalledWith('signup_screen_viewed', expect.objectContaining({
        signup_ad: 'clases_pilates_v9',
        google_available: false,
      }))
    },
  )
  it('mide intentos, errores y alta por correo sin llevar valores a PostHog', async () => {
    window.history.replaceState(null, '', campaign + 'cafeteria_estados_v7')
    const user = userEvent.setup()
    render(<SignupWizard />)
    const submit = screen.getByText('emailCode.send')
    await user.click(submit)
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'email' }))
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.click(submit)
    await waitFor(() => expect(screen.getByRole('checkbox')).toHaveFocus())
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'consent' }))
    await user.click(screen.getByRole('checkbox'))
    requestEmailCode.mockRejectedValueOnce(new Error('prueba@example.org'))
    await user.click(submit)
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ reason: 'request' }))
    await user.click(submit)
    const code = await screen.findByLabelText('emailCode.label')
    expect(track).not.toHaveBeenCalledWith('signup_email_created', expect.anything())
    expect(screen.queryByLabelText('step1.passwordLabel')).not.toBeInTheDocument()
    expect(code).toHaveAttribute('inputmode', 'numeric')
    await user.type(code, '012345')
    await user.click(screen.getByRole('button', { name: 'emailCode.verify' }))
    await waitFor(() => expect(finishSignIn).toHaveBeenCalledTimes(1))
    expect(track).toHaveBeenCalledWith('signup_account_verified', expect.objectContaining({ signup_ad: 'cafeteria_estados_v7' }))
    expect(track).toHaveBeenCalledWith('signup_email_created', expect.objectContaining({ signup_ad: 'cafeteria_estados_v7' }))
    expect(verifyEmailCode).toHaveBeenCalledWith({
      email: 'prueba@example.org', challengeId: 'reto-sintetico', code: '012345', signupReceipt: expect.stringMatching(/^[a-f0-9]{32}$/),
      signup: expect.objectContaining({ legalVersion: LEGAL_DOCS_VERSION, utm: expect.objectContaining({ utm_content: 'cafeteria_estados_v7' }) }),
    })
    expect(track.mock.calls.filter(([event]) => event === 'signup_started')).toHaveLength(1)
    expect(track.mock.calls.filter(([event]) => event === 'signup_attempted')).toHaveLength(4)
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/prueba@|sintetica123/)
    expect(JSON.stringify(track.mock.calls)).not.toContain('012345')
  })

  it('conserva el recibo tras vencer el código y distingue recuperación de una alta nueva', async () => {
    const user = userEvent.setup()
    const first = render(<SignupWizard />)
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByText('emailCode.send'))
    await user.type(await screen.findByLabelText('emailCode.label'), '012345')
    verifyEmailCode.mockRejectedValueOnce(new Error('Sin red'))
    await user.click(screen.getByRole('button', { name: 'emailCode.verify' }))
    await screen.findByRole('alert')
    const receipt = verifyEmailCode.mock.calls[0][0].signupReceipt
    expect(receipt).toMatch(/^[a-f0-9]{32}$/)
    first.unmount()
    const later = Date.now() + 610000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    render(<SignupWizard />)
    await user.click(await screen.findByRole('button', { name: 'emailCode.resend' }))
    await user.type(screen.getByLabelText('emailCode.label'), '234567')
    verifyEmailCode.mockResolvedValueOnce({ businessCreated: false, recoveredSignup: true, user: { organizationId: 'org' } })
    await user.click(screen.getByRole('button', { name: 'emailCode.verify' }))
    expect(verifyEmailCode.mock.calls[1][0].signupReceipt).toBe(receipt)
    expect(track).toHaveBeenCalledWith('signup_account_recovered', expect.objectContaining({ signup_org_id: 'org' }))
    expect(track.mock.calls.map(([name]) => name)).not.toContain('signup_account_verified')
    expect(track.mock.calls.map(([name]) => name)).not.toContain('signup_email_created')
  })

  it('restaura al recargar la misma oferta, pero empieza de cero al abrir una distinta', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/signup?oferta=uno')
    const first = render(<SignupWizard />)
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByText('emailCode.send'))
    await screen.findByLabelText('emailCode.label')
    first.unmount()
    const same = render(<SignupWizard />)
    expect(screen.getByLabelText('emailCode.label')).toBeInTheDocument()
    same.unmount()
    window.history.replaceState(null, '', '/signup?oferta=dos')
    render(<SignupWizard />)
    expect(screen.queryByLabelText('emailCode.label')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('permite volver al correo si después de confirmar no se pudo entrar', async () => {
    finishSignIn.mockResolvedValueOnce(false)
    const user = userEvent.setup()
    render(<SignupWizard />)
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByText('emailCode.send'))
    await user.type(await screen.findByLabelText('emailCode.label'), '012345')
    await user.click(screen.getByRole('button', { name: 'emailCode.verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('emailCode.sessionError')
    await user.click(screen.getByText('emailCode.changeEmail'))
    expect(screen.getByRole('textbox')).toBeEnabled()
    expect(screen.queryByLabelText('emailCode.label')).not.toBeInTheDocument()
  })

  it('permite continuar si falla la consulta de sesión después de confirmar el código', async () => {
    finishSignIn.mockRejectedValueOnce(new Error('Sin red'))
    const user = userEvent.setup()
    render(<SignupWizard />)
    await user.type(screen.getByRole('textbox'), 'prueba@example.org')
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByText('emailCode.send'))
    await user.type(await screen.findByLabelText('emailCode.label'), '012345')
    await user.click(screen.getByRole('button', { name: 'emailCode.verify' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('emailCode.sessionError')
    expect(screen.getByText('emailCode.changeEmail')).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'emailCode.continue' }))
    expect(finishSignIn).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(verifyEmailCode).toHaveBeenCalledTimes(1)
    expect(track.mock.calls.filter(([event]) => event === 'signup_account_verified')).toHaveLength(1)
  })

})
