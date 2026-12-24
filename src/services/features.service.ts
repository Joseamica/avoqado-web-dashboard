import api from '@/api'
import { z } from 'zod'
import { VenueFeature } from '@/types'

/**
 * Venue feature status response from backend
 */
export interface VenueFeatureStatus {
  venueId: string
  venueName: string
  hasStripeCustomer: boolean
  hasPaymentMethod: boolean
  paymentMethod: {
    brand: string
    last4: string
    expMonth: number
    expYear: number
  } | null
  activeFeatures: Array<{
    id: string
    venueId: string
    featureId: string
    feature: {
      id: string
      code: string
      name: string
      description: string
    }
    active: boolean
    monthlyPrice: number
    startDate: string
    endDate: string | null
    stripeSubscriptionId: string
    stripePriceId: string
    // Backend synthesizes premium features granted by the venue's base plan into
    // activeFeatures with this flag set and NO real VenueFeature row. The UI must NOT
    // offer "Cancel" on these — there's nothing to cancel, and removeVenueFeature would 404.
    grantedByBasePlan?: boolean
    // D4 + D6 (5-nov-2026), servidor nuevo: `active` no dice si hay acceso (una prueba vencida o los 4 días tras una
    // prueba vencidos siguen `active`). Esto sí. Ausente en servidores viejos.
    accessGranted?: boolean
    gracePeriodEndsAt?: string | null
    suspendedAt?: string | null
  }>
  availableFeatures: Array<{
    id: string
    code: string
    name: string
    description: string
    monthlyPrice: number
    stripeProductId: string
    stripePriceId: string
    hadPreviously: boolean // NEW: Indicates if feature was previously used (no trial for returning users)
  }>
}

/**
 * Stripe invoice object
 */
export interface StripeInvoice {
  id: string
  number: string
  created: number
  amount_due: number
  currency: string
  status: 'paid' | 'open' | 'draft' | 'uncollectible' | 'void'
  description: string | null
  invoice_pdf: string
  hosted_invoice_url: string | null
  /** La foto de su suscripción: `hybridPurchaseId` dice de qué compra es. */
  parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null
}

/**
 * Get all features for a venue (returns full status including available features)
 */
export const getVenueFeatures = async (venueId: string): Promise<VenueFeatureStatus> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/features`)
  // Backend wraps in { success: true, data: { venueId, activeFeatures, availableFeatures } }
  return response.data.data
}

/**
 * Get billing portal URL for a venue
 *
 * Planes editables (B2, Task 12, §17): `flujo: 'PONER_TARJETA'` abre el portal de Stripe directo en el flujo de la tarjeta de la
 * prueba, y `returnUrl` dice a qué página vuelve. Sin opciones, el cuerpo de siempre (regresa a esta misma página).
 */
export const getBillingPortalUrl = async (
  venueId: string,
  opciones: { flujo?: 'PONER_TARJETA'; returnUrl?: string } = {},
): Promise<{ url: string }> => {
  const response = await api.post(
    `/api/v1/dashboard/venues/${venueId}/billing-portal`,
    {
      returnUrl: opciones.returnUrl ?? window.location.href, // Return to current page after managing billing
      ...(opciones.flujo ? { flujo: opciones.flujo } : {}),
    },
    { timeout: 30_000 }, // sólo abre una página: con el SERVIDOR colgado, sale el aviso en vez de un botón apagado sin fin
  )
  return response.data
}

/**
 * Add features to a venue with trial period
 */
export interface AddFeaturesRequest {
  featureCodes: string[]
  trialPeriodDays?: number
}

export const addVenueFeatures = async (venueId: string, data: AddFeaturesRequest): Promise<VenueFeature[]> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/features`, data)
  return response.data
}

/**
 * Remove a feature from a venue
 */
export const removeVenueFeature = async (venueId: string, featureId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/venues/${venueId}/features/${featureId}`)
}

/**
 * Get Stripe invoices for a venue
 */
export const getVenueInvoices = async (venueId: string): Promise<StripeInvoice[]> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/invoices`)
  return response.data.data.invoices || []
}

/**
 * Download a Stripe invoice PDF
 * Opens Stripe's hosted PDF in a new window/tab
 */
