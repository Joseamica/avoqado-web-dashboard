import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { TIER_ORDER, type TierId } from '@/config/plan-catalog'
import { usePlanQueAbre } from '@/hooks/usePlanOffer'
import { getVenueFeatures, getVenuePlanTierInfo } from '@/services/features.service'
import { isDemoVenueStatus } from '@/types/superadmin'

export interface TierFeatureAccess {
  /** True when the venue may use the feature (explicit grant, tier covers it, or superadmin / white-label). */
  hasAccess: boolean
  /** The minimum tier that unlocks the feature (for upsell UI); `null` = el SERVIDOR dice que ya ningún plan la trae. */
  requiredTier: TierId | null
  /** True while plan/feature data is still loading (callers may render optimistically). */
  isLoading: boolean
  /** True only when entitlement was positively resolved or an explicit bypass applies. */
  isResolved: boolean
  /**
   * Planes libres: el plan que abre la función según /plan-tier (con una v2 vigente). `undefined` = el SERVIDOR no lo dice (se decide
   * como hoy, con `requiredTier`); `null` = ningún plan la trae. Manda sobre `requiredTier` para el nombre del cartel.
   */
  requiredPlan?: PlanQueAbreLaFuncion | null
  /** El negocio es de marca blanca: `hasAccess` pasa primero por sus interruptores (`INTERRUPTOR_DE`, `LAS_NOMBRA_LA_MARCA`) y luego por el plan. */
  porMarcaBlanca?: boolean
}

/**
 * La marca blanca prende pantallas enteras con sus propios códigos y no conoce los del plan: sin esta tabla, Descuentos o Reservaciones
 * salían siempre con candado aunque el SERVIDOR las permitiera (hz:9b2c2411:D2). Con uno de éstos prendido para el puesto, decide el plan.
 */
const INTERRUPTOR_DE: Record<string, string[]> = {
  PROMOTIONS: ['AVOQADO_PROMOTIONS'],
  RESERVATIONS: ['AVOQADO_RESERVATIONS'],
  LOYALTY_PROGRAM: ['AVOQADO_LOYALTY'],
  COMMISSIONS: ['AVOQADO_COMMISSIONS'],
  INVENTORY_TRACKING: ['AVOQADO_INVENTORY'],
  AUTO_REORDER: ['AVOQADO_INVENTORY'],
  // «Saldo disponible» también es `ADVANCED_REPORTS` en el plan, pero se prende aparte: sus pantallas dicen `AVOQADO_BALANCE`.
  ADVANCED_REPORTS: ['AVOQADO_REPORTS'],
  // Sus pantallas (plano, cobros por servicio, tiempos) viven en Configuración.
  TABLE_SERVICE: ['AVOQADO_SETTINGS'],
}
/**
 * Las que la marca blanca prende con el MISMO código del plan (`PERMISSION_TO_FEATURE_MAP` del SERVIDOR y `FEATURE_REGISTRY`), y las
 * tres que están fuera de ella a propósito (GIFT_CARDS, SERVICE_PAY y ONLINE_ORDERING, ver el menú): sólo decide ella. Una función que no está aquí ni en
 * `INTERRUPTOR_DE` no se puede prender ahí, así que la decide el plan, como en el SERVIDOR (hz:8b989ab1:D1).
 */
const LAS_NOMBRA_LA_MARCA = new Set([
  'UPSELL',
  'DELIVERY_CHANNELS',
  'AGGREGATOR_PASSES',
  'REFERRAL_PROGRAM',
  'CFDI',
  'VENUE_AUDIT_LOG',
  'SERIALIZED_INVENTORY',
  'GIFT_CARDS',
  'SERVICE_PAY',
  'ONLINE_ORDERING',
])

/** Un peldaño de la escalera de planes del SERVIDOR (planes libres). */
export type PlanQueAbreLaFuncion = { id: string; nombre: string; rango: number }

