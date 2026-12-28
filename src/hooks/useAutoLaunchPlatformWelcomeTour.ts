import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { readTrialWelcome, trialWelcomeKey } from '@/lib/trialWelcome'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useIsMobile } from '@/hooks/use-mobile'
import { usePlatformWelcomeTour } from '@/hooks/usePlatformWelcomeTour'
import { useOnboardingKey } from '@/hooks/useOnboardingState'
import { getPlatformTourState } from '@/lib/platform-tour-state'
import { isDemoVenueStatus, isOutOfServiceVenueStatus } from '@/types/superadmin'
import { StaffRole } from '@/types'

/**
 * Mounted ONCE in dashboard.tsx (the parent layout for all venue routes).
 *
 * Two responsibilities:
 *   1. Resume an in-progress tour across page navigations (the orchestrator
 *      hook itself watches `location.pathname` and re-mounts driver.js on
 *      each matching page — mounting it here ensures it stays alive across
 *      the route changes the tour itself triggers).
 *   2. Auto-launch the tour the first time an OWNER/ADMIN/SUPERADMIN lands
 *      on Home for a given venue. Persisted via `StaffOnboardingState` under
 *      `platform-welcome-completed` so it fires exactly once per (venue, staff).
 *
 * Note: white-label venues are NOT skipped — admins of white-label venues
 * also need the platform overview.
 */
export function useAutoLaunchPlatformWelcomeTour(): { start: () => void; cancel: () => void } {
  const { user, staffInfo } = useAuth()
  const { fullBasePath, venue } = useCurrentVenue()
  const { start, cancel } = usePlatformWelcomeTour()
  const location = useLocation()
  const isMobile = useIsMobile()

  const { value: completed, isLoaded, setValue: setCompleted } = useOnboardingKey<boolean>('platform-welcome-completed', false)

  const didFireRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (didFireRef.current) return
    if (!isLoaded) return
    if (completed) return
    if (!user?.id) return
    if ((venue?.role ?? staffInfo?.role) === StaffRole.OWNER && readTrialWelcome(trialWelcomeKey(user.id, venue?.id))) return

    // The guided DEMO journeys (avoqado.io/demo → ?demoTour=...) take priority over the
    // welcome tour: a visitor arriving from the marketing tour must land straight in their
    // journey's driver tour, not the generic onboarding. The param check covers the first
    // render; the sessionStorage stash/flags cover the rest of the tab session.
    if (new URLSearchParams(location.search).has('demoTour')) return
    try {
      if (sessionStorage.getItem('avoqado-demo-tour-pending')) return
      if (sessionStorage.getItem('avoqado-demo-tour-venta-tpv')) return
      if (sessionStorage.getItem('avoqado-demo-tour-reserva')) return
      if (sessionStorage.getItem('avoqado-demo-tour-liga')) return
    } catch {
      return
    }

    // Demo venues (LIVE_DEMO/TRIAL live demo): never auto-launch the generic
    // welcome tour — the visitor came for the demo journeys and the overlay
    // would interrupt them mid-exploration. Manual replay still works.
    if (isDemoVenueStatus(venue?.status)) return

    // Suspendida o cerrada: lo único en pantalla es «Reactivar sucursal» y el tour lo taparía (hz:627e2d60:D8).
    if (isOutOfServiceVenueStatus(venue?.status)) return

    // En celular el tour se abre encima de la lista de «siguientes pasos», que es lo primero que el
    // cliente nuevo tiene que ver al terminar el alta (D18, 28-oct). Ahí no se lanza solo: la lista
    // trae su botón para verlo (`HomeSetupChecklist`).
    if (isMobile) return

    // Don't auto-launch in the middle of a deep link (e.g. /payments/:id) —
    // only on Home or the venue root. The resume effect will pick up if a
    // tour is already active.
    const onHome =
      location.pathname === `${fullBasePath}/home` || location.pathname === fullBasePath || location.pathname === `${fullBasePath}/`
    if (!onHome) return

    // If a tour is already active in this session (mid-flow), don't start a
    // new one — the resume effect handles it.
    if (getPlatformTourState()?.active) return

    const role = staffInfo?.role
    const eligible = role === StaffRole.OWNER || role === StaffRole.ADMIN || role === StaffRole.SUPERADMIN
    if (!eligible) return

    didFireRef.current = true
    // Mark "running" optimistically — if the tour is canceled the user can
    // re-run via the manual replay button. We only mark `completed` on full
    // completion (handled inside the orchestrator).
    setCompleted(false)

    timerRef.current = setTimeout(() => {
      timerRef.current = null
      start()
    }, 1200)
  }, [
    isLoaded,
    completed,
    user?.id,
    staffInfo?.role,
    venue?.id,
    venue?.role,
    location.search,
    venue?.status,
    isMobile,
    location.pathname,
    fullBasePath,
    start,
    setCompleted,
  ])

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        didFireRef.current = false
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [venue?.id, user?.id, location.pathname])

  return { start, cancel }
}