export const downloadInvoice = async (venueId: string, invoiceId: string): Promise<void> => {
  // Open download URL in new window - backend will redirect to Stripe's hosted PDF
  const downloadUrl = `${api.defaults.baseURL}/api/v1/dashboard/venues/${venueId}/invoices/${invoiceId}/download`
  window.open(downloadUrl, '_blank')
}

/** Why the owner cancels (spec §4.4). Mirrors the server's CANCELLATION_REASONS by exact name. */
export type CancellationReason =
  'TOO_EXPENSIVE' | 'UNUSED' | 'MISSING_FEATURES' | 'TOO_COMPLEX' | 'SWITCHED_SERVICE' | 'TEMPORARY' | 'OTHER'
export interface CancellationInput {
  reason?: CancellationReason
  comment?: string
  /**
   * Plan Básico: «Terminar mi Pro al acabar el periodo». El SERVIDOR sólo lo deja en el último periodo con descuento (409 si
   * no). Ausente = «Cancelar plan» de siempre.
   */
  purpose?: 'BASIC_PLAN'
}

/** The one obligation behind "Tu plan" (server PlanState.origin, spec §4.2). */
export interface PlanOrigin {
  kind: 'CLASSIC' | 'CONTRACT' | 'COMP' | 'NONE'
  tier: 'PRO' | 'PREMIUM' | null
  price: { base: number; gross: number; currency: 'MXN' } | null
  interval: 'month' | 'year' | null
  currentPeriodEnd: string | null
  cancelAt: string | null
  contractId: string | null
  contractRevision: number | null
  subscriptionId: string | null
  paymentIssue: string | null
  /**
   * D3: en una prueba REGALADA (`COMP` con fecha), el día del primer cobro si el dueño se queda con su plan hoy (= el fin de
   * la prueba). Sólo llega cuando el SERVIDOR todavía puede diferir el cobro; un servidor anterior no lo manda.
   */
  firstChargeAt?: string | null
  /**
   * D5: CLASSIC con un cupón vigente — lo que paga con el descuento (con IVA) y hasta cuándo. `price` sigue siendo el de
   * lista. Un servidor anterior no lo manda.
   */
  discount?: { gross: number; percentOff: number | null; duration: 'once' | 'repeating' | 'forever'; endsAt: string | null } | null
  /**
   * Planes editables (B2, Task 7): un `CLASSIC` cuya prueba SIN tarjeta todavía no tiene con qué cobrarse (Stripe la cancelará al
   * terminar). Sólo viaja entonces; un servidor anterior no lo manda.
   */
  faltaTarjeta?: true
  /** Planes libres: sólo en el contrato de un plan nuevo. */
  planId?: string
  /**
   * hz:126035cb:D19: CONTRACT cuyo mes pagado se acabó (`currentPeriodEnd`) y no vemos el cobro de la renovación. `cancelsWith`, las
   * funciones de la misma compra que se cancelan con él. Sólo viaja entonces; un servidor anterior no lo manda.
   */
  unpaidRenewal?: { cancelsWith: { id: string; name: string }[] }
}

/**
 * Planes editables (B2): una opción de compra que el SERVIDOR cotizó y firmó (`OpcionCotizada` de `opcionesDeCompra.ts`). Centavos
 * enteros: `precioCents` con IVA (lo que se cobrará, también si hoy se paga $0), `netCents` sin IVA y `firstChargeCents` lo de hoy.
 */
export interface OpcionCotizada {
  quoteToken: string
  precioCents: number
  netCents: number
  firstChargeCents: number
  /** Fin de la prueba regalada que difiere el primer cobro (ISO); `null` = se paga hoy. */
  trialEndsAt: string | null
}

/** Un plan de la versión vigente como lo cotiza «Tu plan» (`PlanDeTuPlan`). `vendible` = hoy tiene al menos una opción. */
export interface PlanDeTuPlan {
  displayName: string
  vendible: boolean
  monthly: OpcionCotizada | null
  annual: OpcionCotizada | null
}

