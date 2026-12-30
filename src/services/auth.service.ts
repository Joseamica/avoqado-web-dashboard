import { separarSinPanel } from '@/lib/sinPanel'
import api from '@/api'
import { StaffRole, User, Venue } from '@/types'
import type { GoogleSignupIntent } from '@/lib/googleSignupIntent'

export interface LoginDto {
  email: string
  password: string
  venueId?: string
  rememberMe?: boolean
}

// Pending invitation returned when user has no active venues
export interface PendingInvitation {
  id: string
  token: string
  role: string
  venueId: string | null
  venueName: string | null
  organizationId: string
  organizationName: string
  expiresAt: string
}

export interface AuthResponse {
  user?: { organizationId?: string | null }
  message: string
  staff: {
    id: string
    email: string
    firstName: string
    lastName: string
    emailVerified: boolean
    photoUrl: string | null
    venues: {
      role: StaffRole
      venue: {
        id: string
        name: string
        slug: string
        logo: string | null
      }
    }[]
  }
  // Enterprise pattern: returned when user has no active venues but has pending invitations
  pendingInvitations?: PendingInvitation[]
  // Google OAuth only: true when this sign-in created the account from an invitation, meaning the
  // backend already marked that invitation ACCEPTED.
  isNewUser?: boolean
  // Google OAuth only: true SÓLO cuando esta entrada creó un negocio (el alta desde /signup). Es lo
  // que cuenta como conversión: `isNewUser` también es true al aceptar una invitación.
  businessCreated?: boolean
}

/**
 * A dónde entra el dueño de varias sucursales y qué negocios tiene; lo decide el SERVIDOR. Va en `user.businessPanel`: sin el
 * campo = no le toca (o SERVIDOR viejo); `null` = no se pudo leer; objeto = leído.
 */
export interface BusinessPanel {
  entry: { kind: 'ALL' } | { kind: 'ORGANIZATION'; organizationId: string } | null
  organizations: { id: string; name: string }[]
}

export interface AuthStatusResponse {
  authenticated: boolean
  user: User | null
  allVenues?: Venue[]
}

/**
 * Entrar y preguntar si hay sesión (`getAuthStatus`) nunca van al mismo tiempo: esa respuesta trae la sesión de antes, y puede borrar la
 * cookie recién puesta. Al entrar se corta la que iba en camino; la que se pide mientras tanto espera (hz:18da2479:D4).
 */
let entrando: Promise<unknown> = Promise.resolve()
let revisiones = new AbortController()
function alEntrar<T>(manda: () => Promise<T>): Promise<T> {
  revisiones.abort()
  revisiones = new AbortController()
  const respuesta = manda()
  entrando = respuesta.catch(() => {})
  return respuesta
}

export const login = async (credentials: { email: string; password: string; venueId?: string; purpose?: 'support-whatsapp' }) => {
  const response = await alEntrar(() => api.post('/api/v1/dashboard/auth/login', credentials))
  return response.data
}

export type EmailCodeIntent = 'signup' | 'login'

export interface EmailCodeSignIn {
  success: boolean
  businessCreated: boolean
  recoveredSignup?: boolean
  user?: { organizationId?: string | null }
  pendingInvitations?: PendingInvitation[]
}

export const requestEmailCode = async (email: string, intent: EmailCodeIntent, resendOf?: string): Promise<{ challengeId: string; reused?: boolean }> => {
  const response = await api.post<{ challengeId: string }>('/api/v1/dashboard/auth/email-code/request', { email, intent, resendOf }, { timeout: 15000, conCredencial: true })
  return response.data
}

export const verifyEmailCode = async (data: { email: string; challengeId: string; signupReceipt?: string; code: string; signup?: GoogleSignupIntent }): Promise<EmailCodeSignIn> => {
  const response = await alEntrar(() =>
    api.post<EmailCodeSignIn>('/api/v1/dashboard/auth/email-code/verify', data, { timeout: 15000, conCredencial: true }),
  )
  return response.data
}

