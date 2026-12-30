import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { CheckCircle, AlertCircle, Eye, EyeOff, Loader2, Check, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Icons } from '@/components/icons'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { aceptacionEnviada, olvidarAceptacion, recordarAceptacion } from '@/lib/pendingInvitation'
import { useSocket } from '@/context/SocketContext'
import { contrasenaNuevaZod, CONTRASENA_MIN } from '@/lib/contrasenaNueva'
import { EmailMismatchWarning } from './Auth/components/EmailMismatchWarning'
import { DirectAcceptInvitation } from './Auth/components/DirectAcceptInvitation'
import api, { guardados } from '@/api'
import { authService, type AuthStatusResponse } from '@/services/auth.service'
import type { SessionVenue } from '@/types'
import { descartarIntentoDeAltaGoogle } from '@/lib/googleSignupIntent'
import { PIN_DE_8_MOTIVO, motivoPinInvalido, soloDigitosDePin } from '@/utils/pin'

// Schema will be created inside the component to access t() function
// Un PIN de 8 números no sirve (la terminal lo usa para soporte): mismo motivo que da el SERVIDOR.
const validarPin = (t: any) => (pin: string, ctx: z.RefinementCtx) => {
  const motivo = motivoPinInvalido(pin, { formato: t('validation.pinFormat'), ocho: t('validation.pinOcho') })
  if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
}

const createAcceptInvitationSchema = (t: any, requirePin = false) =>
  z
    .object({
      firstName: z.string().min(1, t('validation.firstNameRequired')).max(50, t('validation.firstNameMax')),
      lastName: z.string().min(1, t('validation.lastNameRequired')).max(50, t('validation.lastNameMax')),
      password: contrasenaNuevaZod(t),
      confirmPassword: z.string(),
      pin: requirePin ? z.string().superRefine(validarPin(t)) : z.string().superRefine(validarPin(t)).optional().or(z.literal('')),
    })
    .refine(data => data.password === data.confirmPassword, {
      message: t('validation.passwordMatch'),
      path: ['confirmPassword'],
    })

type AcceptInvitationFormData = {
  firstName: string
  lastName: string
  password: string
  confirmPassword: string
  pin?: string
}

interface InvitationDetails {
  id: string
  email: string
  role: string
  roleDisplayName?: string // Custom role name from venue settings (if configured)
  organizationName: string
  venueName: string
  venueId?: string | null // Sin él, el SERVIDOR es de antes o la invitación es de todo el negocio
  inviterName: string
  expiresAt: string
  status: string
  firstName?: string | null
  lastName?: string | null
  // Multi-venue support fields
  userAlreadyHasPassword?: boolean // If true, skip password form (user already has account)
  existsInDifferentOrg?: boolean // If true, show "contact support" message
  requirePin?: boolean // If true, PIN is required (set by inviter)
}

/** Sin respuesta, o con un 502 de por medio, no se sabe si quedó. */
const sinSaber = (error: any) => !error.response || error.response.status >= 500

/**
 * Aceptar aguanta repetirse: a quien ya la aceptó, el SERVIDOR le contesta que sí (hz:dffff673:D3). Si no se sabe si quedó se manda
 * otra vez sola, y volver a tocar también entra. Con tope: si nunca contesta, no se queda en «Aceptando…».
 */
const enviarAceptacion = async (
  token: string,
  invitacion: InvitationDetails | null,
  datos: { password?: string; pin?: string | null },
  opciones: { conCredencial?: boolean } = {},
) => {
  // Lo que hará falta si la página pierde el hilo: ya aceptada tiene su PIN y, si puso contraseña, entra con ella.
  const conContrasena = !!datos.password || !!invitacion?.userAlreadyHasPassword
  const yaLaHabiaMandado = !!aceptacionEnviada(token)
  const olvidarEsteEnvio = recordarAceptacion(token, { ...invitacion, requirePin: false, userAlreadyHasPassword: conContrasena })
  const enviar = async (huboOtroSinRespuesta: boolean) => {
    try {
      return (await api.post(`/api/v1/invitations/${token}/accept`, datos, { ...opciones, timeout: 10_000 })).data
    } catch (error: any) {
      // ¿Ya no hay nada que retomar? Sí, si la rechazan a la primera. Tras un envío sin respuesta sólo lo prueban el 409 y el 410 (el
      // SERVIDOR los da con la invitación todavía pendiente) y el 404 con contraseña (no la aceptó ella). 401, 403 y 429 no lo dicen.
      const status = error.response?.status
      const noQuedo = !huboOtroSinRespuesta || status === 409 || status === 410 || (status === 404 && !!datos.password)
      if (!sinSaber(error) && noQuedo) olvidarEsteEnvio()
      throw error
    }
  }
  try {
    return await enviar(yaLaHabiaMandado)
  } catch (error) {
    if (!sinSaber(error)) throw error
    await new Promise(resolve => setTimeout(resolve, 1000))
    return enviar(true)
  }
}