/**
 * La prueba SIN tarjeta según Stripe en ese momento (`EstadoDeLaPrueba` del SERVIDOR). Sólo viaja si el SERVIDOR pudo clasificarla:
 * una tarjeta que no se pudo leer nunca llega como `SIN_TARJETA`. `tarjeta: null` = sin tarjeta. `montoAlTerminarCents` es la vista
 * previa de Stripe (con saldo y cupones); `null` = no se sabe.
 */
export interface EstadoDeLaPrueba {
  estado: 'SIN_TARJETA' | 'CON_TARJETA' | 'TERMINADA'
  tier: 'PRO' | 'PREMIUM'
  interval: 'monthly' | 'annual'
  trialEndsAt: string
  tarjeta: { brand: string | null; last4: string | null } | null
  montoAlTerminarCents: number | null
}

/** La compra que el negocio aceptó al convertir su demo y todavía no usó (B2, Task 8). */
export interface AceptacionPendiente {
  acceptanceId: string
  tier: 'PRO' | 'PREMIUM'
  interval: 'monthly' | 'annual'
  expiresAt: string
}

/** Lo que «Tu plan» cotiza con una versión del editor (`GET /plan` → `cotizacion`). Sin versión del editor no viaja. */
export interface CotizacionDeTuPlan {
  versionNumber: number
  planes: Record<'PRO' | 'PREMIUM', PlanDeTuPlan>
  estadoDeLaPrueba?: EstadoDeLaPrueba
  aceptacionPendiente?: AceptacionPendiente
}

/**
 * Base-plan (PLAN_PRO) lifecycle state — GET /dashboard/venues/:venueId/plan.
 * Mirrors the backend PlanState shape exactly (planState.service.ts).
 */
