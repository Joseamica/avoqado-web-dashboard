/**
 * El regreso de Google cuando la persona venía de CREAR su cuenta (no de iniciar sesión).
 *
 * 🔴 Lo que se protege: el callback manda el intento guardado en `/signup` (campaña, UTM, versión
 * legal) — sin él la persona pierde su oferta —, registra la conversión con método `google` y la
 * lleva al asistente. Sin intento, el callback es el de siempre.
 */
import { StrictMode } from 'react'
import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const navigate = vi.fn()
const googleOAuthCallback = vi.fn()
const trackSignup = vi.fn()
const track = vi.fn()
vi.mock('@/lib/posthog', () => ({ track: (...args: unknown[]) => track(...args) }))
let params = new URLSearchParams('code=c-1&state=s-1')

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate, useSearchParams: () => [params] }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ refetchQueries: vi.fn().mockResolvedValue(undefined) }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/spinner', () => ({ LoadingScreen: () => <div /> }))
vi.mock('@/lib/gtag', () => ({ trackSignup: (...a: unknown[]) => trackSignup(...a) }))
vi.mock('@/services/auth.service', () => ({ googleOAuthCallback: (...a: unknown[]) => googleOAuthCallback(...a) }))

import GoogleOAuthCallback from '../GoogleOAuthCallback'
import { guardarIntentoDeAltaGoogle, GOOGLE_SIGNUP_INTENT_KEY, reiniciarCanjesParaPruebas } from '@/lib/googleSignupIntent'

let datos: Map<string, string>
beforeEach(() => {
  datos = new Map()
  Object.defineProperty(window, 'sessionStorage', {
    value: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
    writable: true,
    configurable: true,
  })
  navigate.mockReset()
  googleOAuthCallback.mockReset()
  trackSignup.mockReset()
  track.mockReset()
  toast.mockReset()
  params = new URLSearchParams('code=c-1&state=s-1')
  reiniciarCanjesParaPruebas()
})

