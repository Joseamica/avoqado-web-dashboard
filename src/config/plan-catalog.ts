// src/config/plan-catalog.ts
import type { LucideIcon } from 'lucide-react'
import { Sparkles, Star, Crown, Building2 } from 'lucide-react'

/**
 * 🔴 Venta de funciones SUELTAS cerrada (founder, 21-sep-2026, opción A: «hasta que quede todo bien
 * hecho»). Espejo de `ventaSueltaAbierta()` del servidor, que es quien de verdad la cierra (responde 409
 * `ALA_CARTE_SALES_CLOSED`). Aquí sólo decide qué se OFRECE: se ve el precio y se contrata escribiéndonos.
 * Reabrir es cambiarlo en los dos repos con el rediseño de la compra.
 */
export const VENTA_SUELTA_ABIERTA = false

export type TierId = 'FREE' | 'PRO' | 'PREMIUM' | 'ENTERPRISE'
export const TIER_ORDER: TierId[] = ['FREE', 'PRO', 'PREMIUM', 'ENTERPRISE']

/** How the upgrade CTA behaves in Fase A. Fase B flips PREMIUM → 'self_serve'. */
export type CheckoutMode = 'current' | 'self_serve' | 'coming_soon' | 'contact'

export interface PlanTierDef {
  id: TierId
  /** i18n key suffix under billing `plan.tiers.<key>` (name, pitch). */
  key: string
  icon: LucideIcon
  /** CSS var name for the accent color (defined in component). */
  accent: 'free' | 'pro' | 'premium' | 'enterprise'
  popular?: boolean
  /** 🔴 B4: ya NO se pintan en pantalla (los montos salen de `usePlanOffer()`, sin respaldo numérico). Se conservan sólo para código no visual (p. ej. `planActions`). */
  priceMonthly: number | null // MXN, ex-IVA. null = "a la medida"
  priceAnnual: number | null // MXN/yr, ex-IVA
  checkout: CheckoutMode
  /** i18n key suffixes under billing `plan.features.<code>` shown as the card's checklist. */
  featureKeys: string[]
  /** Feature CODES this tier unlocks (display-side tier→capability map; Fase B makes it authoritative). */
  includes: string[]
}

/**
 * Display-side tier → capability map. Mirrors the spec's section 5.
 * Source of truth for BOTH the plan cards and `getTierForFeature()` (FeatureGate CTA).
 * NOTE: backend access is still authoritative; this only drives presentation in Fase A.
 */