export interface PlanState {
  hasPlan: boolean
  state: 'none' | 'trial' | 'active' | 'canceling' | 'past_due' | 'suspended' | 'canceled'
  planTier: 'GRATIS' | 'PRO' | 'PREMIUM' | 'ENTERPRISE' | null
  planName: string | null
  interval: 'month' | 'year' | null
  price: { base: number; gross: number; currency: 'MXN' } | null
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  suspendedAt: string | null
  gracePeriodEndsAt: string | null
  paymentMethod: { brand: string; last4: string; expMonth: number; expYear: number } | null
  stripeSubscriptionId: string | null
  /**
   * Whether the venue is eligible to be shown the retention discount/pause OFFER
   * during cancellation. True only when the subscription has ≥30-day tenure and
   * no active discount (anti-abuse: a brand-new subscriber can't buy → cancel →
   * farm the discount). When false, the cancel dialog skips the offer step.
   */
  retentionOfferEligible: boolean
  /**
   * Legacy venue exempt from ALL tier monetization (no paywalls, no seat cap).
   * A grandfathered venue operates exactly as it did before plan tiers existed.
   */
  grandfathered: boolean
  /** Where "Tu plan" comes from. Optional: a server that predates it omits it (see originOf). */
  origin?: PlanOrigin
  /** Plan Básico: cómo termina la prueba de Pro (`ENDS_FREE` = sin cobrar). `null` fuera de una prueba; un servidor anterior no lo manda. */
  trialModality?: 'RENEWS_AS_PRO' | 'ENDS_FREE' | null
  /** Plan Básico: el contrato del Básico (no terminado). `active` = alguna de sus funciones cubre hoy; `price.gross` con IVA. */
  basicPlan?: {
    active: boolean
    name: string
    price: { base: number; gross: number; currency: 'MXN' } | null
    /** Hasta cuándo está pagado, y cuándo termina si ya se canceló. Un servidor anterior no los manda. */
    currentPeriodEnd?: string | null
    cancelAt?: string | null
  } | null
  /**
   * Plan Básico publicado para este negocio: `availableAt` null = se contrata ya (Gratis); con un Pro vivo, el fin de su
   * periodo. `canEndProNow` = Pro mensual en su último periodo con descuento (o sin descuento). `null` = no se ofrece.
   */
  basicOffer?: {
    availableAt: string | null
    price: { base: number; gross: number; currency: 'MXN' }
    canEndProNow: boolean
    discountEndsAt: string | null
  } | null
  /** Planes editables (B2, Task 7): sólo con una versión del editor. Sin ella, «Tu plan» es el de hoy. */
  cotizacion?: CotizacionDeTuPlan
  // ── Planes libres (B2-S2 / D3a). Todos opcionales: un SERVIDOR anterior, o con el interruptor apagado, no los manda y «Tu plan» es
  // el de hoy. Se leen a la defensiva donde se usan (`modoDeTuPlan`, `TuPlanLibre`): un valor que no cuadra no se pinta.
  /** Qué «Tu plan» se pinta. Sin él (y sin `botones`), la página de hoy. */
  modoDelPlan?: 'LIBRES' | 'CLASICO' | 'DESCONOCIDO'
  /** El plan del negocio en la v2 vigente; `null` = ninguno (p. ej. el Básico híbrido con nada cobrando). */
  planId?: string | null
  /** Hasta cuándo está cubierto (ISO), con lo que ya pagó o le dieron. */
  pagadoHasta?: string | null
  finDeGracia?: string | null
  /** El día en que pasa a Gratis si nada lo renueva (ISO, toda la cadena de periodos con su gracia); null si algo lo renueva o no aplica. */
  pasaAGratisEl?: string | null
  /** «Pasar a Gratis y conservar funciones»: qué puede hacer hoy y hasta cuándo; null = no aplica. Un SERVIDOR anterior no lo manda. */
  pasarAGratis?: PasarAGratis | null
  /** La cortesía, prueba, prepago o prórroga que da el acceso de hoy. */
  planLocal?: { tipo: string; planId: string; planName: string; hasta: string; finDeGracia?: string } | null
  /** Lo que el SERVIDOR deja hacer en «Tu plan» (ver `plan/botonesDeTuPlan.ts`). */
  botones?: string[]
  /** El SERVIDOR le vende otro plan aquí mismo (la regla de su cotización). Un SERVIDOR anterior no lo manda: «Elegir» no abre la compra. */
  puedeElegirOtroPlan?: boolean
  cobroAlVencer?: {
    estado: string
    planName: string
    intervalo: 'MONTHLY' | 'YEARLY' | null
    marca: string | null
    ultimos4: string | null
    seCobraEl: string | null
    importeCents: number | null
    apunteId: string
    revision: number
  } | null
  pagoManual?: { transferenciaDisponible: boolean; intentos: unknown[]; conTarjetaAutomatica: string | null }
  planDeLaTarjeta?: { planId: string; planName: string } | null
  pagaDoce?: { via: 'APUNTE' | 'COMPRA' | 'GUARDAR' | 'PAGAR_HOY'; planId: string; planName: string; importeCents: number | null } | null
  subeA?: { planId: string; planName: string } | null
  /** Texto del SERVIDOR (ya con las fechas en la zona del negocio): se enseña tal cual. */
  mensajeDelCobro?: string | null
  cobroFallido?: { el: string; hasta: string } | null
  /** La suscripción o el apunte que cobra. `importeCents` en centavos con IVA. */
  obligacion?: {
    tipo: 'SUSCRIPCION' | 'APUNTE'
    id: string
    revision: number
    planId: string
    planName: string
    intervalo: 'MONTHLY' | 'YEARLY' | null
    importeCents: number | null
    estado: 'AL_DIA' | 'COBRANDO' | 'FALLO' | 'REVISAR'
    seCobraEl: string | null
    hasta: string | null
    /** Hasta cuándo llega lo que ya pagó (o su prueba) de ESE plan, si hoy corre; null si no. Un SERVIDOR anterior no lo manda. */
    sigueHasta?: string | null
  } | null
}