/**
 * Tier + grant aware feature access for the CURRENT venue. Fetches the plan tier AND the venue's
 * active features once, and returns a `hasFeatureAccess(code)` checker. Mirrors the backend
 * `venueHasFeatureAccess`. Path order (first match wins):
 *   1. superadmin → always true
 *   2. white-label → a feature with its own toggle needs it on for this role (`INTERRUPTOR_DE`), and the ones the brand names itself are
 *      decided by the toggle alone (`LAS_NOMBRA_LA_MARCA`); everything else falls through to the plan, like the backend
 *   3. fail-open: plan-tier signal not yet/ever determinable (loading OR request failed) → true
 *      (a UX-only gate must never hard-block on unknowable entitlement; backend is source of truth)
 *   4. exempt venue (grandfathered legacy OR demo) → true for EVERY feature — exempt from ALL tier
 *      monetization (no paywalls, no badges, no seat cap)
 *   5. EXPLICIT active grant for the feature (à-la-carte) → true
 *   6. venue's plan tier rank >= the feature's required tier rank.
 *
 * The tier + exempt signal comes from the all-roles `features:read` endpoint (GET /venues/:id/plan-tier),
 * NOT GET /plan (ADMIN/OWNER-only via billing:subscriptions:read) — so sub-ADMIN staff gate correctly.
 *
 * Why this exists: `useAccess().canFeature` / `useAuth().checkFeatureAccess` short-circuit to `true`
 * for every non-white-label venue, so they can't gate normal venues by tier — and a pure tier check
 * would wrongly paywall grandfathered à-la-carte grants. This hook handles both.
 */
/**
 * 🔴 La clave del plan-tier cuelga de `['venueFeatures', venueId]` A PROPÓSITO (Codex, 21-sep, R4-8).
 * TanStack invalida por PREFIJO: así las 16 pantallas que ya invalidan `venueFeatures` tras comprar,
 * cancelar o cambiar de plan refrescan también el plan-tier, sin tocar cada una. Con una clave propia
 * (`venuePlanTier`) el paywall seguía mostrando lo de antes hasta 5 min después de una compra o baja.
 */
export const planTierQueryKey = (venueId: string | undefined) => ['venueFeatures', venueId, 'planTier'] as const