export const PLAN_TIERS: PlanTierDef[] = [
  {
    id: 'FREE',
    key: 'free',
    icon: Sparkles,
    accent: 'free',
    priceMonthly: 0,
    priceAnnual: 0,
    checkout: 'current',
    featureKeys: ['pos', 'menuOrders', 'inventoryBasic', 'dailyReports', 'seats2', 'multiVenueView'],
    includes: ['CHATBOT'], // AVAILABLE_BALANCE moved to PRO (founder: available balance = PRO)
  },
  {
    id: 'PRO',
    key: 'pro',
    icon: Star,
    accent: 'pro',
    popular: true,
    priceMonthly: 999,
    priceAnnual: 9990,
    checkout: 'self_serve',
    featureKeys: ['allFree', 'proReports', 'proCustomers', 'proSellMore', 'proCashBank', 'aiMcp', 'proTablesSeats'],
    includes: [
      'ADVANCED_REPORTS',
      'AVAILABLE_BALANCE',
      'AI_ASSISTANT_BUBBLE',
      'LOYALTY_PROGRAM',
      'REFERRAL_PROGRAM',
      'PROMOTIONS',
      'RESERVATIONS',
      'ONLINE_ORDERING',
      'BANK_RECONCILIATION',
      'BANKING_HUB',
      'VENUE_AUDIT_LOG',
      'GOOGLE_REVIEW_REDIRECT',
      'CASH_RECONCILIATION', // arqueo de caja por turno; efectivo contado vs. esperado
      'TABLE_SERVICE', // servicio de mesas / modo restaurante en iOS-Android (founder 2026-07-16: PRO)
      // Upsell "¿Algo más?" en la pantalla del cliente y la franja del cajero.
      // El MOTOR es PRO; sólo la generación por IA es Premium (ver UPSELL_AI abajo).
      'UPSELL',
      // Campañas de correo del negocio a SUS clientes (promos, cumpleaños). No confundir
      // con el Marketing de superadmin, que es Avoqado → los venues.
      'CUSTOMER_CAMPAIGNS',
      'PRICE_LABELS', // Existing Pro capability on Android/iOS; mirrored in the common catalog.
      // Pantalla de cocina por estación (etapa 3, decisión D-A del 27-sep: Pro, con lo de sin internet incluido).
      // 🔴 Todavía NO se anuncia: `FUNCIONES_SIN_LANZAR` (plan-comparison.ts) la esconde de la tabla hasta la fase 3.6.
      'KITCHEN_DISPLAY',
      // Conector de pases (TotalPass · Wellhub): socios que reservan y hacen check-in con su pase.
      // Pro por decisión del founder (D4, 2-oct-2026); suelta $199/mes. Espejo de LEGACY_PLAN_CODES del server.
      'AGGREGATOR_PASSES',
      // Pago al personal: un recibo por persona con clases, comisiones y propinas (fase 3, decisión D3 del 5-oct-2026).
      // Pro; suelta $199/mes por sucursal. Espejo de LEGACY_PLAN_CODES del server, por nombre exacto.
      'SERVICE_PAY',
      // Promos en reposo de la pantalla del cliente (spec «personalizar la pantalla del cliente», D7, 16-sep-2026). Pro;
      // espejo de LEGACY_PLAN_CODES del server. 🔴 Sin anunciar: `FUNCIONES_SIN_LANZAR` la esconde de la tabla hasta F3.
      'CUSTOMER_DISPLAY_PROMOS',
      // Tarjetas de regalo (fase 1a, D1 del spec, 14-oct-2026): Pro; suelta $249/mes con IVA. Espejo de LEGACY_PLAN_CODES
      // del server, por nombre exacto. 🔴 Sólo VENDER y PRENDER se gatean (R9): ver saldos, cobrar con saldo y reportes no.
      'GIFT_CARDS',
      // Menú del aparato: espejo del server (featureCatalog.ts: minimumTier PRO, CONFIGURABLE). Anunciado en la tabla desde el
      // 7-dic (Parte E, paso 4): ya lo aplican ANDROID/WINDOWS 2.25.26 e iOS 1.15.12.
      'DEVICE_MENUS',
      'PRODUCT_VARIANTS', // espejo exacto del server (featureCatalog.ts: minimumTier PRO, offering CONFIGURABLE)
    ],
  },
  {
    id: 'PREMIUM',
    key: 'premium',
    icon: Crown,
    accent: 'premium',
    priceMonthly: 1699,
    priceAnnual: 16990,
    checkout: 'self_serve', // Premium purchasable — Stripe product seeded (plan_premium_*)
    featureKeys: ['allPro', 'cfdi', 'premiumInventory', 'premiumTeam', 'delivery', 'premiumOffline'],
    // 'ADVANCED_ANALYTICS' removed 2026-07-01: dead pay-per-feature code (never gated anything).
    // 25-sep: se quitó el renglón «Analítica predictiva» de la tarjeta: no hay pantalla detrás.
    // Las líneas de la tarjeta son TEMAS; la lista completa sale de `includes` (PlanComparison).
    includes: [
      'CFDI',
      'INVENTORY_TRACKING',
      'COMMISSIONS',
      'ATTENDANCE_TRACKING',
      'SERIALIZED_INVENTORY',
      'AUTO_REORDER',
      'TRANSACTION_EXPORT',
      'MERCHANT_ROUTING_RULES', // Reglas condicionales de merchants en TPV (espejo de PREMIUM_ONLY_CODES backend)
      // Uber Eats y DiDi se siguen anunciando aunque todavía no se conecten: se construyen después, no se quitan (founder, 30-dic-2026): hz:957077e6:D1.
      'DELIVERY_CHANNELS', // Canales de entrega (Uber Eats, Rappi, DiDi, etc.)
      'OFFLINE_LAN_HUB', // Hub LAN offline: los POS se coordinan por red local sin internet
      'SCALE_INTEGRATION', // Báscula USB-serial (espejo de PREMIUM_ONLY_CODES; faltaba aquí hasta el 25-sep)
      // Generación de sugerencias de upsell por IA. Premium porque son tokens que
      // paga Avoqado. Espejo EXACTO de PREMIUM_ONLY_CODES en el backend
      // (basePlan.service.ts) — el motor `UPSELL` va en PRO, arriba, NO aquí.
      'UPSELL_AI',
    ],
  },
  {
    id: 'ENTERPRISE',
    key: 'enterprise',
    icon: Building2,
    accent: 'enterprise',
    priceMonthly: null,
    priceAnnual: null,
    checkout: 'contact',
    featureKeys: ['allPremium', 'whiteLabel', 'apiIntegrations', 'slaSupport'],
    includes: ['WHITE_LABEL_DASHBOARD'],
  },
]

/** Maps backend `PlanState.planTier` values (incl. legacy 'GRATIS' / null) to a catalog {@link TierId}. */
export function mapPlanTier(planTier: string | null | undefined): TierId {
  if (!planTier) return 'FREE'
  if (planTier === 'GRATIS') return 'FREE'
  if (TIER_ORDER.includes(planTier as TierId)) return planTier as TierId
  return 'FREE'
}

const tierRank = (id: TierId) => TIER_ORDER.indexOf(id)

/** Las listas de funciones por plan que manda el servidor; `editables` = las llaves de `featureNames`. */
export interface ListasDelServidor {
  listas: Partial<Record<'FREE' | 'PRO' | 'PREMIUM', readonly string[]>>
  editables: ReadonlySet<string>
}

/**
 * Lowest tier that includes the feature code, or null. Con `servidor`: el primer plan cuya lista la trae; si es editable y
 * ninguna la trae, null («ya no está en ningún plan»); si no es editable (CHATBOT, WHITE_LABEL_DASHBOARD) se decide con `includes`.
 */
export function getTierForFeature(code: string, servidor?: ListasDelServidor): TierId | null {
  if (servidor?.editables.has(code)) {
    return (['FREE', 'PRO', 'PREMIUM'] as const).find(t => servidor.listas[t]?.includes(code)) ?? null
  }
  const owners = PLAN_TIERS.filter(t => t.includes.includes(code))
  if (owners.length === 0) return null
  return owners.sort((a, b) => tierRank(a.id) - tierRank(b.id))[0].id
}

export const getTierDef = (id: TierId) => PLAN_TIERS.find(t => t.id === id)!

/**
 * Sales WhatsApp for assisted/Enterprise plans — the business number published on
 * avoqado.io (wa.me/525640070001). Single source so every "contact sales" CTA agrees.
 */
export const SALES_WHATSAPP_NUMBER = '525640070001'

/** wa.me deep link with a pre-filled message (sales conversations are in Spanish). */
export const salesWhatsAppLink = (message: string) => `https://wa.me/${SALES_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`