/** Lo que decide el SERVIDOR (`planesLibres/pasarAGratis.ts`); fechas ISO. */
export interface PasarAGratis {
  /** CAMBIAR: la compra reemplaza hoy su plan. ELEGIR: ya terminó y corren sus 3 días. ESPERAR: hoy no se puede (`motivo`). */
  como: 'CAMBIAR' | 'ELEGIR' | 'ESPERAR'
  motivo: 'PAGA_PRIMERO' | 'SE_VA_A_COBRAR' | 'SE_ESTA_COBRANDO' | 'QUITA_TU_TARJETA' | 'CUANDO_TERMINE' | null
  /** null = el plan de `origin` (Pro o Premium de antes). */
  planName: string | null
  /** Sólo CAMBIAR: la suscripción que la compra reemplaza. */
  subscriptionId: string | null
  seRenueva: boolean
  termina: string | null
  /** Hasta cuándo elige sin que nada se apague. null = a la hora de `termina` se apaga. */
  eligeHasta: string | null
  /** Sólo CAMBIAR un plan de antes: hasta cuándo puede hacer el cambio (el último día ya no). Un SERVIDOR anterior no lo manda. */
  cambiaHasta?: string | null
}
/** Con el nombre del plan que deja y el del gratuito, para la página y la ventana. `prueba`: la de un plan de antes, que aún no ha pagado. */
export type PasarAGratisConNombres = PasarAGratis & { plan: string; gratis: string; prueba?: boolean }

/** Get the venue's base-plan state. */
export const getVenuePlan = async (venueId: string): Promise<PlanState> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/plan`)
  return response.data.data
}

/**
 * Minimal plan-tier gating signal — GET /dashboard/venues/:venueId/plan-tier.
 * Unlike {@link getVenuePlan} (ADMIN/OWNER only — `billing:subscriptions:read`, returns price +
 * Stripe ids), this endpoint is guarded by `features:read` (held by EVERY venue role) and returns
 * only the non-sensitive signal the tier-gate needs. This is what lets the FeatureGate decide
 * correctly for MANAGER/CASHIER/WAITER/… instead of wrongly paywalling them.
 */
export interface VenuePlanTierInfo {
  tier: 'FREE' | 'PRO' | 'PREMIUM' | 'ENTERPRISE'
  grandfathered: boolean
  /** grandfathered OR demo (LIVE_DEMO / TRIAL) → exempt from ALL tier gating. */
  exempt: boolean
  /**
   * Códigos de las funciones SUELTAS vigentes del negocio (sólo códigos: ni precios ni Stripe).
   * Opcional porque un servidor anterior no lo manda. Existe para que un empleado sin permiso de
   * facturación no vea «contrátala» sobre algo ya pagado (Codex, 21-sep, #10).
   */
  accessSchemaVersion?: 1
  accessObservedAt?: string
  commercialPlanTier?: 'PRO' | 'PREMIUM' | null
  grantedFeatureCodes?: string[]
  /** Plan Básico: el Básico del negocio da acceso hoy (no es un tier). Sólo llega en `true`; un servidor anterior no lo manda. */
  basicPlanActive?: boolean
  /**
   * Planes libres, sólo con una v2 vigente (SERVIDOR `vistaDelPlanV2`): el plan del negocio, su nombre, el plan que trae cada función
   * (`'NONE'` = ninguno) y la escalera de planes. Van juntos: si uno llega mal formado, no llega ninguno.
   */
  planId?: string
  planName?: string
  planFeaturePlans?: Record<string, string>
  planLadder?: { id: string; nombre: string; rango: number }[]
}

/** Get the venue's plan-tier gating signal (readable by every role). */
const accessInfo = z
  .object({
    tier: z.enum(['FREE', 'PRO', 'PREMIUM', 'ENTERPRISE']),
    grandfathered: z.boolean(),
    exempt: z.boolean(),
    accessSchemaVersion: z.literal(1).optional(),
    accessObservedAt: z.string().datetime().optional(),
    commercialPlanTier: z.enum(['PRO', 'PREMIUM']).nullable().optional(),
    grantedFeatureCodes: z
      .array(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/))
      .max(100)
      .optional(),
    basicPlanActive: z.boolean().optional(),
  })
  .refine(value => value.accessSchemaVersion !== 1 || (value.accessObservedAt !== undefined && value.grantedFeatureCodes !== undefined))
// Planes libres: los cuatro campos se leen juntos y aparte. Un mapa sin su escalera mentiría el plan; y si fallaran dentro de
// `accessInfo` tumbarían la lectura entera, que quita a propósito todos los carteles de plan (fail-open del candado).
const planesLibres = z.object({
  planId: z.string().min(1),
  planName: z.string().min(1),
  planFeaturePlans: z.record(z.string(), z.string().min(1)),
  planLadder: z.array(z.object({ id: z.string().min(1), nombre: z.string().min(1), rango: z.number().int() })).max(50),
})
// Required fields are runtime-validated; this project's non-strict TS mode makes Zod infer optional keys.
export const parseVenuePlanTierInfo = (value: unknown): VenuePlanTierInfo => {
  const info = accessInfo.parse(value) as VenuePlanTierInfo
  const v2 = planesLibres.safeParse(value)
  return v2.success ? { ...info, ...(v2.data as Required<Pick<VenuePlanTierInfo, keyof z.infer<typeof planesLibres>>>) } : info
}
export const getVenuePlanTierInfo = async (venueId: string): Promise<VenuePlanTierInfo> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/plan-tier`)
  return parseVenuePlanTierInfo(response.data.data)
}