export function useVenueTier(): {
  venueTier: TierId
  /** `interruptor`: el de la marca blanca para ESTA pantalla, si no es el de su función (`INTERRUPTOR_DE`). */
  hasFeatureAccess: (feature: string, interruptor?: string) => boolean
  /** Planes libres: el plan que abre la función (ver `TierFeatureAccess.requiredPlan`). */
  planDeLaFuncion: (feature: string) => PlanQueAbreLaFuncion | null | undefined
  /** Planes libres: la escalera del SERVIDOR (los planes a la venta y el del negocio), o `undefined` sin una v2. */
  escalera: PlanQueAbreLaFuncion[] | undefined
  /** Planes libres: el plan del negocio en la v2 vigente, o `undefined` sin ella. */
  planDelNegocio: string | undefined
  isLoading: boolean
  isResolved: boolean
  /** Ver `TierFeatureAccess.porMarcaBlanca`. */
  porMarcaBlanca: boolean
} {
  const { canFeature, role, isWhiteLabelEnabled } = useAccess()
  const { venueId, venue } = useCurrentVenue()
  // La oferta se refresca sola (5 min y al volver a la pestaña): un cambio de listas abre o cierra el candado sin recargar.
  const planQueAbre = usePlanQueAbre()

  const isSuperadmin = role === 'SUPERADMIN'
  // Demo venues (LIVE_DEMO / TRIAL) get EVERYTHING open — mirrors the backend
  // `venueIsExemptFromPlanGating` bypass (same signal the KYC bypass uses).
  // A paywall inside the live demo kills the "pruébalo todo" promise.
  const isDemoVenue = isDemoVenueStatus(venue?.status)
  const gateEnabled = !!venueId && !isSuperadmin && !isDemoVenue

  // Plan-tier gating signal (tier + grandfathered/exempt), readable by EVERY venue role via
  // `features:read`. This is the gate's source of truth: GET /plan is ADMIN/OWNER-only
  // (`billing:subscriptions:read`, returns price + Stripe ids), so sub-ADMIN staff
  // (MANAGER/CASHIER/WAITER/…) couldn't read grandfathered/tier and were wrongly paywalled.
  const {
    data: planTierInfo,
    isLoading: planLoading,
    isSuccess: planResolved,
  } = useQuery({
    queryKey: planTierQueryKey(venueId),
    queryFn: () => getVenuePlanTierInfo(venueId!),
    enabled: gateEnabled,
    staleTime: 5 * 60 * 1000,
    // Un candado cambia en minutos sin recargar (Codex r7 #6): sólo con la pestaña visible y al volver a ella.
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  })

  // Explicit à-la-carte grants: a venue's OWN active feature always unlocks it, regardless of base
  // plan tier — matches the backend's "explicit grant wins" rule. NOTE: this endpoint is still
  // ADMIN/OWNER-only, so for sub-ADMIN roles it 403s and grantedCodes is empty — they rely on the
  // tier/exempt signal above (à-la-carte-only grants are rare and being folded into tiers).
  //
  // 🔴 (Codex, 21-sep, #10) Si `/plan-tier` ya trae `grantedFeatureCodes` —que leen TODOS los
  // roles— este pedido sobra: para un empleado sin facturación sólo producía un 403 en cada
  // pantalla y lo dejaba en tier FREE sobre algo ya pagado. Queda como respaldo para un servidor
  // anterior que todavía no manda el campo.
  const servidorTraeConcesiones = planTierInfo?.grantedFeatureCodes !== undefined
  const { data: featureStatus, isLoading: featLoading } = useQuery({
    queryKey: ['venueFeatures', venueId],
    queryFn: () => getVenueFeatures(venueId!),
    enabled: gateEnabled && planTierInfo !== undefined && !servidorTraeConcesiones,
    staleTime: 5 * 60 * 1000,
  })

  // Only REAL own grants (à-la-carte / grandfathered) count here — NOT base-plan-granted synthetic
  // features. Those are handled by the tier check below; counting them would bypass tiering (and the
  // backend's basePlanGranted list isn't tier-aware yet, so it wrongly includes Premium-only codes).
  // 🔴 Cuando el servidor manda `grantedFeatureCodes`, ÉSA es la respuesta y nada más (Codex, 21-sep,
  // R4-8). Deshabilitar la otra consulta NO vacía su caché: unirlas dejaba ganar una concesión vieja
  // (una suelta ya cancelada) sobre la denegación fresca de `/plan-tier`.
  // Sólo arreglos (E6a-fix F4): el paywall nunca tumba la pantalla que protege, y un texto no concede nada por sus letras.
  const grantedCodes = useMemo(
    () =>
      servidorTraeConcesiones
        ? new Set(Array.isArray(planTierInfo?.grantedFeatureCodes) ? planTierInfo.grantedFeatureCodes : [])
        : new Set(
            (Array.isArray(featureStatus?.activeFeatures) ? featureStatus.activeFeatures : [])
              .filter(f => !f.grantedByBasePlan)
              .map(f => f.feature.code),
          ),
    [servidorTraeConcesiones, planTierInfo, featureStatus],
  )

  const venueTier: TierId = planTierInfo?.tier ?? 'FREE'
  const isLoading = planLoading || featLoading
  // Keep the shared display gate fail-open, but expose a stricter signal for mutations that must
  // never enable paid behavior based on an unresolved/error state.
  const isResolved = Boolean(venueId) && (!gateEnabled || planResolved)

  const hasFeatureAccess = useCallback(
    (feature: string, interruptor?: string): boolean => {
      if (isSuperadmin) return true
      if (isDemoVenue) return true // demo venue: todo abierto (espejo del backend)
      if (isWhiteLabelEnabled) {
        const interruptores = interruptor ? [interruptor] : INTERRUPTOR_DE[feature]
        if (interruptores && !interruptores.some(canFeature)) return false
        if (!interruptores && LAS_NOMBRA_LA_MARCA.has(feature)) return canFeature(feature)
      }
      // Fail-open when the plan-tier signal can't be POSITIVELY determined — it is undefined while
      // the first load is in flight AND if the request ever failed. A UX-only gate must NEVER
      // hard-block on unknowable entitlement (the backend is the source of truth and enforces the
      // genuinely-gated routes). planTierInfo comes from the all-roles `features:read` endpoint, so
      // sub-ADMIN staff (MANAGER/CASHIER/…) now read it too — fixing the prior bug where they were
      // wrongly paywalled (e.g. a Mindform MANAGER blocked from editing inventory) because the
      // grandfathered/tier signal lived behind a billing-only endpoint. Paywall ONLY on a positive
      // denial below (signal loaded, not exempt, tier insufficient, no explicit grant).
      if (planTierInfo === undefined) return true
      // Grandfathered legacy venue OR demo (exempt covers both) → exempt from ALL tier monetization.
      if (planTierInfo.exempt) return true
      // v1 is the complete effective set, including legacy plans. A commercial tier is only a label.
      if (planTierInfo.accessSchemaVersion === 1) return grantedCodes.has(feature)
      if (grantedCodes.has(feature)) return true // explicit / à-la-carte grant wins
      const required = planQueAbre(feature)
      return required !== null && TIER_ORDER.indexOf(venueTier) >= TIER_ORDER.indexOf(required)
    },
    [isSuperadmin, isDemoVenue, isWhiteLabelEnabled, canFeature, planTierInfo, grantedCodes, venueTier, planQueAbre],
  )

  const escalera = planTierInfo?.planLadder
  const planDeLaFuncion = useCallback(
    (feature: string): PlanQueAbreLaFuncion | null | undefined => {
      const id = planTierInfo?.planFeaturePlans?.[feature]
      if (id === undefined || !escalera) return undefined
      if (id === 'NONE') return null
      return escalera.find(p => p.id === id)
    },
    [planTierInfo, escalera],
  )

  // El mismo orden de `hasFeatureAccess`: SUPERADMIN y demo van antes que la marca blanca.
  const porMarcaBlanca = isWhiteLabelEnabled && !isSuperadmin && !isDemoVenue
  return {
    venueTier,
    hasFeatureAccess,
    planDeLaFuncion,
    escalera,
    planDelNegocio: planTierInfo?.planId,
    isLoading,
    isResolved,
    porMarcaBlanca,
  }
}

