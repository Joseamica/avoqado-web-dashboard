import { GOOGLE_RETURN_KEY, rutaDeRegresoDeGoogle } from '@/lib/googleSignupIntent'
/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import * as authService from '@/services/auth.service'
import * as liveDemoService from '@/services/liveDemo.service'
import { clearAllChatStorage } from '@/services/chatService'
import { LoadingScreen } from '@/components/spinner'
import { useToast } from '@/hooks/use-toast'
import { User, Venue, SessionVenue, StaffRole } from '@/types'
import { soloTieneSuAltaAMedias } from '@/lib/altaAMedias'
import { guardados } from '@/api'
import { PAGINAS_PUBLICAS } from '@/lib/paginasPublicas'
import { alPerderElPanel, sucursalSinPanel } from '@/lib/sinPanel'
import { identifyUser, resetUser } from '@/lib/posthog'
import { aceptacionEnviada, prepareInviteTokenForGoogle, resolvePostLoginRedirect } from '@/lib/pendingInvitation'
import { FEATURE_ROUTE_MAP } from '@/hooks/useWhiteLabelConfig'
import { destinoDelPanel, sucursalPorOmision } from '@/lib/destinoAlEntrar'
import { pageForOtherVenue } from '@/utils/pageForOtherVenue'

// Tipos y la Interfaz del Contexto
type LoginData = { email: string; password: string; venueSlug?: string }

type SignupData = {
  email: string
  password: string
  firstName?: string
  lastName?: string
  organizationName?: string
  wizardVersion?: number
  /** Versión legal aceptada + atribución del anuncio (§3.5). Opcionales: el alta no depende de ellas. */
  legalVersion?: string
  launchCampaignCode?: string
  hybridOfferSlug?: string
  ligaDelPlan?: string
  utm?: Record<string, string>
  /** Host del sitio de donde llegó (`avoqado.io`). */
  referrer?: string
}

interface AuthContextType {
  isAuthenticated: boolean
  user: User | null
  activeVenue: Venue | null
  isLoading: boolean
  /** Ya mandó su contraseña. `isLoading` también es «revisando si ya había sesión»: con ése, el formulario salía apagado sin que nadie lo tocara. */
  isSigningIn: boolean
  login: (data: LoginData) => void
  finishSignIn: (data?: { pendingInvitations?: authService.PendingInvitation[]; businessCreated?: boolean }) => Promise<boolean>
  signup: (data: SignupData) => Promise<void>
  /** `invitationToken`: sólo desde /invite/:token. Cualquier otro inicio con Google borra el que quedara guardado. */
  loginWithGoogle: (invitationToken?: string) => Promise<void>
  loginWithOneTap: (credential: string) => Promise<void>
  // `allDevices` cierra también las sesiones de los otros aparatos (ver authService.logout)
  logout: (returnTo?: string, options?: { allDevices?: boolean }) => void
  switchVenue: (newVenueSlug: string) => Promise<void> // Para cambiar de venue por slug
  authorizeVenue: (venueSlug: string) => boolean
  checkVenueAccess: (venueSlug: string) => boolean
  checkFeatureAccess: (featureCode: string) => boolean // VenueFeature (billing)
  checkModuleAccess: (moduleCode: string) => boolean // VenueModule (configurable modules like SERIALIZED_INVENTORY)
  getVenueBySlug: (slug: string) => Venue | null // Nueva función para obtener venue por slug
  getVenueBasePath: (venue: Venue | SessionVenue) => string // Returns /wl/venues/:slug or /venues/:slug based on WHITE_LABEL_DASHBOARD module
  getVenueDefaultPage: (venue: Venue | SessionVenue) => string // 'home', o la primera del menú en una marca blanca sin Inicio
  allVenues: Venue[]
  staffInfo: any | null
  loginError: string | null // Error message for login failures
  clearLoginError: () => void // Clear login error
}

export function selectAuthenticatedUser(statusData: authService.AuthStatusResponse | undefined): User | null {
  return statusData?.authenticated === true && statusData.user ? statusData.user : null
}

const ENTRAR = ['entrar']

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function hasVenueAccessForSlug(
  user: User | null,
  userRole: StaffRole | string | undefined,
  allVenues: Venue[],
  slugToCheck: string,
): boolean {
  if (!user || !slugToCheck) return false

  // SUPERADMIN is global, but still constrained to existing venues.
  // OWNER and other roles are constrained to venues returned by backend access scope.
  const accessibleVenues = userRole === StaffRole.SUPERADMIN ? allVenues : (user.venues ?? [])
  return accessibleVenues.some(venue => venue.slug === slugToCheck)
}

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider')
  }
  return context
}