/** Schedule cancellation of the base plan at period end, with the owner's reason. Returns the updated state. */
export const cancelVenuePlan = async (venueId: string, input: CancellationInput = {}): Promise<PlanState> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/plan/cancel`, input)
  return response.data.data
}

/** Undo a scheduled base-plan cancellation. Returns the updated state. */
export const reactivateVenuePlan = async (venueId: string): Promise<PlanState> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/plan/reactivate`)
  return response.data.data
}

/** Apply the retention discount to prevent cancellation. */
export const applyRetentionOffer = async (venueId: string): Promise<void> => {
  await api.post(`/api/v1/dashboard/venues/${venueId}/plan/retention-offer`, { offer: 'discount' })
}

/**
 * Create a Stripe hosted checkout session for upgrading to a base plan.
 * Returns the Stripe checkout URL to redirect the browser to.
 * The endpoint returns flat { success: true, url: <stripe-checkout-url> }.
 */
export const createPlanCheckoutSession = async (
  venueId: string,
  tier: 'PRO' | 'PREMIUM',
  interval: 'monthly' | 'annual',
  /**
   * D3: sólo desde «Quedarme con mi plan» de una prueba regalada: la fecha del primer cobro que se mostró. Si el SERVIDOR
   * ya no puede diferir o la prueba cambió de fecha, contesta 409 en vez de abrir otro pago.
   *
   * Planes editables (B2, Task 12): `quoteToken` es el comprobante de la opción que «Tu plan» cotizó y `acceptanceId` la compra que
   * se aceptó al convertir la demo. Cada uno viaja sólo si viene: sin ellos, el cuerpo de hoy.
   */
  opciones: { primerCobroAnunciado?: string; quoteToken?: string; acceptanceId?: string } = {},
): Promise<string> => {
  const res = await api.post(`/api/v1/dashboard/venues/${venueId}/plan/checkout`, {
    tier,
    interval,
    ...(opciones.primerCobroAnunciado ? { primerCobroAnunciado: opciones.primerCobroAnunciado } : {}),
    ...(opciones.quoteToken ? { quoteToken: opciones.quoteToken } : {}),
    ...(opciones.acceptanceId ? { acceptanceId: opciones.acceptanceId } : {}),
  })
  return res.data.url as string
}

// ─── Free-plan seat cap ──────────────────────────────────────────────────────

/**
 * Seat-cap status for a venue. Drives the proactive "Invite teammate" paywall.
 * - `cap = null` → unlimited seats (paid or exempt venue).
 * - `allowed = false` → Free venue at the seat cap (and NOT exempt) → invites must
 *   be blocked and the user upsold to Pro.
 */
export interface SeatStatus {
  cap: number | null
  current: number
  allowed: boolean
  exempt: boolean
  /**
   * Quienes el tope apagó y la dueña puede volver a activar (hz:4f44541a:D13). Opcional: un SERVIDOR anterior no lo manda.
   * `people` trae hasta 20, las apagadas al último primero; `total` es el número real.
   */
  suspendedByCap?: {
    total: number
    people: SeatCapSuspendedPerson[]
  }
  /** Cuándo empezó el SERVIDOR esta lectura: de dos, manda la más nueva (Codex c12). Opcional: un SERVIDOR anterior no la manda. */
  readAt?: string
  /**
   * El tope es de un plan nuevo: su nombre y el plan que da más lugares (`sube: null` = ninguno; `usuarios: null` = sin límite).
   * Opcional: un SERVIDOR anterior no lo manda, y un plan de los de hoy tampoco.
   */
  limite?: { plan: string; sube: { plan: string; usuarios: number | null } | null }
}