describe('GoogleOAuthCallback — alta', () => {
  // hz:77148fd2:D2: qué invitación se acepta lo decide el SERVIDOR con la que ató al intento de Google; la vuelta no manda
  // ningún código (uno del navegador podría ser de otro intento) y sólo regresa a la invitación.
  it('🔴 desde una invitación: la vuelta no manda su código y regresa a ella', async () => {
    datos.set('avoqado_pending_invite_token', 'tok-a')
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/invite/tok-a', { replace: true }))
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-1', 's-1', undefined)
    expect(datos.has('avoqado_pending_invite_token')).toBe(false)
  })

  // hz:99e19f75:D8: regresa a esa pantalla (que dice si venció, si ya se usó o de qué correo es), no a /login.
  it('si la invitación abierta ya no es válida, la borra y no se queda para el siguiente login', async () => {
    datos.set('avoqado_pending_invite_token', 'tok-a')
    datos.set('avoqado_google_purchase_return', '/invite/tok-a')
    googleOAuthCallback.mockRejectedValue({
      response: { status: 403, data: { code: 'INVITACION_NO_VALIDA', message: 'Esta invitación ya no es válida' } },
    })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/invite/tok-a', { replace: true }))
    expect(datos.size).toBe(0)
  })

  it('returns a manager to the purchase order opened from the email', async () => {
    const path = '/venues/tienda-qa/inventory/purchase-orders/c123456789012345678901234'
    datos.set('avoqado_google_purchase_return', path)
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(path, { replace: true }))
    expect(datos.has('avoqado_google_purchase_return')).toBe(false)
  })

  // hz:e67a0fbc:D2: cualquier liga del panel (el correo de «Tu cobro falló» lleva a Plan y facturación), no sólo la orden de compra.
  describe('la liga a la que iba antes de «Continuar con Google»', () => {
    const liga = '/venues/tienda-qa/settings/billing/subscriptions?x=1#planes'

    it('🔴 al volver de Google cae en esa pantalla y la borra', async () => {
      datos.set('avoqado_google_purchase_return', liga)
      googleOAuthCallback.mockResolvedValue({ isNewUser: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith(liga, { replace: true }))
      expect(datos.has('avoqado_google_purchase_return')).toBe(false)
    })

    it('si Google falla, regresa a «Iniciar sesión» con la misma liga', async () => {
      datos.set('avoqado_google_purchase_return', liga)
      googleOAuthCallback.mockRejectedValue({ response: { status: 500 } })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent(liga)}`, { replace: true }))
    })

    it('si canceló en Google, también regresa con la liga', async () => {
      datos.set('avoqado_google_purchase_return', liga)
      params = new URLSearchParams('error=access_denied')
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent(liga)}`, { replace: true }))
    })

    it('una invitación pendiente gana sobre la liga', async () => {
      datos.set('avoqado_google_purchase_return', liga)
      datos.set('avoqado_pending_invite_token', 'tok-a')
      googleOAuthCallback.mockResolvedValue({ isNewUser: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/invite/tok-a', { replace: true }))
    })

    // hz:99e19f75:D7: «Inicia sesión aquí» de la invitación también guarda su liga.
    it('🔴 una invitación que Google ya dejó aceptada no se vuelve a abrir: diría «ya se usó»', async () => {
      datos.set('avoqado_google_purchase_return', '/invite/tok-a')
      googleOAuthCallback.mockResolvedValue({ isNewUser: true })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    })

    it('si la invitación pide PIN sigue pendiente: regresa a ella para terminar', async () => {
      datos.set('avoqado_google_purchase_return', '/invite/tok-a')
      googleOAuthCallback.mockResolvedValue({ isNewUser: true, pendingInvitations: [{ token: 'tok-a' }] })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/invite/tok-a', { replace: true }))
    })

    it('y quien ya tenía cuenta regresa a su invitación', async () => {
      datos.set('avoqado_google_purchase_return', '/invite/tok-a')
      googleOAuthCallback.mockResolvedValue({ isNewUser: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/invite/tok-a', { replace: true }))
    })

    it('el alta nueva va al asistente aunque hubiera una liga vieja', async () => {
      datos.set('avoqado_google_purchase_return', liga)
      guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
      googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: true })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/setup', { replace: true }))
    })

    it('🔴 una liga guardada a otra página no se sigue: va al inicio', async () => {
      datos.set('avoqado_google_purchase_return', '//otra-pagina.com/venues/x')
      googleOAuthCallback.mockResolvedValue({ isNewUser: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    })
  })

  it('returns a personal support login to its fixed page without recording a signup', async () => {
    datos.set('avoqado_support_google_intent', '1')
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/support/whatsapp', { replace: true }))
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-1', 's-1', undefined, 'support-whatsapp')
    expect(trackSignup).not.toHaveBeenCalled()
    expect(datos.has('avoqado_support_google_intent')).toBe(false)
  })
  it('clears a failed support intent and preserves the fixed return destination', async () => {
    datos.set('avoqado_support_google_intent', '1')
    googleOAuthCallback.mockRejectedValue({ response: { status: 403 } })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login?returnTo=%2Fsupport%2Fwhatsapp', { replace: true }))
    expect(datos.has('avoqado_support_google_intent')).toBe(false)
  })
  it('atribuye al mismo negocio el alta por Google que viene de un anuncio', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', utm: { utm_campaign: 'mx_registro_giros_t01', utm_content: 'salon_cita_v9' } })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: true, user: { organizationId: 'org_1' } })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(track).toHaveBeenCalledWith('signup_account_verified', expect.objectContaining({
      method: 'google', signup_version: 'email_code_v2', signup_ad: 'salon_cita_v9', signup_org_id: 'org_1',
    })))
  })

  it('🔴 manda el intento del alta, registra la conversión y lleva al asistente', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', launchCampaignCode: 'POS22MX', utm: { utm_source: 'google' }, referrer: 'avoqado.io' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: true })

    render(<GoogleOAuthCallback />)

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/setup', { replace: true }))
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-1', 's-1', {
      legalVersion: 'v1',
      launchCampaignCode: 'POS22MX',
      utm: { utm_source: 'google' },
      referrer: 'avoqado.io',
    })
    expect(trackSignup).toHaveBeenCalledWith('google', 'POS22MX')
    // se consumió: un inicio de sesión posterior no lo reutiliza
    expect(datos.has(GOOGLE_SIGNUP_INTENT_KEY)).toBe(false)
  })

  it('sin intento es el inicio de sesión de siempre: sólo el code, sin conversión', async () => {
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-1', 's-1', undefined)
    expect(trackSignup).not.toHaveBeenCalled()
  })

  it('🔴 con intento pero la cuenta nació de una INVITACIÓN: no es alta, no cuenta conversión ni va al asistente', async () => {
    // `isNewUser` también es true al aceptar una invitación. Antes eso bastaba para contar la
    // conversión del anuncio (Google y ChatGPT) y mandar al empleado a configurar un negocio ajeno.
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', launchCampaignCode: 'POS22MX' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    expect(trackSignup).not.toHaveBeenCalled()
  })

  it('un servidor que no manda `businessCreated` nunca se lee como alta', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(trackSignup).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalledWith('/setup', expect.anything())
  })

  it('con intento pero la cuenta YA existía: entra normal, sin contar una conversión falsa', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    expect(trackSignup).not.toHaveBeenCalled()
  })

  it.each([
    ['error=access_denied&state=private', 'cancelled'],
    ['state=private', 'missing_code'],
    ['code=private&state=private', 'callback'],
  ])('mide %s una sola vez sin compartir datos del proveedor', async (input, reason) => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', utm: { utm_campaign: 'mx_registro_giros_t01', utm_content: 'salon_cita_v9' } })
    params = new URLSearchParams(input)
    googleOAuthCallback.mockRejectedValue(new Error('private'))
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith('signup_error', expect.objectContaining({ method: 'google', signup_ad: 'salon_cita_v9', reason }))
    expect(JSON.stringify(track.mock.calls)).not.toContain('private')
    expect(trackSignup).not.toHaveBeenCalled()
  })

  it('un anuncio cancelado permite reintentar sin copiar la autorización en la URL', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', utm: { utm_campaign: 'mx_registro_giros_t01', utm_content: 'salon_cita_v9' } })
    params = new URLSearchParams('error=access_denied&state=private')
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/signup', { replace: true, state: { signupRetry: true } }))
    expect(trackSignup).not.toHaveBeenCalled()
  })

  it('si falla viniendo del alta, regresa al ALTA (no al login)', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
    googleOAuthCallback.mockRejectedValue(new Error('boom'))
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/signup', { replace: true }))
  })

  it('si la persona canceló en Google viniendo del alta, también regresa al alta', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
    params = new URLSearchParams('error=access_denied')
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/signup', { replace: true }))
    expect(googleOAuthCallback).not.toHaveBeenCalled()
  })
})