export function emailCodeErrorKey(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response
  switch (response?.data?.code) {
    case 'TERMS_REQUIRED': return 'emailCode.termsChanged'
    case 'INVALID_CODE': return 'emailCode.invalid'
    case 'OTP_SEND_FAILED': return 'emailCode.sendError'
    case 'USE_PASSWORD': return 'emailCode.usePassword'
    case 'USE_SIGN_IN': return 'emailCode.useSignIn'
    case 'SIGN_UP_FIRST': return 'emailCode.signUpFirst'
    case 'DEMASIADOS_INTENTOS': return 'emailCode.tooManyAttempts'
    case 'DEMASIADOS_ENVIOS': return 'emailCode.tooManySends'
    default: return !response ? 'emailCode.connectionError' : response.status === 429 ? 'emailCode.rateLimit' : 'emailCode.error'
  }
}

/**
 * Cierra la sesión en el servidor.
 *
 * Con `allDevices` cierra TODAS las sesiones de la persona —dashboard, PAX,
 * Android, iOS— y no sólo la de este navegador, que es lo que se necesita
 * cuando el aparato ya no está en sus manos. El servidor contesta con lo que
 * REALMENTE pasó (`allDevices`), no con lo que se pidió: si la escritura falló
 * viene en `false` y la interfaz no debe prometer lo contrario.
 */
export const logout = async (allDevices = false): Promise<{ success?: boolean; allDevices?: boolean }> => {
  const response = await api.post('/api/v1/dashboard/auth/logout', allDevices ? { allDevices: true } : {})
  return response.data
}

export const AUTH_STATUS_QUERY_KEY = ['status'] as const

export const getAuthStatus = async (opciones?: { timeout?: number }): Promise<AuthStatusResponse> => {
  await entrando
  const response = await api.get<AuthStatusResponse>('/api/v1/dashboard/auth/status', { ...opciones, signal: revisiones.signal })
  return separarSinPanel(response.data)
}

export const switchVenue = async (newVenueId: string, opciones?: { timeout: number; deFondo?: boolean }) => {
  const response = await api.post('/api/v1/dashboard/auth/switch-venue', { venueId: newVenueId }, opciones)
  return response.data
}

// Google OAuth functions
/**
 * `invitationToken`: sólo desde /invite/:token. El SERVIDOR lo ata a ESTE intento de Google (junto a su `state`) y, si la
 * entrada acepta una invitación, acepta ésa y nunca otra viva del mismo correo (hz:77148fd2:D2).
 */
export const getGoogleAuthUrl = async (invitationToken?: string): Promise<{ authUrl: string }> => {
  const response = invitationToken
    ? await api.get('/api/v1/dashboard/auth/google/url', { params: { invitationToken } })
    : await api.get('/api/v1/dashboard/auth/google/url')
  return response.data
}

/**
 * `signup` SÓLO viaja cuando la persona venía de «Continuar con Google» en `/signup`: es lo que le
 * dice al servidor «crea mi negocio» (con la campaña del anuncio, los UTM y el consentimiento) en
 * vez de «inicia mi sesión». Sin él, un correo sin cuenta recibe el 403 de siempre.
 *
 * `state` es el que Google devolvió en la URL: el servidor sólo canjea el code si coincide con la cookie
 * que puso en ESTE navegador al dar la URL de Google (login CSRF, 27-sep).
 */
export const googleOAuthCallback = async (code: string, state: string | null, signup?: GoogleSignupIntent, purpose?: 'support-whatsapp'): Promise<AuthResponse> => {
  const response = await api.post('/api/v1/dashboard/auth/google/callback', {
    code,
    ...(state ? { state } : {}),
    ...(signup ? { signup } : {}),
    ...(purpose ? { purpose } : {}),
  })
  return response.data
}

export const checkGoogleInvitation = async (
  email: string,
): Promise<{
  hasInvitation: boolean
  venue?: {
    id: string
    name: string
    slug: string
  }
  role?: StaffRole
}> => {
  const response = await api.get(`/api/v1/dashboard/auth/google/check-invitation?email=${encodeURIComponent(email)}`)
  return response.data
}

// Google One Tap login
export const googleOneTapLogin = async (credential: string): Promise<AuthResponse> => {
  const response = await api.post('/api/v1/dashboard/auth/google/one-tap', { credential })
  return response.data
}