export interface SeatCapSuspendedPerson {
  id: string
  firstName: string
  lastName: string
  role: string
  since: string | null
}

/** Por qué alguien de la lista no volvió: no cupo en el plan, tiene un puesto mayor, o ya no estaba apagada. */
export type SeatCapNotRestoredReason = 'NO_ROOM' | 'OUT_OF_REACH' | 'NOT_SUSPENDED'

/**
 * «Volver a activarlas»: el SERVIDOR prende sólo a las personas de la lista que caben en el plan y no tienen un puesto mayor
 * al de quien toca. Devuelve a quiénes prendió y, de las demás, por qué no (lo vio al escribir, con sus candados).
 */
export const reactivateSeatCapSuspended = async (
  venueId: string,
  staffVenueIds: string[],
): Promise<{
  restored: string[]
  notRestored?: { id: string; reason: SeatCapNotRestoredReason }[]
  cap: number | null
  remaining: number
  /** Cómo quedó el cupo justo después de escribir (parada 4: una sola fuente). Opcional: un SERVIDOR anterior no lo manda. */
  seatStatus?: SeatStatus
}> => {
  // Con tope (Codex c8 #1): un SERVIDOR colgado no deja la ventana «Volviendo a activar…» abierta para siempre.
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/team/seat-cap/reactivate`, { staffVenueIds }, { timeout: 30_000 })
  return response.data.data
}

/**
 * A cap-counting StaffVenue row in the Pro→Free downgrade "choose who stays" roster.
 * `isOwner = true` is the venue owner — must always be kept (pre-selected + locked).
 */
export interface DowngradeStaffRow {
  staffVenueId: string
  staffId: string
  name: string
  email: string
  role: string
  isOwner: boolean
  lastActiveAt: string | null
}

/**
 * Preview of what a downgrade to Free implies. `required = true` means the venue has
 * more active users than Free allows → the owner MUST pick who stays before downgrading.
 */
export interface DowngradePreview {
  required: boolean
  cap: number
  currentActive: number
  keepMax: number
  staff: DowngradeStaffRow[]
}

/** Get the venue's seat-cap status (drives the invite paywall). */
export const getVenueSeatStatus = async (venueId: string): Promise<SeatStatus> => {
  // Con tope: una lectura colgada no se queda como la vigente; al volver a Equipo o a la pestaña se pide otra (Codex c14 #1).
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/plan/seat-status`, { timeout: 15_000 })
  return response.data.data
}

/**
 * Who stays / who gets deactivated: going to Gratis, or (planes libres D3b) buying `planId`, with the cap of the publication being quoted.
 */
export const getDowngradePreview = async (
  venueId: string,
  plan?: { planId: string; intervalo: 'MONTHLY' | 'YEARLY'; liga?: string },
): Promise<DowngradePreview> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/plan/downgrade-preview`, {
    // Planes libres D2-5: la liga de un plan OCULTO (el SERVIDOR la exige para el tope de ese plan).
    params: plan ? { planId: plan.planId, intervalo: plan.intervalo, ...(plan.liga ? { liga: plan.liga } : {}) } : {},
  })
  return response.data.data
}

/**
 * Schedule a downgrade to the Free plan at period end. `keepStaffVenueIds` is the set of active cap-counting
 * StaffVenue ids to keep — must include the OWNER and be ≤ keepMax (empty when already under cap). `input` carries
 * the owner's cancellation reason. Returns the updated PlanState.
 */
export const downgradeVenueToFree = async (
  venueId: string,
  keepStaffVenueIds: string[],
  input: CancellationInput = {},
): Promise<PlanState> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/plan/downgrade`, { keepStaffVenueIds, ...input })
  return response.data.data
}