/**
 * Display-only plan tier for ANY venue (not just the current one) — for badges in the venue switcher.
 * Unlike {@link useVenueTier} (which is gating-oriented and reports FREE for superadmin/white-label
 * because they bypass gates), this always reflects the venue's actual subscription tier.
 * Sources from the all-roles GET /plan-tier endpoint (features:read), NOT GET /plan
 * (billing:subscriptions:read — ADMIN/OWNER only) — otherwise the switcher tier badges 403 and
 * vanish for sub-ADMIN staff (MANAGER/CASHIER/…). Shares the `planTierQueryKey(venueId)` query
 * cache, so the active venue's badge reuses the gate's fetch.
 *
 * @param enabled gate the network call (e.g. only fetch list rows while the switcher popover is open).
 * @param opciones `fresca`: se vuelve a leer al montar o al prenderse, aunque la caché siga fresca («Tu plan», Codex d3a r2 #4). Los
 * demás, como hoy.
 */
export function useVenuePlanTier(
  venueId: string | undefined,
  enabled = true,
  opciones?: { fresca?: boolean },
): {
  tier: TierId | null
  commercialTier: TierId | null
  basic: boolean
  nombre: string | null
  /**
   * Planes libres: la escalera del SERVIDOR (`undefined` sin una v2). A diferencia de `useVenueTier().escalera`, se lee también para
   * SUPERADMIN, demos y white-label (Codex d3 plan r1 #8, r3 H5): «Tu plan» la necesita aunque su candado no aplique.
   */
  escalera: PlanQueAbreLaFuncion[] | undefined
  isLoading: boolean
  isFetching: boolean
  /** Cuándo llegó la escalera que hay (0 sin ninguna): «Tu plan» sólo usa la que llegó después de entrar (Codex d3a r3 #3). */
  dataUpdatedAt: number
  /** La última lectura falló (TanStack conserva la escalera de antes): «Tu plan» no la usa (Codex d3a r5 #2). */
  isError: boolean
  /** Sin conexión la lectura queda en pausa con la escalera de antes (Codex d3a r6 #1). */
  isPaused: boolean
} {
  const { data, isLoading, isFetching, dataUpdatedAt, isError, isPaused } = useQuery({
    queryKey: planTierQueryKey(venueId),
    queryFn: () => getVenuePlanTierInfo(venueId!),
    enabled: enabled && !!venueId,
    // `fresca` con staleTime 0 y no `refetchOnMount: 'always'`: «Tu plan» la prende DESPUÉS de montar (al saber que es LIBRES), y al
    // prenderse TanStack sólo lee si lo guardado está viejo; el candado global (`useVenueTier`) la tiene casi siempre fresca.
    staleTime: opciones?.fresca ? 0 : 5 * 60 * 1000,
  })
  // Plan Básico: no es un tier (el tier sigue en FREE); el chip lo dice con su nombre.
  return {
    tier: data ? data.tier : null,
    commercialTier: data?.commercialPlanTier ?? null,
    basic: data?.basicPlanActive === true,
    // Planes libres: el nombre del plan del negocio en la v2 vigente (`null` sin ella).
    nombre: data?.planName ?? null,
    escalera: data?.planLadder,
    isLoading,
    isFetching,
    dataUpdatedAt,
    isError,
    isPaused,
  }
}

/** Single-feature convenience wrapper around {@link useVenueTier}. */
export function useTierFeatureAccess(feature: string, requiredTierOverride?: TierId, interruptor?: string): TierFeatureAccess {
  const { hasFeatureAccess, planDeLaFuncion, isLoading, isResolved, porMarcaBlanca } = useVenueTier()
  const planQueAbre = usePlanQueAbre()
  // Con un tier forzado por quien llama, el cartel es el de ese tier (como hoy).
  const requiredPlan = requiredTierOverride ? undefined : planDeLaFuncion(feature)
  const requiredTier = useMemo(
    () => (requiredPlan === null ? null : (requiredTierOverride ?? planQueAbre(feature))),
    [requiredPlan, requiredTierOverride, feature, planQueAbre],
  )
  return { hasAccess: hasFeatureAccess(feature, interruptor), requiredTier, requiredPlan, isLoading, isResolved, porMarcaBlanca }
}