/**
 * 🔴 Encontrado en navegador real (24-sep): la pantalla llamaba al callback CUATRO veces con el mismo
 * code — StrictMode repite el efecto y además se re-ejecutaba al cambiar `t`/`toast`. La primera llevaba
 * el alta; las demás, sólo el code (el intento ya se había consumido) ⇒ en producción el code de Google,
 * que es de UN solo uso, fallaba en la segunda y disparaba el error encima del alta buena.
 */
describe('GoogleOAuthCallback — se procesa UNA vez', () => {
  it('🔴 montada como en la app (StrictMode), llama al servidor una sola vez y con el alta', async () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1', launchCampaignCode: 'POS22MX' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: true })
    render(
      <StrictMode>
        <GoogleOAuthCallback />
      </StrictMode>,
    )
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/setup', { replace: true }))
    await new Promise(r => setTimeout(r, 50))
    expect(googleOAuthCallback).toHaveBeenCalledTimes(1)
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-1', 's-1', { legalVersion: 'v1', launchCampaignCode: 'POS22MX' })
  })

  it('🔴 si la pantalla se MONTA dos veces (el enrutador la remonta al cargar la sesión), el code se canjea una vez', async () => {
    params = new URLSearchParams('code=c-remontada&state=s-1')
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
    googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: true })
    const primera = render(<GoogleOAuthCallback />)
    primera.unmount()
    render(<GoogleOAuthCallback />)
    await new Promise(r => setTimeout(r, 50))
    expect(googleOAuthCallback).toHaveBeenCalledTimes(1)
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-remontada', 's-1', { legalVersion: 'v1' })
  })

  it('un re-render con otra función de traducción no vuelve a canjear el code', async () => {
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    const { rerender } = render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    rerender(<GoogleOAuthCallback />)
    await new Promise(r => setTimeout(r, 50))
    expect(googleOAuthCallback).toHaveBeenCalledTimes(1)
  })

  describe('la cuenta YA existía (decisión del founder, 25-sep): entra a su cuenta y se le DICE', () => {
    const avisoDeCuentaExistente = () => toast.mock.calls.map(c => c[0]).find(a => a?.title === 'auth.google.existingAccountTitle')

    it('🔴 con intento de alta y cuenta vieja: entra, no cuenta conversión y ve el aviso con a quién escribir', async () => {
      guardarIntentoDeAltaGoogle({ legalVersion: 'v1', launchCampaignCode: 'POS22MX' })
      googleOAuthCallback.mockResolvedValue({ isNewUser: false, businessCreated: false })
      render(<GoogleOAuthCallback />)

      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
      expect(trackSignup).not.toHaveBeenCalled()
      const aviso = avisoDeCuentaExistente()
      expect(aviso).toBeDefined()
      expect(aviso.description).toBe('auth.google.existingAccountBody')
      // Se queda en pantalla el tiempo de leerlo y trae el botón para escribirnos.
      expect(aviso.duration).toBeGreaterThanOrEqual(15000)
      expect(aviso.action).toBeDefined()
    })

    it('un inicio de sesión normal (sin intento) no muestra el aviso', async () => {
      googleOAuthCallback.mockResolvedValue({ isNewUser: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalled())
      expect(avisoDeCuentaExistente()).toBeUndefined()
    })

    it('una cuenta que nace de una invitación tampoco (no existía antes)', async () => {
      guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })
      googleOAuthCallback.mockResolvedValue({ isNewUser: true, businessCreated: false })
      render(<GoogleOAuthCallback />)
      await waitFor(() => expect(navigate).toHaveBeenCalled())
      expect(avisoDeCuentaExistente()).toBeUndefined()
    })
  })
})

/**
 * 🔴 Login CSRF (27-sep): el servidor sólo canjea el code si el `state` que Google devolvió coincide con
 * la cookie de ESTE navegador. La pantalla tiene que reenviarlo, y si el servidor lo rechaza, decirlo en
 * claro: casi siempre es una liga que alguien más armó, o un intento viejo.
 */
describe('GoogleOAuthCallback — state de Google', () => {
  it('🔴 reenvía al servidor el state que Google devolvió en la URL', async () => {
    params = new URLSearchParams('code=c-state&state=state-de-google')
    googleOAuthCallback.mockResolvedValue({ isNewUser: false })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/', { replace: true }))
    expect(googleOAuthCallback).toHaveBeenCalledWith('c-state', 'state-de-google', undefined)
  })

  it('🔴 si el servidor rechaza el state, lo explica (no el error genérico) y regresa al login', async () => {
    params = new URLSearchParams('code=c-ajeno&state=state-ajeno')
    googleOAuthCallback.mockRejectedValue({
      response: { status: 403, data: { code: 'GOOGLE_OAUTH_STATE_INVALID', message: 'mensaje del servidor' } },
    })
    render(<GoogleOAuthCallback />)
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login', { replace: true }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'auth.google.stateInvalid' }))
  })
})