/** Si no se sabe, se dice que revise su conexión, no que falló. */
const motivoDelRechazo = (error: any, t: any): string =>
  sinSaber(error) ? t('errors.loadError') : error.response.data?.message || error.response.data?.error || t('errors.acceptError')

export default function InviteAccept() {
  const { t } = useTranslation(['inviteAccept', 'common', 'auth'])
  const { token } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { reconectar } = useSocket()
  const queryClient = useQueryClient()
  const { isAuthenticated, user, loginWithGoogle, getVenueBasePath, getVenueDefaultPage } = useAuth()
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [invitationDetails, setInvitationDetails] = useState<InvitationDetails | null>(null)
  const [isLoadingInvitation, setIsLoadingInvitation] = useState(true)
  const [invitationError, setInvitationError] = useState<string | null>(null)
  const [invitationExpired, setInvitationExpired] = useState(false)
  // Sin red o con el servidor fallando no sabemos si la liga sirve: se dice así y se ofrece «Reintentar» (hz:84cb2a92:D1)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  // Esta pestaña ya la había mandado y la liga ya no se puede leer: se retoma (hz:dffff673:D3)
  const [retomada, setRetomada] = useState(false)
  // Su cuenta no tiene contraseña y se cerró su sesión: inventar una aquí no la comprueba, sólo entrar otra vez
  const [sesionPerdida, setSesionPerdida] = useState(false)
  // Si ya se fue de esta página, una respuesta tardía no la mueve de donde esté ni toca la sesión de quien siga
  const enPantalla = useRef(true)
  useEffect(() => {
    enPantalla.current = true
    return () => {
      enPantalla.current = false
    }
  }, [])
  // Sólo un camino termina la entrada: el de la contraseña o el que retoma solo
  const yaTermino = useRef(false)
  const [sessionStatus, setSessionStatus] = useState<{
    hasSession: boolean
    sessionEmail?: string
    emailMatches?: boolean
  }>({ hasSession: false })
  const [isProcessingAutoLogin, setIsProcessingAutoLogin] = useState(false)
  const [entradaPendiente, setEntradaPendiente] = useState<{ motivo: string; reintentar: () => void } | null>(null)

  // Una lectura que ya venía en camino no conoce la sucursal recién aceptada: se tira y se pide otra, con tope. Sin fetchQuery, como
  // EntrarConBoleto: si la primera lectura falló, AuthProvider cambiaría esta pantalla por la de carga y al volver la liga ya está usada.
  const fetchFreshAuthStatus = async () => {
    await queryClient.cancelQueries({ queryKey: ['status'] })
    const estado = await authService.getAuthStatus({ timeout: 10_000 })
    queryClient.setQueryData(['status'], estado)
    return estado
  }
  // En una computadora compartida puede seguir abierta la sesión de otra persona, y se entraba a la sucursal de ésa.
  const esLaInvitada = (estado?: AuthStatusResponse) =>
    !!estado?.user?.email && estado.user.email.toLowerCase() === invitationDetails?.email.toLowerCase()

  // Va directo a la que invitó: «/» abre el panel de quien ya es dueño de varias, la última sucursal usada o la de mayor puesto, y con
  // un alta propia a medias ganaba la vacía (hz:99e19f75:D5). Cuál es lo dice la invitación, y así se sabe aunque se pierda la respuesta
  // de aceptar. El SERVIDOR de antes no lo dice: se busca por su negocio, que viene en esa respuesta, y su nombre.
  const irALaSucursalQueInvito = async (estado: AuthStatusResponse, organizationId?: string | null) => {
    if (!enPantalla.current) return
    const { venueId, venueName } = invitationDetails ?? {}
    const laQueInvito = (v: SessionVenue) => (venueId ? v.id === venueId : v.organizationId === organizationId && v.name === venueName)
    // Su puesto se usa en la caja: ahí mismo se lo dice «Tu cuenta está activa», aunque tenga otra sucursal con panel (hz:e255fb63:D1).
    const deLaCaja = estado.user?.sinPanel?.find(laQueInvito)
    const venue = deLaCaja ?? (estado.user?.venues ?? []).find(laQueInvito)
    if (venue && !deLaCaja) {
      try {
        localStorage.setItem('avoqado_current_venue_slug', venue.slug)
      } catch {
        // Sin espacio en el navegador: sólo es la preferencia, la dirección ya dice a cuál entrar.
      }
      // Aceptar no cambia la sesión abierta: seguía en el otro negocio, o en ninguno, y «Menú», Google Calendar y los avisos en vivo
      // fallaban hasta volver a entrar. Si no se puede, entra igual: la invitación ya quedó aceptada (hz:99e19f75:D15).
      // `deFondo`: si justo ahí venció la sesión, no manda a iniciar sesión para volver a esta liga.
      await authService.switchVenue(venue.id, { timeout: 20_000, deFondo: true }).then(reconectar, () => {})
    }
    const destino = venue ? `${getVenueBasePath(venue)}/${getVenueDefaultPage(venue)}` : '/'
    setTimeout(() => {
      if (!enPantalla.current) return
      olvidarAceptacion(token!)
      navigate(destino, { replace: true })
    }, 1000)
  }

  const pinRequired = invitationDetails?.requirePin === true
  const pinRequiredRef = useRef(pinRequired)
  pinRequiredRef.current = pinRequired

  // Dynamic resolver that reads pinRequired from ref to always have latest value
  const dynamicResolver = useCallback(
    (data: any, context: any, options: any) => {
      const schema = createAcceptInvitationSchema(t, pinRequiredRef.current)
      return zodResolver(schema)(data, context, options)
    },
    [t],
  )

  const {
    register,
    handleSubmit,
    reset,
    watch,
    trigger,
    setError,
    formState: { errors, isValid },
  } = useForm<AcceptInvitationFormData>({
    resolver: dynamicResolver,
    mode: 'onChange',
    defaultValues: {
      firstName: '',
      lastName: '',
      password: '',
      confirmPassword: '',
      pin: '',
    },
  })

  // Re-validate when pinRequired changes (after invitation details load)
  useEffect(() => {
    if (invitationDetails) {
      trigger('pin')
    }
  }, [pinRequired, invitationDetails, trigger])

  const passwordValue = watch('password') || ''
  const allRequirementsMet = passwordValue.length >= CONTRASENA_MIN

  // Fetch invitation details
  useEffect(() => {
    if (!token) {
      setInvitationError(t('errors.invalidToken'))
      setIsLoadingInvitation(false)
      return
    }

    // Sólo la última lectura pinta: en desarrollo React la pide dos veces y una respuesta vieja pisaba a la nueva (Codex r1 #3)
    let vigente = true
    const fetchInvitationDetails = async () => {
      try {
        // Con tope: una conexión que nunca contesta acaba en «No pudimos abrir» con «Reintentar» (Codex r1 #1)
        const response = await api.get(`/api/v1/invitations/${token}`, { timeout: 20_000 })
        if (!vigente) return
        setInvitationDetails(response.data)
      } catch (error: any) {
        if (!vigente) return
        const enviada = error.response ? aceptacionEnviada<InvitationDetails>(token) : null
        if (enviada && [404, 410].includes(error.response.status)) {
          setRetomada(true)
          setInvitationDetails(enviada)
          return
        }
        // 400 = liga mal copiada (el código no tiene el formato): reintentar no la arregla (Codex r1 #2)
        if (error.response?.status === 404 || error.response?.status === 400) {
          setInvitationError(t('errors.notFound'))
        } else if (error.response?.status === 410) {
          // 410 = venció; usada, cancelada o inexistente llega como 404 (hz:f5c19a81:D2)
          setInvitationExpired(true)
          setInvitationError(t('errors.expired'))
        } else {
          setLoadFailed(true)
          setInvitationError(t('errors.loadError'))
        }
      } finally {
        if (vigente) setIsLoadingInvitation(false)
      }
    }

    fetchInvitationDetails()
    return () => {
      vigente = false
    }
  }, [token, t, loadAttempt])

  const retryLoadInvitation = () => {
    setLoadFailed(false)
    setInvitationExpired(false)
    setInvitationError(null)
    setIsLoadingInvitation(true)
    setLoadAttempt(n => n + 1)
  }

  // Pre-fill firstName and lastName if available from invitation
  useEffect(() => {
    if (invitationDetails && (invitationDetails.firstName || invitationDetails.lastName)) {
      reset({
        firstName: invitationDetails.firstName || '',
        lastName: invitationDetails.lastName || '',
        password: '',
        confirmPassword: '',
        pin: '',
      })
    }
  }, [invitationDetails, reset])

  // Check for existing session and compare emails (FAANG pattern)
  useEffect(() => {
    if (!invitationDetails) return

    const hasSession = isAuthenticated && !!user
    const sessionEmail = user?.email
    const invitationEmail = invitationDetails.email
    const emailMatches = sessionEmail === invitationEmail

    setSessionStatus({
      hasSession,
      sessionEmail,
      emailMatches,
    })
  }, [isAuthenticated, user, invitationDetails])

  // La invitación YA quedó aceptada: sólo falta abrir la sesión. Si no se puede (se cayó la red, cuenta bloqueada) lo dice y deja
  // reintentar SÓLO la entrada: aceptar otra vez contestaría «ya se usó» (hz:99e19f75:D7).
  const entrarTrasAceptar = async (password: string, organizationId?: string | null) => {
    if (!enPantalla.current) return
    yaTermino.current = true
    // Set flag to prevent showing DirectAcceptInvitation during auto-login
    setIsProcessingAutoLogin(true)
    setEntradaPendiente(null)

    try {
      let freshStatus = await fetchFreshAuthStatus()

      // Fallback: if backend accepted invitation but did not establish session, login explicitly
      if (!enPantalla.current) return
      if (!freshStatus?.authenticated || !esLaInvitada(freshStatus)) {
        await api.post(
          '/api/v1/dashboard/auth/login',
          { email: invitationDetails?.email, password },
          { conCredencial: true, timeout: 10_000 },
        )
        freshStatus = await fetchFreshAuthStatus()
      }

      if (!freshStatus?.authenticated || !freshStatus?.user) {
        throw new Error('Session was not established after accepting invitation')
      }

      // A quien ya tenía cuenta no se le creó ninguna: sólo se le sumó la sucursal.
      const yaTenia = invitationDetails?.userAlreadyHasPassword
      toast({
        title: t(yaTenia ? 'directAccept.successTitle' : 'success.title'),
        description: t(yaTenia ? 'directAccept.successDescription' : 'success.description'),
      })
      await irALaSucursalQueInvito(freshStatus, organizationId)
    } catch (loginError: any) {
      console.error('Auto-login failed:', loginError.message) // el error completo lleva la contraseña
      const { status, data } = loginError.response ?? {}
      setEntradaPendiente({
        motivo: (status < 500 && data?.message) || t('errors.loadError'),
        reintentar: () => entrarTrasAceptar(password, organizationId),
      })
    }
  }

  // Accept invitation mutation
  const acceptInvitationMutation = useMutation({
    mutationFn: async (data: AcceptInvitationFormData) => {
      const datos = { firstName: data.firstName, lastName: data.lastName, password: data.password, pin: data.pin || null }
      return enviarAceptacion(token!, invitationDetails, datos, { conCredencial: true })
    },
    onSuccess: (accepted, formData) => entrarTrasAceptar(formData.password, accepted?.user?.organizationId),
    onError: (error: any) => {
      setIsProcessingAutoLogin(false)
      const status = error.response?.status
      const errorMessage = motivoDelRechazo(error, t)

      // Show PIN errors inline on the field (409 = PIN conflict, 400 = PIN required)
      if ((status === 409 || status === 400) && errorMessage.toLowerCase().includes('pin')) {
        setError('pin', { type: 'server', message: errorMessage })
        return
      }

      toast({
        title: t('common:error'),
        description: errorMessage,
        variant: 'destructive',
      })
    },
  })

  const onSubmit = (data: AcceptInvitationFormData) => {
    acceptInvitationMutation.mutate(data)
  }

  // Handle logout and continue with correct email
  // FIXED: Navigate directly to invite page after logout (not to login page)
  // This is important because new users don't have an account yet - they need
  // to see the password creation form, not the login page
  const handleLogoutAndContinue = async () => {
    // Primero cerrarla de verdad: decía «Sesión cerrada» aunque no se pudiera, recargaba y volvía a salir este mismo aviso
    try {
      await api.post('/api/v1/dashboard/auth/logout', undefined, { timeout: 10_000 })
    } catch (error: any) {
      if (sinSaber(error)) {
        toast({ title: t('common:error'), description: t('errors.loadError'), variant: 'destructive' })
        return
      }
    }

    toast({
      title: t('emailMismatch.loggedOut'),
      description: t('emailMismatch.loggedOutDescription'),
    })

    // Clear auth state manually (same as logout() but without navigation)
    guardados.cerroSesion()
    localStorage.removeItem('authToken')
    localStorage.removeItem('refreshToken')
    localStorage.removeItem('user')
    localStorage.removeItem('avoqado_current_venue_slug')
    queryClient.clear()

    // Reload the current invite page - now as logged out user
    // This will show either:
    // - Password form (new user)
    // - "Login to accept" (existing user with password)
    window.location.reload()
  }

  // Accept the invitation using Google instead of inventing a password.
  //
  // The OAuth redirect leaves the app, so the invitation token is parked in sessionStorage first;
  // /auth/google/callback picks it up and comes back here. On return the session is live and the
  // account has no password, so the direct-accept branch takes over. This also covers the case the
  // backend can't help with on its own: someone who ALREADY has other venues gets no
  // `pendingInvitations` in the login response, and would otherwise land on the dashboard with the
  // invitation silently untouched.
  const handleGoogleAccept = async () => {
    if (!token) return
    try {
      setIsGoogleLoading(true)
      // Aceptar una invitación no es un alta: un intento de alta abandonado no puede viajar aquí (Codex ronda 7, P3).
      descartarIntentoDeAltaGoogle()
      // Con su código: el SERVIDOR acepta ESTA invitación y no otra viva de su correo (hz:77148fd2:D2).
      await loginWithGoogle(token)
    } catch {
      // Error is surfaced by AuthContext
    } finally {
      setIsGoogleLoading(false)
    }
  }

  // Handle direct acceptance for users already logged in with matching email
  const [isAcceptingDirectly, setIsAcceptingDirectly] = useState(false)
  const handleDirectAccept = async (pin?: string) => {
    if (!invitationDetails) return
    setIsAcceptingDirectly(true)

    try {
      // Logged-in user with no password (Google / PIN-only account): the invitation just gets
      // linked to the existing account. `pin` travels only when the inviter demanded one — the
      // backend rejects the accept outright if a requirePin invitation arrives without it.
      const aceptada = await enviarAceptacion(token!, invitationDetails, pin ? { pin } : {})

      // Note: No localStorage cleanup needed - we use URL-based state now (Stripe/GitHub pattern)

      // Su sucursal nueva viene aquí. Si no se puede leer, lo dice y volver a tocar entra: sin ella abría la que ya tenía.
      // Sin usuario, el SERVIDOR ya cerró esa sesión: se queda aquí, con la entrada con Google.
      const estado = await fetchFreshAuthStatus()
      if (!esLaInvitada(estado)) {
        setSesionPerdida(true)
        throw new Error('No se pudo leer la sesión después de aceptar')
      }

      toast({
        title: t('directAccept.successTitle'),
        description: t('directAccept.successDescription'),
      })

      await irALaSucursalQueInvito(estado, aceptada?.user?.organizationId)
    } catch (error: any) {
      let motivo = motivoDelRechazo(error, t)
      // Aquí la prueba es la sesión: si se perdió, el rechazo no dice nada de la invitación.
      if (!sinSaber(error)) {
        const noSirve = error.response.status === 404
        const estado = await fetchFreshAuthStatus().catch(() => null)
        if (estado && !esLaInvitada(estado)) {
          motivo = t('errors.sessionLost')
          setSesionPerdida(true)
        } else if (noSirve && !estado) motivo = t('errors.loadError')
        else if (noSirve) {
          olvidarAceptacion(token!)
          if (retomada) setInvitationError(t('errors.notFound'))
        }
      }
      setIsAcceptingDirectly(false)
      toast({
        title: t('common:error'),
        description: motivo,
        variant: 'destructive',
      })
    }
  }

  // Retomada y con su sesión abierta (volvió de iniciar sesión): termina sola, una vez.
  const terminarSola = retomada && sessionStatus.hasSession && !!sessionStatus.emailMatches
  useEffect(() => {
    if (!terminarSola || yaTermino.current) return
    yaTermino.current = true
    void handleDirectAccept()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una sola vez, al saber que la sesión es suya
  }, [terminarSola])

  if (isLoadingInvitation) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="flex items-center justify-center p-8">
            <Loader2 className="h-8 w-8 animate-spin" />
            <span className="ml-2">{t('loading')}</span>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (invitationError || !invitationDetails) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <AlertCircle className="h-6 w-6 text-red-600" />
            </div>
            <CardTitle>{t(invitationExpired ? 'expiredTitle' : loadFailed ? 'loadFailedTitle' : 'invalidTitle')}</CardTitle>
            <CardDescription>{invitationError}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {loadFailed && (
              <Button onClick={retryLoadInvitation} className="w-full">
                {t('retry')}
              </Button>
            )}
            <Button onClick={() => navigate('/login')} variant={loadFailed ? 'outline' : 'default'} className="w-full">
              {t('goToLogin')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (entradaPendiente) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle>{t(invitationDetails.userAlreadyHasPassword ? 'directAccept.successTitle' : 'success.title')}</CardTitle>
            <CardDescription>{entradaPendiente.motivo}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button onClick={entradaPendiente.reintentar} className="w-full">
              {t('retry')}
            </Button>
            <Button onClick={() => navigate('/login')} variant="outline" className="w-full">
              {t('goToLogin')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Show loading state during auto-login process
  if (isProcessingAutoLogin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center justify-center p-8 space-y-4">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">
              {t(invitationDetails.userAlreadyHasPassword ? 'directAccept.accepting' : 'creatingAccount')}
            </span>
          </CardContent>
        </Card>
      </div>
    )
  }

  // FAANG Pattern: Show email mismatch warning if logged in with different email
  if (sessionStatus.hasSession && !sessionStatus.emailMatches && sessionStatus.sessionEmail) {
    return (
      <EmailMismatchWarning
        sessionEmail={sessionStatus.sessionEmail}
        invitationEmail={invitationDetails.email}
        onLogout={handleLogoutAndContinue}
        onCancel={() => navigate('/')}
      />
    )
  }

  // Direct accept when the session already proves the identity and no password re-verification is
  // owed (account has no password at all — Google or PIN-only). A requirePin invitation stays on
  // this path and collects the PIN inline; sending it to the full form instead would demand a
  // password from someone who authenticated with Google and never had one.
  if (sessionStatus.hasSession && sessionStatus.emailMatches && (retomada || !invitationDetails.userAlreadyHasPassword)) {
    return (
      <DirectAcceptInvitation
        invitationDetails={invitationDetails}
        onAccept={handleDirectAccept}
        isAccepting={isAcceptingDirectly}
        requirePin={invitationDetails.requirePin === true}
        onSkip={() => navigate('/', { replace: true })}
      />
    )
  }

  // Si venció lo dice el SERVIDOR (410), al abrirla y al aceptar: con el reloj de aquí, quien la aceptó y perdió la respuesta justo antes
  // del vencimiento se quedaba sin el botón.

  // User exists in a different organization - they need to contact support
  if (invitationDetails.existsInDifferentOrg) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100">
              <AlertCircle className="h-6 w-6 text-amber-600" />
            </div>
            <CardTitle>{t('existsInDifferentOrg.title', 'Cuenta ya registrada')}</CardTitle>
            <CardDescription>
              {t(
                'existsInDifferentOrg.description',
                'Este email ya está registrado en otro negocio. Por favor, contacta a soporte si necesitas acceso a múltiples negocios.',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {t('emailLabel')}: <strong>{invitationDetails.email}</strong>
              </AlertDescription>
            </Alert>
            <Button onClick={() => navigate('/login')} className="w-full">
              {t('goToLogin')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  // La mandó con su sesión abierta y ya no la tiene: su cuenta no tiene contraseña que pedir ni que crear
  const sinContrasena = sesionPerdida || aceptacionEnviada<InvitationDetails>(token)?.userAlreadyHasPassword === false

  // Existing account with password: always ask for password verification
  // (even when already logged in) to match backend invitation acceptance rules.
  if (invitationDetails.userAlreadyHasPassword) {
    return (
      <ExistingUserPasswordVerification
        invitationDetails={invitationDetails}
        token={token!}
        onSuccess={entrarTrasAceptar}
        onSkip={sessionStatus.hasSession ? () => navigate('/', { replace: true }) : undefined}
        t={t}
      />
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background py-12 px-4 sm:px-6 lg:px-8">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-6 w-6 text-green-600" />
          </div>
          <CardTitle>{t('joinTitle')}</CardTitle>
          <CardDescription>
            {t('invitedTo')} <strong>{invitationDetails.organizationName}</strong>
            {invitationDetails.venueName && (
              <>
                {' '}
                {t('at')} <strong>{invitationDetails.venueName}</strong>
              </>
            )}{' '}
            {t('as')} <strong>{invitationDetails.roleDisplayName || invitationDetails.role}</strong>
          </CardDescription>
        </CardHeader>

        <CardContent>
          <Alert className="mb-4">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {t('emailLabel')}: <strong>{invitationDetails.email}</strong>
            </AlertDescription>
          </Alert>

          {/* Google first: an invited person may already have (or want) a Google account, and this
              page used to offer only "create a password" — including to people whose Avoqado
              account was created with Google and therefore has no password at all. */}
          <div className="space-y-4 mb-4">
            <Button
              variant="outline"
              className="w-full"
              type="button"
              size="lg"
              disabled={isGoogleLoading || acceptInvitationMutation.isPending}
              onClick={handleGoogleAccept}
            >
              {isGoogleLoading ? (
                <Icons.spinner className="mr-2 w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Icons.google className="mr-2 w-4 h-4" aria-hidden="true" />
              )}
              {t('continueWithGoogle')}
            </Button>

            {!sinContrasena && (
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="bg-background px-4 text-muted-foreground">{t('orCreatePassword')}</span>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" hidden={sinContrasena}>
            {/* Name Fields */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="firstName">{t('labels.firstName')} *</Label>
                  <Input
                    id="firstName"
                    placeholder={t('placeholders.firstName')}
                    autoComplete="given-name"
                    readOnly={!!invitationDetails?.firstName}
                    className={invitationDetails?.firstName ? 'bg-muted cursor-not-allowed' : ''}
                    {...register('firstName')}
                  />
                  {errors.firstName && <p className="text-sm text-red-600">{errors.firstName.message}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="lastName">{t('labels.lastName')} *</Label>
                  <Input
                    id="lastName"
                    placeholder={t('placeholders.lastName')}
                    autoComplete="family-name"
                    readOnly={!!invitationDetails?.lastName}
                    className={invitationDetails?.lastName ? 'bg-muted cursor-not-allowed' : ''}
                    {...register('lastName')}
                  />
                  {errors.lastName && <p className="text-sm text-red-600">{errors.lastName.message}</p>}
                </div>
              </div>
              {invitationDetails?.firstName && invitationDetails?.lastName && (
                <p className="text-xs text-muted-foreground">{t('nameEditNote')}</p>
              )}
            </div>

            {/* Password Fields */}
            <div className="space-y-2">
              <Label htmlFor="password">{t('labels.password')} *</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('placeholders.password')}
                  autoComplete="new-password"
                  className="pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && <p className="text-sm text-red-600">{errors.password.message}</p>}
              <div className="space-y-2 text-sm">
                <p className="font-medium text-foreground">{t('passwordRequirements.title')}</p>
                <div className="space-y-1">
                  <RequirementItem met={allRequirementsMet} text={t('passwordRequirements.minLength')} />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword">{t('labels.confirmPassword')} *</Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder={t('placeholders.confirmPassword')}
                  className="pr-10"
                  autoComplete="new-password"
                  {...register('confirmPassword')}
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.confirmPassword && <p className="text-sm text-red-600">{errors.confirmPassword.message}</p>}
            </div>

            {/* PIN Field */}
            <div className="space-y-2">
              <Label htmlFor="pin">{pinRequired ? t('labels.pinRequired', { defaultValue: 'PIN *' }) : t('labels.pin')}</Label>
              <Input
                id="pin"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={t('placeholders.pin')}
                autoComplete="off"
                {...register('pin', { setValueAs: soloDigitosDePin, onChange: e => (e.target.value = soloDigitosDePin(e.target.value)) })}
              />
              {errors.pin && <p className="text-sm text-red-600">{errors.pin.message}</p>}
              <p className="text-xs text-muted-foreground">
                {pinRequired
                  ? t('pinHelpRequired', {
                      defaultValue: 'El administrador requiere que crees un PIN para acceder a las terminales de cobro.',
                    })
                  : t('pinHelp')}
              </p>
            </div>

            <Button type="submit" disabled={!isValid || acceptInvitationMutation.isPending || !allRequirementsMet} className="w-full">
              {acceptInvitationMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  {t('creatingAccount')}
                </>
              ) : (
                t('acceptButton')
              )}
            </Button>
          </form>

          <div className="mt-4 text-center text-sm text-muted-foreground">
            <p>
              {t('termsText')}{' '}
              <Link to="/terms" className="underline underline-offset-4 hover:text-primary">
                {t('termsLink')}
              </Link>
            </p>
            <p className="mt-2">
              {t('haveAccount')}{' '}
              <button
                onClick={() => navigate(`/login?returnTo=${encodeURIComponent(`/invite/${token}`)}`)}
                className="text-blue-600 hover:text-blue-800 underline"
              >
                {t('loginHere')}
              </button>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

interface RequirementItemProps {
  met: boolean
  text: string
}

const RequirementItem = ({ met, text }: RequirementItemProps) => {
  return (
    <div className="flex items-center gap-2">
      {met ? <Check className="h-4 w-4 text-green-600 dark:text-green-400" /> : <X className="h-4 w-4 text-muted-foreground" />}
      <span className={met ? 'text-foreground' : 'text-muted-foreground'}>{text}</span>
    </div>
  )
}

// Component for existing users to verify password and accept invitation
// This avoids the login flow which blocks users without active venues
interface ExistingUserPasswordVerificationProps {
  invitationDetails: InvitationDetails
  token: string
  onSuccess: (password: string, organizationId?: string | null) => Promise<void>
  /** Con la sesión abierta: dejar la invitación pendiente y seguir a lo suyo (hz:99e19f75:D15). */
  onSkip?: () => void
  t: any
}

const ExistingUserPasswordVerification: React.FC<ExistingUserPasswordVerificationProps> = ({
  invitationDetails,
  token,
  onSuccess,
  onSkip,
  t,
}) => {
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pinError, setPinError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // PIN lives on StaffVenue (per venue), so an existing account still needs a
  // PIN for the NEW venue when the inviter required one
  const pinRequired = invitationDetails.requirePin === true
  const isPinValid = !pinRequired || motivoPinInvalido(pin) === null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setPinError(null)

    const motivoPin = pinRequired
      ? motivoPinInvalido(pin, {
          formato: t('validation.pinFormat', 'El PIN debe tener entre 4 y 10 dígitos'),
          ocho: t('validation.pinOcho', PIN_DE_8_MOTIVO),
        })
      : null
    if (motivoPin) {
      setPinError(motivoPin)
      return
    }

    setIsSubmitting(true)

    try {
      const aceptada = await enviarAceptacion(token, invitationDetails, { password, pin: pin || null }, { conCredencial: true })
      await onSuccess(password, aceptada?.user?.organizationId)
    } catch (err: any) {
      const status = err.response?.status
      const errorMessage = motivoDelRechazo(err, t)
      // Show PIN errors inline on the field (409 = PIN taken, 400 = PIN required/format)
      if ((status === 409 || status === 400) && errorMessage.toLowerCase().includes('pin')) {
        setPinError(errorMessage)
      } else {
        setError(errorMessage)
      }
      setIsSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-100">
            <CheckCircle className="h-6 w-6 text-blue-600" />
          </div>
          <CardTitle>{t('existingAccount.title', '¡Ya tienes cuenta!')}</CardTitle>
          <CardDescription>
            {t('existingAccount.verifyDescription', 'Ingresa tu contraseña para verificar tu identidad y unirte al nuevo venue.')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert className="bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800">
            <CheckCircle className="h-4 w-4 text-blue-600" />
            <AlertDescription>
              <p>
                {t('invitedTo', 'Has sido invitado a')} <strong>{invitationDetails.organizationName}</strong>
                {invitationDetails.venueName && (
                  <>
                    {' '}
                    {t('at', 'en')} <strong>{invitationDetails.venueName}</strong>
                  </>
                )}{' '}
                {t('as', 'como')} <strong>{invitationDetails.roleDisplayName || invitationDetails.role}</strong>
              </p>
              <p className="mt-1 break-all">
                {t('emailLabel')}: <strong>{invitationDetails.email}</strong>
              </p>
            </AlertDescription>
          </Alert>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <Label htmlFor="verify-password">{t('labels.password', 'Contraseña')}</Label>
                {/* En otra pestaña: aquí se queda la invitación, con lo que ya escribió (hz:99e19f75:D7) */}
                <Link to="/auth/forgot-password" target="_blank" className="text-sm underline-offset-4 hover:underline">
                  {t('auth:login.forgotPassword')}
                </Link>
              </div>
              <div className="relative">
                <Input
                  id="verify-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={t('placeholders.enterPassword', 'Ingresa tu contraseña')}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="pr-10"
                  autoComplete="current-password"
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {pinRequired && (
              <div className="space-y-2">
                <Label htmlFor="verify-pin">{t('labels.pinRequired', 'PIN *')}</Label>
                <Input
                  id="verify-pin"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder={t('placeholders.pin', '4-10 dígitos para acceso rápido')}
                  autoComplete="off"
                  value={pin}
                  onChange={e => {
                    setPin(soloDigitosDePin(e.target.value))
                    // El «PIN no disponible» era del PIN anterior: al cambiarlo se borra y se ve el aviso del nuevo.
                    setPinError(null)
                  }}
                  disabled={isSubmitting}
                />
                {/* El de 8 y el de más de 10 se explican en cuanto se escriben: el botón ya está apagado y sin esto no se sabía por qué */}
                {(pinError || pin.length === 8 || pin.length > 10) && (
                  <p className="text-sm text-red-600">
                    {pinError ??
                      motivoPinInvalido(pin, {
                        formato: t('validation.pinFormat', 'El PIN debe tener entre 4 y 10 dígitos'),
                        ocho: t('validation.pinOcho', PIN_DE_8_MOTIVO),
                      })}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {t('pinHelpRequired', 'El administrador requiere que crees un PIN para acceder a las terminales de cobro.')}
                </p>
              </div>
            )}

            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" disabled={!password || !isPinValid || isSubmitting} className="w-full">
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  {t('verifying', 'Verificando...')}
                </>
              ) : (
                t('existingAccount.acceptButton', 'Verificar y aceptar invitación')
              )}
            </Button>
            {onSkip && (
              <Button type="button" variant="ghost" onClick={onSkip} disabled={isSubmitting} className="w-full">
                {t('notNow')}
              </Button>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
