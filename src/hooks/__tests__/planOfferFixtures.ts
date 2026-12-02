import { vi } from 'vitest'
import type { OfertaDePlanes } from '@/hooks/usePlanOffer'
import { getTierForFeature, TIER_ORDER } from '@/config/plan-catalog'
import billingEs from '@/locales/es/billing.json'

const precio = (net: number) => ({ netCents: net, grossCents: Math.round(net * 1.16) })
const plan = (displayName: string, monthlyNet: number, annualNet: number, onSale = true) => ({
  displayName,
  onSale,
  requiresCard: false,
  trialDays: 0,
  monthly: precio(monthlyNet),
  annual: precio(annualNet),
})

/** v1: lo de hoy (Pro $999 y Premium $1,699 + IVA; anual = 10 mensualidades). */
export const OFERTA_V1: OfertaDePlanes = {
  estado: 'servidor',
  offerVersion: null,
  FREE: { displayName: 'Gratis' },
  PRO: plan('Pro', 99900, 999000),
  PREMIUM: plan('Premium', 169900, 1699000),
}
/** v2 del editor: Pro se llama «Plus», $799/mes + IVA y $8,500/año + IVA (ahorro bruto $1,262.08). */
export const OFERTA_V2_PLUS: OfertaDePlanes = {
  estado: 'servidor',
  offerVersion: 2,
  FREE: { displayName: 'Gratis' },
  PRO: plan('Plus', 79900, 850000),
  PREMIUM: plan('Premium', 169900, 1699000),
}
/** v3: Premium ya no se vende. */
export const OFERTA_V3_PREMIUM_FUERA: OfertaDePlanes = {
  ...OFERTA_V2_PLUS,
  offerVersion: 3,
  PREMIUM: plan('Premium', 169900, 1699000, false),
}
/** v2 con Pro a 10 mensualidades («2 meses gratis») y Premium a 11 (un mes gratis, ahorro bruto $1,970.84). */
export const OFERTA_V2_PREMIUM_11X: OfertaDePlanes = {
  ...OFERTA_V2_PLUS,
  PRO: plan('Pro', 79900, 799000),
  PREMIUM: plan('Premium', 169900, 1868900),
}
/** v2 con un precio que trae centavos: Pro $799.50 + IVA al mes. */
export const OFERTA_V2_CON_CENTAVOS: OfertaDePlanes = { ...OFERTA_V2_PLUS, PRO: plan('Plus', 79950, 850000) }
/** Lo que no se edita en el editor (el servidor no lo manda en `featureNames`). */
const NO_EDITABLES = ['CHATBOT', 'WHITE_LABEL_DASHBOARD', 'MASTER_CATALOG', 'SHOPIFY_INTEGRATION', 'BANKING_HUB']
const NOMBRES_ES: Record<string, string> = billingEs.hybrid.featureNames
const EDITABLES = Object.keys(NOMBRES_ES).filter(c => !NO_EDITABLES.includes(c))
const desde = (code: string) =>
  ({ RESERVATIONS: 'FREE', AREA_TICKETS: 'FREE', PROMOTIONS: 'PREMIUM', VARIABLE_WEIGHT_BARCODE: null })[code] ?? getTierForFeature(code)
const lista = (tier: 'FREE' | 'PRO' | 'PREMIUM') =>
  EDITABLES.filter(c => {
    const d = desde(c)
    return d != null && TIER_ORDER.indexOf(d as never) <= TIER_ORDER.indexOf(tier)
  })
/**
 * v4 del editor con funciones: Reservas y Vales por área bajan a Gratis, Promociones sube a Premium, Códigos de peso variable
 * no está en ningún plan; lo demás, como hoy. `featureNames` con los nombres en español del catálogo.
 */