// Signup
export interface SignupDto {
  email: string
  password: string
  firstName?: string
  lastName?: string
  organizationName?: string
  wizardVersion?: number
  /** Versión de los documentos legales que la persona marcó (§4.1). Su presencia ES el consentimiento. */
  legalVersion?: string
  /** Código de la campaña del anuncio. Uno inválido lo descarta el servidor en silencio (§3.5). */
  launchCampaignCode?: string
  hybridOfferSlug?: string
  /** La clave de un plan oculto (`/signup?plan=`). Se guarda con la cuenta; una que no es clave la descarta el servidor en silencio. */
  ligaDelPlan?: string
  /** UTMs y click ids, con la misma lista permitida que la landing. */
  utm?: Record<string, string>
  /** Host del sitio de donde llegó (`avoqado.io`), sin protocolo ni ruta. */
  referrer?: string
}

export interface SignupResponse {
  success: boolean
  message: string
  staff: {
    id: string
    email: string
    firstName: string
    lastName: string
    organizationId: string
    photoUrl?: string | null
  }
  organization: {
    id: string
    name: string
  }
}

export const signup = async (data: SignupDto): Promise<SignupResponse> => {
  const response = await api.post('/api/v1/onboarding/signup', data)
  return response.data
}

// Password Reset
export interface RequestPasswordResetDto {
  email: string
}

export interface RequestPasswordResetResponse {
  success: boolean
  message: string
}

export interface ValidateResetTokenResponse {
  success: boolean
  valid: boolean
  email?: string
  /** true = la cuenta nunca ha tenido contrasena (alta desde la landing). La
   *  pantalla dice "Crea tu contrasena" en vez de "Restablecer contrasena".
   *  Opcional a proposito: un server viejo no lo manda y la pantalla cae al
   *  texto de siempre. */
  isNewAccount?: boolean
}

export interface ResetPasswordDto {
  token: string
  newPassword: string
}

export interface ResetPasswordResponse {
  success: boolean
  message: string
  /** Sólo para un prospecto de la landing: liga de entrada (`…/auth/entrar#boleto=…`) para entrar sin teclear. */
  entrarUrl?: string
}

export const requestPasswordReset = async (email: string): Promise<RequestPasswordResetResponse> => {
  const response = await api.post('/api/v1/dashboard/auth/request-reset', { email })
  return response.data
}

export const validateResetToken = async (token: string): Promise<ValidateResetTokenResponse> => {
  const response = await api.get(`/api/v1/dashboard/auth/validate-reset-token/${token}`)
  return response.data
}

export const resetPassword = async (token: string, newPassword: string): Promise<ResetPasswordResponse> => {
  const response = await api.post('/api/v1/dashboard/auth/reset-password', { token, newPassword })
  return response.data
}

/** Confirma el cambio de correo con el enlace que llegó al correo NUEVO (ruta pública). */
export const confirmEmailChange = async (token: string): Promise<{ success: boolean; message: string; email: string }> => {
  const response = await api.post('/api/v1/dashboard/auth/confirm-email-change', { token })
  return response.data
}

// Email Verification
export interface VerifyEmailDto {
  email: string
  verificationCode: string
}

export interface VerifyEmailResponse {
  emailVerified: boolean
  accessToken: string
  refreshToken: string
}

export const verifyEmail = async (data: VerifyEmailDto): Promise<VerifyEmailResponse> => {
  const response = await api.post('/api/v1/onboarding/verify-email', data)
  return response.data
}

/** Alta con código: canjea el boleto de un solo uso por la sesión (cookies). 410/404/429 → rechaza. */
export const entrarConBoleto = async (boleto: string): Promise<void> => {
  await api.post('/api/v1/dashboard/auth/entrar-con-boleto', { boleto })
}

// Service object for convenience
export const authService = {
  login,
  logout,
  getAuthStatus,
  switchVenue,
  getGoogleAuthUrl,
  googleOAuthCallback,
  checkGoogleInvitation,
  googleOneTapLogin,
  signup,
  requestPasswordReset,
  validateResetToken,
  resetPassword,
  verifyEmail,
}