// Componente Proveedor
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation(['auth', 'common'])
  const navigate = useNavigate()
  const location = useLocation()
  const { slug } = useParams<{ slug: string }>()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [activeVenue, setActiveVenue] = useState<Venue | null>(null)
  const [isLiveDemoInitializing, setIsLiveDemoInitializing] = useState(false)
  const [liveDemoError, setLiveDemoError] = useState<string | null>(null)
  const [loginError, setLoginError] = useState<string | null>(null)

  // Track if we've already attempted live demo auto-login (prevent retry loops)
  const hasAttemptedLiveDemoLogin = useRef(false)
  const retryCountRef = useRef(0)

  // FLASH FIX: Track logout in progress to prevent LoadingScreen flash
  // When logging out, queryClient.clear() causes isStatusLoading to become true momentarily
  // This ref prevents showing LoadingScreen during that transition
  const isLoggingOutRef = useRef(false)

  // OPTIMISTIC AUTH: Check if user was previously logged in
  // Since we use HTTP-only cookies (more secure), we can't check the actual token
  // Instead, we store a simple flag 'avoqado_session_hint' when user logs in
  // This is NOT a security measure - just a UX hint to skip loading screen on reload
  const sessionHintOnMount = typeof window !== 'undefined' ? localStorage.getItem('avoqado_session_hint') === 'true' : false
  const hasSessionHintOnMount = useRef(sessionHintOnMount)

  // Get auth status first
  // staleTime reduced from 5min to 1min to ensure KYC status changes reflect faster
  const { data: statusData, isLoading: isStatusLoading } = useQuery({
    queryKey: authService.AUTH_STATUS_QUERY_KEY,
    queryFn: () => authService.getAuthStatus(),
    staleTime: 1 * 60 * 1000, // 1 minute - faster sync for KYC/status changes
    retry: false,
    // /auth/entrar canjea un boleto y pone cookies nuevas: ahí el proveedor NUNCA consulta /status (ni al
    // montar ni por foco/reconexión), porque una respuesta tardía con la cookie vieja (401) borraría la nueva.
    // La página pide su propio status tras el canje y lo guarda con setQueryData.
    enabled: location.pathname !== '/auth/entrar',
    // `null`: el SERVIDOR no pudo leer sus negocios. En «Todos mis negocios» se vuelve a pedir hasta saberlo; afuera nadie lo espera.
    refetchInterval: query =>
      location.pathname.startsWith('/my-businesses') && query.state.data?.user?.businessPanel === null ? 30_000 : false,
  })

  // hz:e255fb63:D1: un 403 «sin panel» no saca a nadie por sí solo (puede llegar tarde, de otra sucursal): se vuelve a leer la sesión. Si lo
  // confirma, `ProtectedRoute` enseña «Tu cuenta está activa». Con descanso, para que muchas negadas a la vez no la pidan en bucle.
  const leyendoPanel = useRef(0)
  useEffect(
    () =>
      alPerderElPanel(async () => {
        if (Date.now() - leyendoPanel.current < 3_000) return
        leyendoPanel.current = Date.now()
        try {
          await queryClient.fetchQuery({ queryKey: ['status'], queryFn: () => authService.getAuthStatus(), staleTime: 0 })
        } catch {
          // Sin red: se queda como estaba; la siguiente petición negada vuelve a preguntar.
        }
      }),
    [queryClient],
  )

  const isAuthenticated = !!statusData?.authenticated
  const user = selectAuthenticatedUser(statusData)

  // PostHog: identify the logged-in user for product analytics + the onboarding funnel.
  // Only reset on an ACTUAL logout (had a user, now gone) — never on the initial
  // anonymous load, so a cross-subdomain distinct_id arriving from the marketing site
  // (avoqado.io) survives until signup/login, where identify() aliases those landing
  // events to this user. An unconditional reset here would orphan that journey.
  const hadIdentifiedUserRef = useRef(false)
  // ¿En esta página ya se abrió el panel con alguien adentro?
  const abrioElPanel = useRef(false)
  const enElPanel = !!user && !PAGINAS_PUBLICAS.test(location.pathname)
  useEffect(() => {
    if (enElPanel) abrioElPanel.current = true
  }, [enElPanel])
  useEffect(() => {
    if (user?.id) {
      identifyUser(user)
      hadIdentifiedUserRef.current = true
      isLoggingOutRef.current = false // ya entró alguien, aunque aquel cierre siga en camino
    } else if (hadIdentifiedUserRef.current) {
      resetUser()
      hadIdentifiedUserRef.current = false
      // La sesión terminó por fuera (otra pestaña, o venció): se recarga, como con un 401. Cambiar sólo de pantalla dejaba viva la de antes: un
      // lote mandaba el siguiente renglón y un «Guardando…» se quedaba pegado (hz:dffff673:D9). Una invitación o un registro que se abrieron
      // directo no se recargan: ahí no hay nada de antes, y se borraría lo escrito.
      if (abrioElPanel.current && statusData && !statusData.authenticated && !isLoggingOutRef.current) window.location.reload()
      abrioElPanel.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- identify only when the user id changes, not on every refetch
  }, [user?.id])

  // FAANG-style retry with exponential backoff
  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  const isRetryableError = (error: any): boolean => {
    const status = error.response?.status
    // Retry on 5xx server errors or network errors
    return !status || status >= 500
  }

  const attemptLiveDemoLogin = useCallback(async (): Promise<void> => {
    const MAX_RETRIES = 3
    const BASE_DELAY = 1000 // 1 second

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        retryCountRef.current = attempt
        await liveDemoService.liveDemoAutoLogin()

        // Success! Refetch auth status and clear errors
        // SECURITY: Use refetchQueries to ensure auth state is updated before navigation
        await queryClient.refetchQueries({ queryKey: ['status'] })
        setLiveDemoError(null)
        return
      } catch (error: any) {
        console.error(`Live demo auto-login attempt ${attempt + 1}/${MAX_RETRIES} failed:`, error)

        const status = error.response?.status

        // Non-retryable errors (4xx client errors)
        if (status && status >= 400 && status < 500) {
          if (status === 404) {
            setLiveDemoError('Demo service is temporarily unavailable. Please try again later.')
          } else {
            setLiveDemoError('Unable to initialize demo. Please refresh the page.')
          }
          return // Don't retry
        }

        // Last attempt failed
        if (attempt === MAX_RETRIES - 1) {
          setLiveDemoError('Failed to initialize demo after multiple attempts. Please refresh the page.')
          return
        }

        // Retryable error - wait with exponential backoff
        if (isRetryableError(error)) {
          const delay = BASE_DELAY * Math.pow(2, attempt) // 1s, 2s, 4s
          console.log(`Retrying in ${delay}ms...`)
          await sleep(delay)
        } else {
          // Unknown error - don't retry
          setLiveDemoError('An unexpected error occurred. Please refresh the page.')
          return
        }
      }
    }
  }, [queryClient])

  // Live Demo Auto-Login: Detect demo.dashboard.avoqado.io and auto-login with retry
  useEffect(() => {
    const initializeLiveDemo = async () => {
      // Only attempt auto-login ONCE per session (user can manually retry via refresh)
      if (liveDemoService.isLiveDemoEnvironment() && !isAuthenticated && !hasAttemptedLiveDemoLogin.current) {
        hasAttemptedLiveDemoLogin.current = true
        setIsLiveDemoInitializing(true)
        setLiveDemoError(null)

        try {
          await attemptLiveDemoLogin()
        } finally {
          setIsLiveDemoInitializing(false)
        }
      }
    }

    initializeLiveDemo()
  }, [isAuthenticated, attemptLiveDemoLogin])

  const userRole = useMemo(() => {
    // SUPERADMIN: Always system-wide, don't derive from venue
    if (user?.role === 'SUPERADMIN') return StaffRole.SUPERADMIN

    // Multi-tenant pattern: Get role from ACTIVE venue's StaffVenue entry
    // This is the correct approach for venue-specific permissions
    if (activeVenue && user?.venues) {
      const venueEntry = user.venues.find(v => v.id === activeVenue.id)
      if (venueEntry?.role) return venueEntry.role
    }

    // Fallback to global role (OWNER without specific venue, etc.)
    if (user?.role) return user.role

    // Last fallback: First venue's role (backwards compatibility)
    return user?.venues?.[0]?.role
  }, [user?.role, user?.venues, activeVenue])

  // IMPORTANT: Use user.venues for all users (backend already combines direct + OWNER org venues)
  // Only SUPERADMIN uses statusData.allVenues (all system venues)
  // This was a bug where OWNER users would see different venues based on current venue role
  const allVenues = useMemo<Venue[]>(
    () => ((user?.role === 'SUPERADMIN' ? statusData?.allVenues : user?.venues) ?? []) as Venue[],
    [user?.role, user?.venues, statusData?.allVenues],
  )

  // Función para obtener venue por slug
  const getVenueBySlug = useCallback(
    (slug: string): Venue | null => {
      return allVenues.find(venue => venue.slug === slug) || null
    },
    [allVenues],
  )

  // --- FUNCIÓN 'getVenueBasePath' ---
  // Returns /wl/venues/:slug if WHITE_LABEL_DASHBOARD module is enabled, otherwise /venues/:slug
  // This ensures venue switcher and login redirect to the correct dashboard
  const getVenueBasePath = useCallback((venue: Venue | SessionVenue): string => {
    // Check if venue has WHITE_LABEL_DASHBOARD module enabled
    if (venue?.modules) {
      const whiteLabelModule = venue.modules.find(m => m.module.code === 'WHITE_LABEL_DASHBOARD')
      if (whiteLabelModule?.enabled) {
        return `/wl/venues/${venue.slug}` // Consistent pattern: /wl/venues/:slug
      }
    }
    return `/venues/${venue.slug}`
  }, [])

  // Returns the default landing page for a venue.
  // For WL venues where AVOQADO_DASHBOARD (Home) is not enabled, picks the first navigation item.
  const getVenueDefaultPage = useCallback((venue: Venue | SessionVenue): string => {
    if (!venue?.modules) return 'home'
    const wlModule = venue.modules.find(m => m.module.code === 'WHITE_LABEL_DASHBOARD' && m.enabled)
    if (!wlModule?.config) return 'home'

    const config = wlModule.config as any
    const enabledFeatures: Array<{ code: string }> = config?.enabledFeatures ?? []
    const hasHome = enabledFeatures.some(f => f.code === 'AVOQADO_DASHBOARD')
    if (hasHome) return 'home'

    // Home is disabled — use the first navigation item's route
    const navItems: Array<{ featureCode?: string; order?: number }> = config?.navigation?.items ?? []
    if (navItems.length > 0) {
      const sorted = [...navItems].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const firstFeature = sorted[0]?.featureCode
      if (firstFeature && FEATURE_ROUTE_MAP[firstFeature]) {
        return FEATURE_ROUTE_MAP[firstFeature]
      }
    }

    return 'home'
  }, [])

  const entrando = useIsMutating({ mutationKey: ENTRAR }) > 0
  /** La entrada con contraseña encontró una invitación pendiente y ya navega hacia ella. */
  const vaASuInvitacion = useRef(false)

  // Efecto para sincronizar el venue activo y manejar redirecciones
  useEffect(() => {
    // Mientras entra con su contraseña, la sesión que hubiera quedado abierta no la lleva a ningún lado: puede ser de otra persona.
    if (isStatusLoading || entrando || !isAuthenticated || !user) return
    if (location.pathname === '/support/whatsapp' || (location.pathname === '/auth/google/callback' && sessionStorage.getItem('avoqado_support_google_intent') === '1')) return
    // La invitación decide sola qué enseña con cada sesión: nadie sale de ella al alta, a /venues/new ni a su panel (hz:99e19f75:D5).
    if (location.pathname.startsWith('/invite/')) {
      vaASuInvitacion.current = false
      return
    }
    // La entrada ya la mandó a su invitación; mientras esa pantalla se descarga, la ruta sigue siendo /login.
    if (vaASuInvitacion.current && location.pathname === '/login') return

    const userVenues = user.venues || []
    const isSuperAdmin = user.role === 'SUPERADMIN'
    const accessibleVenues = isSuperAdmin ? allVenues : userVenues
    const stillOnboarding = soloTieneSuAltaAMedias(user as any)

    // PRIORITY 1: URL-based returnTo parameter (Stripe/GitHub pattern)
    // This is the industry-standard way to preserve navigation state across login
    // Example: /login?returnTo=/invite/abc123 → after login → redirect to /invite/abc123
    const searchParams = new URLSearchParams(location.search)
    const returnTo = searchParams.get('returnTo')
    if (returnTo && location.pathname === '/login') {
      // Validate returnTo is a safe internal path (security: prevent open redirect)
      if (returnTo.startsWith('/') && !returnTo.startsWith('//')) {
        navigate(returnTo, { replace: true })
        return
      }
    }

    // «Tu cuenta está activa» la enseña `ProtectedRoute` en la dirección de la sucursal, y ahí se queda: ni al alta ni a otra sin que lo pida.
    const cerrada = sucursalSinPanel(user, location.pathname)
    if (cerrada) {
      if (activeVenue) setActiveVenue(null) // si no, los avisos en vivo seguirían tocando la puerta de la que se cerró
      if (location.pathname === '/login' || location.pathname === '/') navigate(`${getVenueBasePath(cerrada)}/home`, { replace: true })
      return
    }

    // World-Class Pattern (Stripe/Shopify): OWNER who hasn't finished onboarding →
    // redirect to the wizard. Triggers when they have no venues OR when onboarding
    // is explicitly incomplete (provisional venue exists but org.onboardingCompletedAt
    // is still null). Without the second condition, a mid-onboarding OWNER with a
    // provisional venue would fall through to the dashboard-redirect branch below.
    if ((userVenues.length === 0 || stillOnboarding) && userRole === StaffRole.OWNER) {
      // Don't redirect if already on onboarding, setup, signup, or auth routes
      const isOnOnboardingRoute = location.pathname.startsWith('/onboarding')
      const isOnSetupRoute = location.pathname.startsWith('/setup')
      const isOnAuthRoute = location.pathname.startsWith('/auth/')
      const isOnSignupRoute = location.pathname === '/signup'

      if (!isOnOnboardingRoute && !isOnSetupRoute && !isOnAuthRoute && !isOnSignupRoute) {
        // V2 wizard users go to /setup, legacy users go to /onboarding
        const wizardDest = (user as any).wizardVersion === 2 ? '/setup' : '/onboarding'
        navigate(wizardDest, { replace: true })
      }
      return
    }

    // SUPERADMIN users should have access to all venues and superadmin routes
    if (accessibleVenues.length > 0 || isSuperAdmin) {
      const defaultVenue = sucursalPorOmision<Venue | SessionVenue>(accessibleVenues, localStorage.getItem('avoqado_current_venue_slug'))

      // Redirigir desde rutas base (unless SUPERADMIN going to /superadmin)
      if (location.pathname === '/' || location.pathname === '/login') {
        // «/» también es a donde regresa quien ya tiene una sucursal abierta (guardar en el menú, una pantalla negada): vuelve a ésa.
        const abierta = location.pathname === '/' ? accessibleVenues.find(v => v.id === activeVenue?.id) : undefined
        const elPanel = abierta ? null : destinoDelPanel(user)
        if (isSuperAdmin) {
          navigate('/superadmin', { replace: true })
        } else if (elPanel) {
          navigate(elPanel, { replace: true })
        } else {
          // Use getVenueBasePath to redirect to /wl/venues/:slug if WHITE_LABEL_DASHBOARD is enabled
          const venue = abierta ?? defaultVenue!
          navigate(`${getVenueBasePath(venue)}/${getVenueDefaultPage(venue)}`, { replace: true })
        }
        return
      }

      // Si hay venueSlug en la URL, buscar el venue correspondiente
      if (slug) {
        const venueFromSlug = accessibleVenues.find((v: any) => v.slug === slug)

        if (venueFromSlug) {
          // Si encontramos el venue y no es el activo, actualizarlo
          if (activeVenue?.id !== venueFromSlug.id) {
            setActiveVenue(venueFromSlug as Venue)
          }
        } else {
          // Si el slug no corresponde a ningún venue accesible, redirigir al default.
          // SUPERADMIN sin venues visibles regresa al dashboard global.
          if (defaultVenue) {
            const basePath = getVenueBasePath(defaultVenue)
            const defaultPage = getVenueDefaultPage(defaultVenue)
            navigate(`${basePath}/${defaultPage}`, { replace: true })
          } else if (isSuperAdmin) {
            navigate('/superadmin', { replace: true })
          }
        }
      } else if (!slug && activeVenue) {
        // Si no hay slug en la URL pero hay venue activo, usar el activo para la navegación
        const currentPath = location.pathname
        // Don't redirect if user is on superadmin, admin, organization, or white-label routes
        const isOnAdminRoute = currentPath.startsWith('/superadmin') || currentPath.startsWith('/admin')
        const isOnOrgRoute = currentPath.startsWith('/organizations')
        const isOnWhiteLabelRoute = currentPath.startsWith('/wl/')
        const isOnDashboardResolverRoute = currentPath === '/go' || currentPath.startsWith('/go/')
        const isOnMyBusinessesRoute = currentPath.startsWith('/my-businesses')
        // Don't redirect away from the setup wizard. A user mid-onboarding can
        // now have a PROVISIONAL venue (status=ONBOARDING, created lazily so
        // Steps 8/9 — payment providers + buy TPV — have a real venueId). That
        // venue makes `accessibleVenues.length > 0`, but the user hasn't
        // finished onboarding yet, so they must stay on /setup until they click
        // "Terminar onboarding" (which navigates to '/' explicitly). Without
        // this guard, refreshing /setup would bounce them into the half-built
        // venue's dashboard. (/onboarding is the deprecated legacy wizard route,
        // kept here for safety.)
        const isOnSetupRoute = currentPath.startsWith('/setup') || currentPath.startsWith('/onboarding')
        if (
          !currentPath.includes('/venues/') &&
          !isOnAdminRoute &&
          !isOnOrgRoute &&
          !isOnWhiteLabelRoute &&
          !isOnDashboardResolverRoute &&
          !isOnMyBusinessesRoute &&
          !isOnSetupRoute
        ) {
          const basePath = getVenueBasePath(activeVenue)
          const defaultPage = getVenueDefaultPage(activeVenue)
          navigate(`${basePath}/${defaultPage}`, { replace: true })
        }
      }
    } else if (userRole !== StaffRole.OWNER && location.pathname !== '/venues/new') {
      // Don't redirect if user is on signup, onboarding, setup, or auth flows (verification, etc.)
      const isOnSignupRoute = location.pathname.startsWith('/signup')
      const isOnOnboardingRoute = location.pathname.startsWith('/onboarding')
      const isOnSetupRoute = location.pathname.startsWith('/setup')
      const isOnAuthRoute = location.pathname.startsWith('/auth/')
      if (!isOnSignupRoute && !isOnOnboardingRoute && !isOnSetupRoute && !isOnAuthRoute) {
        navigate('/venues/new', { replace: true })
      }
    }
  }, [
    slug,
    user,
    isAuthenticated,
    isStatusLoading,
    entrando,
    location.pathname,
    location.search,
    navigate,
    activeVenue?.id,
    getVenueBySlug,
    getVenueBasePath,
    getVenueDefaultPage,
    activeVenue,
    allVenues,
    userRole,
  ])

  // --- MUTACIONES ---
  const finishSignIn = async (data?: { pendingInvitations?: authService.PendingInvitation[]; businessCreated?: boolean }): Promise<boolean> => {
    // If status started while checking the inbox, its response can predate the cookie from verification.
    if (data?.businessCreated !== undefined) await queryClient.cancelQueries({ queryKey: ['status'], exact: true })
    console.log('[AUTH] ✅ Login successful - showing toast')

    // Enterprise pattern: Handle users with no active venues but pending invitations
    // Instead of blocking login, we allow them to login and redirect to accept the invitation
    // Si venía de una invitación que abrió (returnTo), gana ésa: abajo se respeta, igual que con Google.
    const abrioOtra = new URLSearchParams(location.search).get('returnTo')?.startsWith('/invite/')
    if (data?.pendingInvitations && data.pendingInvitations.length > 0 && !abrioOtra && !data.businessCreated) {
      console.log('[AUTH] 🎫 User has pending invitations, redirecting to accept first one')
      const firstInvitation = data.pendingInvitations[0]
      vaASuInvitacion.current = true

      // Show informative toast about the invitation
      toast({
        title: t('toast.pending_invitation_title'),
        description: t('toast.pending_invitation_desc', { org: firstInvitation.organizationName }),
      })

      // Ensure auth state is synchronized before opening invitation flow
      try {
        const status = await queryClient.fetchQuery({
          queryKey: ['status'],
          queryFn: () => authService.getAuthStatus(),
          staleTime: 0,
        })
        if (!status.authenticated) {
          vaASuInvitacion.current = false
          return false
        }
      } catch (error) {
        vaASuInvitacion.current = false
        throw error
      }

      // Optimistic auth hint for smoother reloads after invitation acceptance
      try {
        localStorage.setItem('avoqado_session_hint', 'true')
      } catch {
        // The session is already in the browser cookie.
      }

      // Redirect to invitation acceptance page
      navigate(`/invite/${firstInvitation.token}`, { replace: true })
      setLoginError(null)
      return true
    }

    console.log('[AUTH] 🔄 Fetching fresh auth status...')
    // CRITICAL FIX: Use fetchQuery instead of refetchQueries
    // In TanStack Query v5, refetchQueries returns Promise<void>, NOT the data
    // fetchQuery directly returns the data, guaranteeing we have fresh data for redirect
    const freshStatus = await queryClient.fetchQuery({
      queryKey: ['status'],
      queryFn: () => authService.getAuthStatus(),
      staleTime: 0, // Force fresh fetch, ignore any cached data
    })
    console.log('[AUTH] ✅ Fresh auth status received:', { authenticated: freshStatus?.authenticated, hasUser: !!freshStatus?.user })
    const freshUser = selectAuthenticatedUser(freshStatus)

    if (freshUser) {
      console.log('[AUTH] 🚀 Executing explicit redirect after login')

      // OPTIMISTIC AUTH: Set session hint for future page reloads
      // This is NOT a security measure - just a UX hint to skip loading screen
      try {
        localStorage.setItem('avoqado_session_hint', 'true')
      } catch {
        // The session is already in the browser cookie.
      }

      // 1. Check returnTo parameter first (Stripe/GitHub pattern)
      const searchParams = new URLSearchParams(location.search)
      const returnTo = searchParams.get('returnTo')
      if (data?.businessCreated) {
        navigate('/setup', { replace: true })
        setLoginError(null)
        return true
      }

      if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')) {
        console.log('[AUTH] ↩️ Redirecting to returnTo:', returnTo)
        toast({ title: t('toast.login_success') })
        navigate(returnTo, { replace: true })
        setLoginError(null)
        return true
      }

      // 2. SUPERADMIN → /superadmin
      if (freshUser.role === 'SUPERADMIN') {
        console.log('[AUTH] 👑 SUPERADMIN redirect to /superadmin')
        toast({ title: t('toast.login_success') })
        navigate('/superadmin', { replace: true })
        setLoginError(null)
        return true
      }

      const cerrada = sucursalSinPanel(freshUser, '/')
      if (cerrada) {
        navigate(`${getVenueBasePath(cerrada)}/home`, { replace: true })
        setLoginError(null)
        return true
      }

      const userVenues = freshUser.venues || []
      const stillOnboarding = soloTieneSuAltaAMedias(freshUser as any)

      // 3. OWNER who hasn't finished onboarding → /setup (v2) or /onboarding (legacy)
      if (userVenues.length === 0 || stillOnboarding) {
        const wizardDest = freshUser.wizardVersion === 2 ? '/setup' : '/onboarding'
        console.log(`[AUTH] 🆕 Onboarding incomplete, redirect to ${wizardDest}`)
        toast({ title: t('toast.login_success') })
        navigate(wizardDest, { replace: true })
        setLoginError(null)
        return true
      }

      // 4. Dueño de varias sucursales → su panel
      const elPanel = destinoDelPanel(freshUser)
      if (elPanel) {
        toast({ title: t('toast.login_success') })
        navigate(elPanel, { replace: true })
        setLoginError(null)
        return true
      }

      // 5. Normal user with venues → last accessed venue, or the one with the highest role (Stripe/Shopify pattern)
      const defaultVenue = sucursalPorOmision(userVenues, localStorage.getItem('avoqado_current_venue_slug'))!
      const basePath = getVenueBasePath(defaultVenue)
      const defaultPage = getVenueDefaultPage(defaultVenue)
      console.log('[AUTH] 🏠 Redirect to smart venue:', defaultVenue.slug, `${basePath}/${defaultPage}`)
      toast({ title: t('toast.login_success') })
      navigate(`${basePath}/${defaultPage}`, { replace: true })
      setLoginError(null)
      return true
    }

    // Fallback: Si freshUser es null, el useEffect manejará el redirect
    console.log('[AUTH] ⚠️ freshUser is null, falling back to useEffect')
    setLoginError(null)
    return false
  }

  const loginMutation = useMutation({
    mutationKey: ENTRAR,
    mutationFn: async (credentials: LoginData) => {
      // Primero termina la revisión de la sesión de antes: su respuesta puede traer «borra la sesión» y, si llegara después, sacaría a quien
      // acaba de entrar (hz:18da2479:D2).
      await queryClient.getQueryCache().find({ queryKey: ['status'], exact: true })?.promise?.catch(() => {})
      return authService.login({
        ...credentials,
        ...(new URLSearchParams(location.search).get('returnTo') === '/support/whatsapp' ? { purpose: 'support-whatsapp' as const } : {}),
      })
    },
    onSuccess: async data => {
      await finishSignIn(data)
    },
    onError: (error: any, variables) => {
      // FAANG Pattern: Detect network errors first (server down, no internet)
      const isNetworkError =
        !error.response &&
        (error.code === 'ERR_NETWORK' ||
          error.code === 'ECONNREFUSED' ||
          error.message?.includes('Network Error') ||
          error.message?.includes('ERR_CONNECTION_REFUSED'))

      if (isNetworkError) {
        setLoginError(t('common:errors.serverUnavailable'))
        return
      }

      const errorMessage = error.response?.data?.message || ''
      const errorCode = error.response?.data?.code // World-Class: Stripe/GitHub pattern
      const statusCode = error.response?.status

      // FAANG Pattern: Detect email not verified and redirect to verification page
      if (
        statusCode === 403 &&
        (errorMessage.includes('verify') || errorMessage.includes('not verified') || errorMessage.includes('verification required'))
      ) {
        toast({
          title: t('toast.email_not_verified_title'),
          description: t('toast.email_not_verified_desc'),
          variant: 'destructive',
        })
        // Redirect to email verification page with email pre-filled
        navigate(`/auth/verify-email?email=${encodeURIComponent(variables.email)}`)
        return
      }

      // World-Class Pattern: Use error codes for detection (Stripe/GitHub)
      // This is language-agnostic and more reliable than string matching
      if (errorCode === 'NO_VENUE_ACCESS') {
        setLoginError(t('toast.no_venue_access_desc'))
        return
      }

      // Account locked errors should show the backend message (includes time remaining)
      if (statusCode === 403 && errorMessage.includes('locked')) {
        setLoginError(errorMessage)
        return
      }

      // Handle validation errors - clean up technical message format
      // Backend returns: "Validation failed: body.email: Email inválido."
      // We want to show: "Email inválido" (just the user-friendly part)
      if (errorMessage.includes('Validation failed:')) {
        // Extract the user-friendly message after the field path
        // Format: "Validation failed: body.fieldName: User friendly message"
        const cleanedMessage = errorMessage
          .replace(/Validation failed:\s*/i, '') // Remove "Validation failed: "
          .replace(/body\.\w+:\s*/g, '') // Remove "body.fieldName: "
          .replace(/query\.\w+:\s*/g, '') // Remove "query.fieldName: "
          .replace(/params\.\w+:\s*/g, '') // Remove "params.fieldName: "
          .trim()
        setLoginError(cleanedMessage || t('toast.login_error_desc'))
        return
      }

      // Generic authentication error (invalid credentials, etc.)
      // Use backend message if available, fallback to generic translated message
      setLoginError(errorMessage || t('toast.login_error_desc'))
    },
  })

  const signupMutation = useMutation({
    mutationFn: (signupData: SignupData) => authService.signup(signupData),
    onSuccess: () => {
      // Do NOT show toast here - user will be navigated immediately to verification page
      // The verification page already has clear instructions about checking email
      // Do NOT invalidate queries here - causes navigation conflicts
      // SignupForm will navigate to /auth/verify-email immediately
      // That page will fetch status when it mounts
    },
    onError: (error: any) => {
      // FAANG Pattern: Detect network errors first (server down, no internet)
      const isNetworkError =
        !error.response &&
        (error.code === 'ERR_NETWORK' ||
          error.code === 'ECONNREFUSED' ||
          error.message?.includes('Network Error') ||
          error.message?.includes('ERR_CONNECTION_REFUSED'))

      if (isNetworkError) {
        toast({
          title: t('toast.signup_error_title'),
          variant: 'destructive',
          description: t('common:errors.serverUnavailable'),
        })
        return
      }

      const backendMessage = error.response?.data?.message || ''

      // Use frontend translation for "Email already registered" message
      let errorMessage = backendMessage
      if (backendMessage.includes('Email already registered') || backendMessage.includes('already registered')) {
        errorMessage = t('toast.email_already_registered')
      } else if (!backendMessage) {
        errorMessage = t('toast.signup_error_desc')
      }

      toast({
        title: t('toast.signup_error_title'),
        variant: 'destructive',
        description: errorMessage,
      })
    },
  })

  // FAANG Pattern: Optimistic Logout
  // Order is CRITICAL to prevent UI flash AND unnecessary 401 errors:
  // 1. Set auth state to unauthenticated IMMEDIATELY (stops all auth-dependent renders)
  // 2. Clear local state
  // 3. Cancel in-flight queries
  // 4. Clear query cache
  // 5. Remove localStorage/sessionStorage
  // 6. Navigate to login
  // 7. Server logout (background, non-blocking)
  const logout = useCallback(
    async (returnTo?: string, options?: { allDevices?: boolean }) => {
      console.log('[AUTH] 🚪 Step 0: Logout initiated', { returnTo, currentPath: location.pathname })

      // "Cerrar sesión en TODOS mis dispositivos" va ANTES de desmontar nada, y
      // se espera: es lo único que permite decir la verdad en el aviso. Si se
      // dejara al paso 10 (en segundo plano, después del toast) prometeríamos
      // que los otros aparatos quedaron fuera sin saber si el servidor pudo.
      let revokedEverywhere = false
      if (options?.allDevices) {
        try {
          const result = await authService.logout(true)
          revokedEverywhere = result?.allDevices === true
        } catch (error) {
          console.warn('[AUTH] 🚪 Revoke-all failed; el cierre local sigue:', error)
        }
      }

      // Lo que se estaba guardando se olvida aquí y no al tocar: mientras se cierra en todos los aparatos, el panel sigue abierto.
      guardados.cerroSesion()

      // FLASH FIX: Set flag to prevent LoadingScreen from showing during logout
      isLoggingOutRef.current = true
      console.log('[AUTH] 🚪 Step 1: isLoggingOutRef = true')

      // Reset optimistic auth flag since session is being cleared
      hasSessionHintOnMount.current = false
      console.log('[AUTH] 🚪 Step 2: hasSessionHintOnMount = false')

      // 1. CRITICAL: Set auth state to unauthenticated IMMEDIATELY
      // This prevents any component from seeing stale auth state during logout transition
      // Components checking isAuthenticated/user will see "logged out" right away
      queryClient.setQueryData(['status'], { authenticated: false, user: null, allVenues: [] })
      console.log('[AUTH] 🚪 Step 3: setQueryData status = unauthenticated')

      // 2. Clear local state
      setActiveVenue(null)
      console.log('[AUTH] 🚪 Step 4: setActiveVenue = null')

      // 3. Cancel all in-flight queries
      // This stops pending requests that would otherwise return 401
      console.log('[AUTH] 🚪 Step 5: Cancelling queries...')
      await queryClient.cancelQueries()
      console.log('[AUTH] 🚪 Step 5: Queries cancelled')

      // 4. Remove localStorage and sessionStorage items BEFORE navigation
      // NOTE: We preserve 'avoqado_current_venue_slug' (Stripe/Shopify pattern)
      // This allows users to return to their last venue after re-login
      localStorage.removeItem('pendingInvitationUrl')
      localStorage.removeItem('avoqado_session_hint')
      sessionStorage.removeItem('inviteRedirected')
      clearAllChatStorage()
      console.log('[AUTH] 🚪 Step 6: localStorage/sessionStorage cleared')

      // 5. Navigate to login BEFORE clearing cache
      // This unmounts components first, preventing them from refetching when cache is cleared
      const loginUrl = returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : '/login'
      console.log('[AUTH] 🚪 Step 7: Navigating to', loginUrl)
      navigate(loginUrl, { replace: true })

      // 6. Show logout success toast (user sees this on login page)
      toast(
        revokedEverywhere
          ? {
              title: t('common:userMenu.logoutAllSuccess'),
              description: t('common:userMenu.logoutAllSuccessDesc'),
            }
          : options?.allDevices
            ? {
                // Se pidió cerrar en todos lados y el servidor no pudo: aquí ya
                // saliste, pero los otros aparatos siguen dentro. Decirlo.
                title: t('common:userMenu.logoutAllFailed'),
                description: t('common:userMenu.logoutAllFailedDesc'),
                variant: 'destructive' as const,
              }
            : {
                title: t('common:userMenu.logoutSuccess'),
                description: t('common:userMenu.logoutSuccessDesc'),
              },
      )
      console.log('[AUTH] 🚪 Step 8: Toast shown')

      // 7. Clear cache AFTER navigation started (components are unmounting)
      // Use setTimeout with delay to ensure navigation completes and prevents flash
      setTimeout(() => {
        queryClient.clear()
        console.log('[AUTH] 🚪 Step 9: Query cache cleared (after navigation)')
      }, 100)

      // 8. Notify server in background (non-blocking)
      //
      // 🔴 Se SALTA cuando ya se llamó arriba con `allDevices`: si no, cada
      // "cerrar en todos mis dispositivos" manda DOS POST /auth/logout (visto en
      // el log del backend, 2026-08-27). La segunda no hace daño —la cookie ya
      // se limpió, así que ni siquiera audita— pero es una llamada de red de más
      // en un flujo que el usuario está esperando.
      if (options?.allDevices) {
        console.log('[AUTH] 🚪 Step 10: omitido, el servidor ya recibió el logout con allDevices')
      } else {
        console.log('[AUTH] 🚪 Step 10: Calling server logout...')
      }
      try {
        if (!options?.allDevices) {
          await authService.logout()
          console.log('[AUTH] 🚪 Step 10: Server logout success')
        }
      } catch (error) {
        // Silently ignore - user is already logged out locally
        console.warn('[AUTH] 🚪 Step 10: Server logout failed (user already logged out locally):', error)
      } finally {
        // FLASH FIX: Keep isLoggingOutRef true longer to prevent LoadingScreen flash
        // Reset after a delay to ensure all re-renders from cache clear have completed
        setTimeout(() => {
          isLoggingOutRef.current = false
          console.log('[AUTH] ✅ Logout complete, isLoggingOutRef = false')
        }, 500)
      }
    },
    [navigate, queryClient, toast, t, location.pathname],
  )

  const switchVenueMutation = useMutation({
    mutationFn: async (newVenueSlug: string) => {
      // Obtener el ID del venue por el slug para el servicio
      const targetVenue = getVenueBySlug(newVenueSlug)
      if (!targetVenue) {
        throw new Error(`Venue con slug '${newVenueSlug}' no encontrado`)
      }
      // IMPERSONATION: exit any active session before switching venues.
      // The impersonation JWT is scoped to a specific venueId, so switching
      // while impersonating would leave a stale session pointing at the
      // previous venue. Fire-and-forget-with-wait: best-effort stop, then
      // swallow errors so the venue switch still proceeds.
      try {
        const statusRes = await import('@/services/impersonation.service').then(m => m.default.getStatus())
        if (statusRes.isImpersonating) {
          await import('@/services/impersonation.service').then(m => m.default.stop())
          // Cambió quien mira: el equipo de la org trae sus botones (hz:720bed89:D4, Codex d4-r2 #3).
          queryClient.resetQueries({ queryKey: ['organization', 'team'] })
        }
      } catch {
        // If /status or /stop fail, continue with the switch — backend will
        // reject any stale impersonation token on the next request anyway.
      }
      return authService.switchVenue(targetVenue.id)
    },
    onSuccess: async (data, newVenueSlug) => {
      // SECURITY: Use refetchQueries to ensure auth state is updated before navigation
      await queryClient.refetchQueries({ queryKey: ['status'] })

      const newVenue = getVenueBySlug(newVenueSlug)
      if (newVenue) {
        setActiveVenue(newVenue)
        toast({ title: t('toast.switched_to_venue', { name: newVenue.name }) })

        // Smart navigation: Respect current mode when switching venues
        const currentPath = location.pathname

        // Detect if we're currently in white-label mode
        const _isCurrentlyInWLMode = currentPath.startsWith('/wl/venues/') || currentPath.startsWith('/wl/organizations/')

        // Check if new venue has white-label enabled
        const newVenueHasWL = newVenue.modules?.some(m => m.module.code === 'WHITE_LABEL_DASHBOARD' && m.enabled) ?? false

        // Determine target base path based on new venue's WL capability
        // If the new venue has WHITE_LABEL_DASHBOARD → always use /wl/venues/
        // Otherwise → always use /venues/
        const basePath = newVenueHasWL ? `/wl/venues/${newVenue.slug}` : `/venues/${newVenue.slug}`

        // Extract the page part (after /venues/:slug/ or /wl/venues/:slug/)
        // This regex matches /venues/slug/, /wl/venues/slug/, and /organizations/:id/ patterns
        const pageMatch = currentPath.match(/^\/(?:venues|wl\/venues|organizations)\/[^/]+\/(.*)$/)
        let pagePart = pageMatch?.[1] || getVenueDefaultPage(newVenue)

        // If switching to a non-WL venue, check if current page is a WL-only route
        // WL-only routes (managers, supervisor, tpv-config, users, etc.) don't exist under /venues/
        if (!newVenueHasWL && pagePart) {
          const WL_ONLY_ROUTES = [
            'command-center',
            'stock',
            'promoters',
            'stores',
            'managers',
            'sales',
            'supervisor',
            'tpv-config',
            'reporte',
            'users',
            'appraisals',
            'consignment',
          ]
          const firstSegment = pagePart.split('/')[0]
          if (WL_ONLY_ROUTES.includes(firstSegment)) {
            pagePart = getVenueDefaultPage(newVenue)
          }
        }

        // El id de una ficha (persona, orden, producto…) es de la sucursal anterior: se queda en su lista.
        // Import dinámico: router.tsx importa (vía root.tsx) este archivo.
        const { default: router } = await import('@/routes/router')
        pagePart = pageForOtherVenue(router.routes, basePath, pagePart) || getVenueDefaultPage(newVenue)

        const newPath = `${basePath}/${pagePart}`
        navigate(newPath, { replace: true })
      }
    },
    onError: (error: any) => {
      toast({
        title: t('toast.switch_venue_error_title'),
        variant: 'destructive',
        description: error.response?.data?.message || t('toast.switch_venue_error_desc'),
      })
    },
  })

  // Google OAuth login
  const loginWithGoogle = useCallback(async (invitationToken?: string): Promise<void> => {
    try {
      // Para volver a /invite al regresar; un login normal borra el de un intento abandonado (hz:77148fd2:D2). Qué
      // invitación se acepta lo decide el SERVIDOR con la que ató a este intento de Google (abajo), no el navegador.
      prepareInviteTokenForGoogle(invitationToken)
      const returnTo = new URLSearchParams(location.search).get('returnTo')
      // La pantalla a la que iba (una liga de un correo, una pestaña): Google sólo regresa el `code` (hz:e67a0fbc:D2).
      const regreso = invitationToken ? `/invite/${invitationToken}` : rutaDeRegresoDeGoogle(returnTo)
      if (regreso) sessionStorage.setItem(GOOGLE_RETURN_KEY, regreso)
      else sessionStorage.removeItem(GOOGLE_RETURN_KEY)
      if (returnTo === '/support/whatsapp') sessionStorage.setItem('avoqado_support_google_intent', '1')
      else sessionStorage.removeItem('avoqado_support_google_intent')
      // Get Google auth URL
      const { authUrl } = await authService.getGoogleAuthUrl(invitationToken)

      // Redirect to Google OAuth
      window.location.href = authUrl

      // Termina sólo si la persona vuelve con «Atrás» y el navegador restaura la página como la dejó (bfcache): mientras sale,
      // el botón de quien llama sigue apagado, y al volver se prende. No borra lo guardado: con «Adelante» aún puede terminar
      // en Google (hz:99e19f75:D19).
      await new Promise<void>(volvio => {
        const alMostrar = (e: PageTransitionEvent) => {
          if (!e.persisted) return
          window.removeEventListener('pageshow', alMostrar)
          volvio()
        }
        window.addEventListener('pageshow', alMostrar)
      })
    } catch (error: any) {
      // Con el almacenamiento bloqueado esto también truena: no puede tapar el aviso de abajo (hz:77148fd2:D2, Codex r2 #2).
      try {
        sessionStorage.removeItem(GOOGLE_RETURN_KEY)
        sessionStorage.removeItem('avoqado_support_google_intent')
      } catch {
        /* almacenamiento bloqueado */
      }
      toast({
        title: t('toast.auth_error_title'),
        variant: 'destructive',
        description: error.response?.data?.message || t('toast.google_login_error_desc'),
      })
      throw error
    }
  }, [toast, t, location.search])

  // Google One Tap login
  const loginWithOneTap = useCallback(
    async (credential: string): Promise<void> => {
      try {
        const result = await authService.googleOneTapLogin(credential)

        // SECURITY: Use refetchQueries to ensure auth state is updated before navigation
        await queryClient.refetchQueries({ queryKey: ['status'] })

        toast({
          title: t('toast.login_success_title'),
          description: t('toast.login_success_desc'),
        })

        // Same rule as the login mutation and the OAuth callback: a pending invitation is the only
        // access this person has, so it has to come before the normal landing page.
        const inviteRedirect = resolvePostLoginRedirect({
          pendingInvitations: result?.pendingInvitations,
          isNewUser: result?.isNewUser,
        })
        if (inviteRedirect) {
          navigate(inviteRedirect, { replace: true })
        }
      } catch (error: any) {
        toast({
          title: t('toast.auth_error_title'),
          variant: 'destructive',
          description: error.response?.data?.message || t('toast.google_login_error_desc'),
        })
        throw error
      }
    },
    [toast, t, queryClient, navigate],
  )

  // --- FUNCIONES EXPUESTAS ---

  const clearLoginError = useCallback(() => {
    setLoginError(null)
  }, [])

  const switchVenue = useCallback(
    async (newVenueSlug: string): Promise<void> => {
      if (activeVenue?.slug === newVenueSlug) return // No hacer nada si ya está activo

      try {
        await switchVenueMutation.mutateAsync(newVenueSlug)
      } catch (error) {
        console.error('Fallo en la operación de switchVenue:', error)
        throw error
      }
    },
    [activeVenue?.slug, switchVenueMutation],
  )

  const checkVenueAccess = useCallback(
    (slugToCheck: string): boolean => {
      return hasVenueAccessForSlug(user, userRole, allVenues, slugToCheck)
    },
    [user, userRole, allVenues],
  )

  const authorizeVenue = useCallback(
    (slugToCheck: string): boolean => {
      const hasAccess = checkVenueAccess(slugToCheck)

      // Si tiene acceso y no tenemos un venue activo, o es diferente al actual,
      // actualizar el venue activo para evitar problemas de sincronización
      if (hasAccess && (!activeVenue || activeVenue.slug !== slugToCheck)) {
        const venueToActivate = getVenueBySlug(slugToCheck)
        if (venueToActivate) {
          setActiveVenue(venueToActivate)
        }
      }

      return hasAccess
    },
    [checkVenueAccess, activeVenue, getVenueBySlug, setActiveVenue],
  )

  // --- FUNCIÓN 'checkFeatureAccess' ---
  // Checks VenueFeature (billing features like CFDI, INVENTORY_TRACKING)
  const checkFeatureAccess = useCallback(
    (featureCode: string): boolean => {
      if (!activeVenue?.features) {
        return false
      }
      const feature = activeVenue.features.find(f => f.feature.code === featureCode)
      return feature?.active ?? false
    },
    [activeVenue?.features],
  )

  // --- FUNCIÓN 'checkModuleAccess' ---
  // Checks VenueModule (configurable modules like SERIALIZED_INVENTORY)
  const checkModuleAccess = useCallback(
    (moduleCode: string): boolean => {
      if (!activeVenue?.modules) {
        return false
      }
      const module = activeVenue.modules.find(m => m.module.code === moduleCode)
      return module?.enabled ?? false
    },
    [activeVenue?.modules],
  )

  // Show loading screen with retry info
  // FLASH FIX: Skip LoadingScreen in these cases:
  // 1. During logout (isLoggingOutRef) - prevents flash when clearing cache
  // 2. When session hint exists on mount - optimistic rendering for page reload
  //    The status query runs in background; if session is invalid, routing will redirect to login
  // 3. When on /login page - no need to show "verifying session" on login page
  const isOnLoginPage = location.pathname === '/login'
  // 4. Con una invitación ya mandada: la pantalla de carga desmontaría la página a media aceptación (hz:dffff673:D3)
  const estaAceptando = !!aceptacionEnviada(/^\/invite\/([^/]+)/.exec(location.pathname)?.[1])
  const shouldSkipLoadingScreen = isLoggingOutRef.current || hasSessionHintOnMount.current || isOnLoginPage || estaAceptando

  // Live-demo initialization ALWAYS shows the friendly "Preparando tu demo…" screen
  // (it only runs on demo.dashboard), so a returning visitor with a stale session
  // hint never flashes the login page while a fresh demo is being created. Normal
  // status-loading still respects the session-hint skip to avoid a "verifying" flash.
  if (isLiveDemoInitializing || (isStatusLoading && !shouldSkipLoadingScreen)) {
    const retryMessage =
      isLiveDemoInitializing && retryCountRef.current > 0
        ? t('auth:liveDemo.initializingRetry', { attempt: retryCountRef.current + 1 })
        : isLiveDemoInitializing
          ? t('auth:liveDemo.initializing')
          : t('common:verifying_session')
    console.log('[AUTH] 📊 SHOWING LoadingScreen with message:', retryMessage)
    return <LoadingScreen message={retryMessage} />
  }

  // Show error banner if live demo initialization failed
  if (liveDemoError && liveDemoService.isLiveDemoEnvironment()) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="max-w-md w-full mx-4">
          <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-6 text-center space-y-4">
            <div className="text-destructive text-lg font-semibold">{t('auth:liveDemo.initFailed')}</div>
            <p className="text-muted-foreground">{liveDemoError}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
            >
              {t('common:retry')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const value: AuthContextType = {
    isAuthenticated,
    user,
    activeVenue,
    isLoading:
      isStatusLoading || isLiveDemoInitializing || loginMutation.isPending || signupMutation.isPending || switchVenueMutation.isPending,
    isSigningIn: loginMutation.isPending,
    login: loginMutation.mutate,
    finishSignIn,
    signup: async (data: SignupData) => {
      await signupMutation.mutateAsync(data)
    },
    loginWithGoogle,
    loginWithOneTap,
    logout,
    switchVenue,
    checkVenueAccess,
    authorizeVenue,
    checkFeatureAccess,
    checkModuleAccess,
    getVenueBySlug,
    getVenueBasePath,
    getVenueDefaultPage,
    allVenues,
    staffInfo: { ...user, role: userRole },
    loginError,
    clearLoginError,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