export const OFERTA_CON_LISTAS: OfertaDePlanes = {
  ...OFERTA_V2_PLUS,
  offerVersion: 4,
  FREE: { displayName: 'Gratis', features: lista('FREE') },
  PRO: { ...plan('Plus', 79900, 850000), features: lista('PRO') },
  PREMIUM: { ...plan('Premium', 169900, 1699000), features: lista('PREMIUM') },
  featureNames: Object.fromEntries(EDITABLES.map(c => [c, { es: NOMBRES_ES[c], en: c, fr: c }])),
}
/** REPARTO_V1 del SERVIDOR (`src/services/access/repartoDePlanes.ts` de develop), copiado tal cual. */
const REPARTO_V1_PRO = [
  'ADVANCED_REPORTS', 'AGGREGATOR_PASSES', 'AI_ASSISTANT_BUBBLE', 'AREA_TICKETS', 'AVAILABLE_BALANCE', 'BANK_RECONCILIATION',
  'CASH_RECONCILIATION', 'CUSTOMER_CAMPAIGNS', 'CUSTOMER_DISPLAY_PROMOS', 'DEVICE_MENUS', 'GIFT_CARDS', 'GOOGLE_REVIEW_REDIRECT',
  'KITCHEN_DISPLAY', 'LOYALTY_PROGRAM', 'ONLINE_ORDERING', 'PRICE_LABELS', 'PRODUCT_VARIANTS', 'PROMOTIONS', 'REFERRAL_PROGRAM',
  'RESERVATIONS', 'SERVICE_PAY', 'TABLE_SERVICE', 'UPSELL', 'VARIABLE_WEIGHT_BARCODE', 'VENUE_AUDIT_LOG',
]
const REPARTO_V1_PREMIUM = [
  ...REPARTO_V1_PRO,
  'ATTENDANCE_TRACKING', 'AUTO_REORDER', 'CFDI', 'COMMISSIONS', 'DELIVERY_CHANNELS', 'INVENTORY_TRACKING', 'MERCHANT_ROUTING_RULES',
  'OFFLINE_LAN_HUB', 'SCALE_INTEGRATION', 'SERIALIZED_INVENTORY', 'TRANSACTION_EXPORT', 'UPSELL_AI',
].sort()
/**
 * Lo que el SERVIDOR de producción ya manda con la v1: `offerVersion: null` pero CON listas (`REPARTO_V1`) y `featureNames`.
 * Lo que se enseña (viñetas, filas, «Ver todos (N)») debe quedar idéntico a hoy.
 */
export const OFERTA_V1_CON_LISTAS: OfertaDePlanes = {
  ...OFERTA_V1,
  FREE: { displayName: 'Gratis', features: [] },
  PRO: { ...plan('Pro', 99900, 999000), features: [...REPARTO_V1_PRO].sort() },
  PREMIUM: { ...plan('Premium', 169900, 1699000), features: REPARTO_V1_PREMIUM },
  featureNames: Object.fromEntries(REPARTO_V1_PREMIUM.map(c => [c, { es: NOMBRES_ES[c] ?? c, en: c, fr: c }])),
}
export const OFERTA_CARGANDO: OfertaDePlanes = { estado: 'cargando' }
export const OFERTA_SIN_DATO: OfertaDePlanes = { estado: 'sinDato' }

/**
 * Para `vi.mock('@/hooks/usePlanOffer', () => moduloDelHookConOferta(() => estado.oferta))`: cambia SÓLO la lectura de la oferta,
 * y los nombres (`useNombreDelPlan`, `useNombresDelPlan`) salen de ella con la misma regla real.
 */
export async function moduloDelHookConOferta(leer: () => OfertaDePlanes) {
  const actual = await vi.importActual<typeof import('@/hooks/usePlanOffer')>('@/hooks/usePlanOffer')
  const { useTranslation } = await import('react-i18next')
  return {
    ...actual,
    usePlanOffer: leer,
    usePlanDeFuncion: () => actual.planDeFuncionDe(leer()),
    usePlanQueAbre: () => actual.planQueAbreDe(leer()),
    useNombreDelPlan: (tier: Parameters<typeof actual.nombreDelPlanDe>[1]) => {
      const { t } = useTranslation('billing')
      return actual.nombreDelPlanDe(leer(), tier, t)
    },
    useNombresDelPlan: (cotizacion?: Parameters<typeof actual.nombreConCotizacion>[3]) => {
      const { t } = useTranslation('billing')
      return (tier: string) => actual.nombreConCotizacion(leer(), tier, t, cotizacion)
    },
  }
}

/** La oferta que lee el hook simulado; cada prueba la cambia y `beforeEach` la deja en la v1. */
export const ofertaActual: { valor: OfertaDePlanes } = { valor: OFERTA_V1 }
