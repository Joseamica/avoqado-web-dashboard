/**
 * La tabla «Ver todo lo que incluye cada plan». Las tarjetas de planes muestran TEMAS (5-6 líneas);
 * aquí va el detalle, por categoría, como la página de precios de Square.
 *
 * 🔴 Las palomitas NO se escriben a mano: salen de `includes` del catálogo (el mismo mapa que usa el
 * paywall, espejo del servidor). Así la tabla no puede prometer lo que el plan no da. Sólo las filas
 * SIN código (lo que es de todos, o un número como los usuarios) llevan valores explícitos.
 * `planComparison.test.ts` falla si una función de pago de un plan no aparece en ninguna fila.
 */
import { TIER_ORDER, getTierForFeature, type PlanTierDef, type TierId } from './plan-catalog'

/** Columnas de la tabla (Enterprise se vende por contacto: tiene su propia tarjeta). */
export const TIERS_COMPARADOS = ['FREE', 'PRO', 'PREMIUM'] as const
export type TierComparado = (typeof TIERS_COMPARADOS)[number]

export type ValorDeCelda = boolean | string

export interface FilaDeComparacion {
  /** Sufijo i18n bajo billing `plan.compare.rows.<key>`; en una fila generada, el código de la función. */
  key: string
  /** Sólo en filas generadas: el nombre que manda el SERVIDOR (`featureNames`), en vez del texto de `plan.compare.rows`. */
  nombres?: { es?: string; en?: string; fr?: string }
  /** Códigos de función; el plan la tiene si incluye CUALQUIERA. */
  codes?: string[]
  /** Para filas sin código: valor por plan (true/false o un sufijo i18n bajo `plan.compare.values`). */
  values?: Record<TierComparado, ValorDeCelda>
}

export interface CategoriaDeComparacion {
  key: string
  rows: FilaDeComparacion[]
}

const TODOS: Record<TierComparado, ValorDeCelda> = { FREE: true, PRO: true, PREMIUM: true }

/**
 * Funciones del catálogo cuyo código TODAVÍA NO EXISTE (founder, 1-nov: «no la escondas, corrígela»). En Ajustes →
 * Suscripciones se ven con «Próximamente», nunca «En tu plan» ni con compra o mejora de plan. `CUSTOMER_DISPLAY_PROMOS` sale
 * de aquí en F3, cuando exista el carrusel de promos de la pantalla del cliente.
 */
export const FUNCIONES_PROXIMAMENTE: readonly string[] = ['CUSTOMER_DISPLAY_PROMOS']

/**
 * Funciones que ya están en `includes` (el paywall debe conocerlas) pero que TODAVÍA NO se ofrecen a clientes: no salen
 * en la tabla hasta que se abre su puerta de calidad. `KITCHEN_DISPLAY` ya salió de aquí y tiene su fila (founder, 1-nov:
 * abierta a clientes junto con `PANTALLA_ABIERTA_A_CLIENTES` del servidor). `AGGREGATOR_PASSES` (conector de pases,
 * Pro) sale de aquí cuando el founder decida anunciarla. `CUSTOMER_DISPLAY_PROMOS` (promos en reposo, Pro) sale de aquí en
 * F3, con el carrusel y su precio. `GIFT_CARDS` (tarjetas de regalo, Pro) sale de aquí —y gana su
 * fila `{ key: 'giftCards', codes: ['GIFT_CARDS'] }` en «customers»; el texto ya está en billing.json— cuando el POS las
 * venda (fase 1b): en la 1a sólo existe el panel y anunciarla prometería algo que el POS todavía no hace.
 * `DEVICE_MENUS` (menú de cada aparato, Pro; Ruling 16) ya salió de aquí y tiene su fila en «sell» (Parte E, paso 4, 7-dic):
 * lo aplican ANDROID y WINDOWS desde la 2.25.26 e iOS desde la 1.15.12.
 * `BANKING_HUB` (hub «Bancos»: saldo en vivo, transferencias y SPEI) va aquí al revés: ya no se anuncia porque es legacy
 * (founder, 11-nov-2026; D35, 15-nov). Sigue en `includes` para quien entre por la liga directa.
 * `CHATBOT` (el chatbot del panel), igual: legacy (founder, 29-sep-2026: docs/agentes/legacy.md); la IA es el MCP.
 * 🔴 Esta lista NO esconde filas: sólo exime al código de «cada función aparece en alguna fila». Lo sin lanzar va SIN fila.
 */
export const FUNCIONES_SIN_LANZAR: readonly string[] = [
  'AGGREGATOR_PASSES',
  'CUSTOMER_DISPLAY_PROMOS',
  'GIFT_CARDS',
  'BANKING_HUB',
  'CHATBOT',
]

export const PLAN_COMPARISON: CategoriaDeComparacion[] = [
  {
    key: 'sell',
    rows: [
      { key: 'pos', values: TODOS },
      { key: 'menuOrders', values: TODOS },
      { key: 'deviceMenus', codes: ['DEVICE_MENUS'] },
      { key: 'tables', codes: ['TABLE_SERVICE'] },
      { key: 'kitchenDisplay', codes: ['KITCHEN_DISPLAY'] },
      { key: 'reservations', codes: ['RESERVATIONS'] },
      { key: 'onlineOrdering', codes: ['ONLINE_ORDERING'] },
      { key: 'upsell', codes: ['UPSELL'] },
      { key: 'upsellAi', codes: ['UPSELL_AI'] },
      { key: 'delivery', codes: ['DELIVERY_CHANNELS'] },
      { key: 'merchantRules', codes: ['MERCHANT_ROUTING_RULES'] },
    ],
  },
  {
    key: 'customers',
    rows: [
      { key: 'loyalty', codes: ['LOYALTY_PROGRAM'] },
      { key: 'referrals', codes: ['REFERRAL_PROGRAM'] },
      { key: 'promotions', codes: ['PROMOTIONS'] },
      { key: 'campaigns', codes: ['CUSTOMER_CAMPAIGNS'] },
      { key: 'googleReviews', codes: ['GOOGLE_REVIEW_REDIRECT'] },
    ],
  },
  {
    key: 'inventory',
    rows: [
      { key: 'inventoryBasic', values: TODOS },
      { key: 'priceLabels', codes: ['PRICE_LABELS'] },
      { key: 'productVariants', codes: ['PRODUCT_VARIANTS'] },
      { key: 'inventoryFifo', codes: ['INVENTORY_TRACKING'] },
      { key: 'autoReorder', codes: ['AUTO_REORDER'] },
      { key: 'serialized', codes: ['SERIALIZED_INVENTORY'] },
      { key: 'scale', codes: ['SCALE_INTEGRATION'] },
    ],
  },
  {
    key: 'money',
    rows: [
      { key: 'dailyReports', values: TODOS },
      { key: 'multiVenueView', values: TODOS },
      { key: 'reviewAlerts', codes: ['ADVANCED_REPORTS'] },
      { key: 'managerView', codes: ['ADVANCED_REPORTS'] },
      { key: 'reportsHistory', codes: ['ADVANCED_REPORTS'] },
      { key: 'cashCount', codes: ['CASH_RECONCILIATION'] },
      { key: 'bankReconciliation', codes: ['BANK_RECONCILIATION'] },
      { key: 'balance', codes: ['AVAILABLE_BALANCE'] },
      { key: 'exportTransactions', codes: ['TRANSACTION_EXPORT'] },
      { key: 'cfdi', codes: ['CFDI'] },
    ],
  },
  {
    key: 'team',
    rows: [
      { key: 'seats', values: { FREE: 'upTo2', PRO: 'unlimited', PREMIUM: 'unlimited' } },
      { key: 'auditLog', codes: ['VENUE_AUDIT_LOG'] },
      { key: 'staffPay', codes: ['SERVICE_PAY'] },
      { key: 'commissions', codes: ['COMMISSIONS'] },
      { key: 'attendance', codes: ['ATTENDANCE_TRACKING'] },
    ],
  },
  {
    key: 'ai',
    rows: [
      { key: 'aiAssistant', codes: ['AI_ASSISTANT_BUBBLE'] },
      { key: 'offline', codes: ['OFFLINE_LAN_HUB'] },
    ],
  },
]

/**
 * Categoría de cada código editable que no tiene fila en `PLAN_COMPARISON` (la del catálogo del SERVIDOR; la oferta pública
 * no la manda). ponytail: un código nuevo sin entrada cae en «sell»; si crecen, que `/public/plan-offer` mande su categoría.
 */
const CATEGORIA_SIN_FILA: Record<string, string> = { AREA_TICKETS: 'sell', VARIABLE_WEIGHT_BARCODE: 'sell' }

/**
 * La tabla con las listas del SERVIDOR: cada código editable (`featureNames`) sin fila escrita, y ya lanzado, gana una fila
 * generada con su nombre, al final de su categoría (Codex r4 N4). Sin listas, la tabla de siempre.
 */
export function comparacionConNombres(nombres?: Record<string, { es?: string; en?: string; fr?: string }>): CategoriaDeComparacion[] {
  if (!nombres) return PLAN_COMPARISON
  const conFila = new Set(PLAN_COMPARISON.flatMap(c => c.rows.flatMap(r => r.codes ?? [])))
  const sinFila = Object.keys(nombres).filter(code => !conFila.has(code) && !FUNCIONES_SIN_LANZAR.includes(code))
  return PLAN_COMPARISON.map(c => ({
    ...c,
    rows: [
      ...c.rows,
      ...sinFila
        .filter(code => (CATEGORIA_SIN_FILA[code] ?? 'sell') === c.key)
        .map(code => ({ key: code, codes: [code], nombres: nombres[code] })),
    ],
  }))
}

/** El texto de una fila: el nombre del SERVIDOR si es generada; si no, `plan.compare.rows.<key>`. */
export function nombreDeFila(fila: FilaDeComparacion, t: (key: string) => string, idioma?: string): string {
  if (!fila.nombres) return t(`plan.compare.rows.${fila.key}`)
  const lang = (['es', 'en', 'fr'] as const).find(l => idioma?.startsWith(l)) ?? 'es'
  return fila.nombres[lang] ?? fila.nombres.es ?? fila.key
}

/** «¿Desde qué plan va esta función?»: el de las listas del servidor (`usePlanDeFuncion`) o, por default, el mapa de hoy. */
export type TierDe = (code: string) => TierId | null

const rango = (id: TierId) => TIER_ORDER.indexOf(id)

/** ¿Qué dice la celda de `fila` para `tier`? Con código: del plan que la trae; sin código: su valor. */
export function valorDeCelda(fila: FilaDeComparacion, tier: TierComparado, tierDe: TierDe = getTierForFeature): ValorDeCelda {
  if (fila.values) return fila.values[tier]
  return (fila.codes ?? []).some(code => {
    const desde = tierDe(code)
    return desde != null && rango(tier) >= rango(desde)
  })
}

/**
 * ¿Los planes que se enseñan (por default los tres) dicen lo mismo en esta fila? Esas filas no ayudan a elegir: van en
 * una sola línea. Una fila con TEXTO («Ilimitados») nunca es común: en la línea de arriba sólo cabe «lo tienen», y
 * se perdería el valor (con Gratis oculta, «Usuarios» quedaría sin decir «Ilimitados»).
 */
export function esComun(
  fila: FilaDeComparacion,
  tiers: readonly TierComparado[] = TIERS_COMPARADOS,
  tierDe: TierDe = getTierForFeature,
): boolean {
  const [a, ...resto] = tiers.map(t => valorDeCelda(fila, t, tierDe))
  // Todas en «no» no es «todos la incluyen»: es que ninguno la trae (`nadieLaTrae`), y no se lista.
  return a === true && resto.every(v => v === a)
}

/** ¿Ningún plan que se enseña la trae? (una oferta la quitó de todos): no va en la línea de comunes ni en la tabla. */
export function nadieLaTrae(
  fila: FilaDeComparacion,
  tiers: readonly TierComparado[] = TIERS_COMPARADOS,
  tierDe: TierDe = getTierForFeature,
): boolean {
  return tiers.every(t => valorDeCelda(fila, t, tierDe) === false)
}

/** Planes libres D2-6: una columna de un plan de la v2, con SUS funciones y su tope de usuarios (`null` = sin tope). */
export interface PlanDeComparacion {
  id: string
  nombre: string
  features: string[]
  usuarios: number | null
}

/** La celda de una fila en un plan de la v2: lo que trae el plan, no el mapa de tiers (`upToN` lleva el tope como `count`). */
export function valorEnElPlan(fila: FilaDeComparacion, plan: PlanDeComparacion): ValorDeCelda {
  if (fila.key === 'seats') return plan.usuarios == null ? 'unlimited' : 'upToN'
  // Las filas sin código las traen todos los planes (`TODOS`): Gratis es el piso.
  if (fila.values) return fila.values.FREE
  return (fila.codes ?? []).some(code => plan.features.includes(code))
}

/** Lo que `tier` agrega sobre el plan de abajo (Pro sobre Free, Premium sobre Pro), por categoría. */
export function novedadesDelPlan(
  tier: 'PRO' | 'PREMIUM',
  tierDe: TierDe = getTierForFeature,
  categorias: CategoriaDeComparacion[] = PLAN_COMPARISON,
): { categoria: string; filas: FilaDeComparacion[] }[] {
  const abajo: TierComparado = tier === 'PRO' ? 'FREE' : 'PRO'
  return categorias
    .map(c => ({
      categoria: c.key,
      filas: c.rows.filter(f => {
        const aqui = valorDeCelda(f, tier, tierDe)
        return aqui !== false && aqui !== valorDeCelda(f, abajo, tierDe)
      }),
    }))
    .filter(c => c.filas.length > 0)
}

export interface BeneficioDelPlan {
  fila: FilaDeComparacion
  /** `true` o un sufijo de `plan.compare.values` («Ilimitados»). Nunca `false`: lo que no incluye no se lista. */
  valor: true | string
}

/**
 * TODO lo que incluye `tier`, por categoría: la lista del botón «Ver todos» de cada tarjeta. Sale del
 * mismo catálogo que la tabla, así que no puede prometer lo que el plan no da. Enterprise incluye todo
 * lo de Premium (sus extras propios —marca propia, API, SLA— viven en el catálogo de la tarjeta).
 */
export function beneficiosDelPlan(
  tier: TierId,
  tierDe: TierDe = getTierForFeature,
  categorias: CategoriaDeComparacion[] = PLAN_COMPARISON,
): { categoria: string; beneficios: BeneficioDelPlan[] }[] {
  const columna: TierComparado = tier === 'ENTERPRISE' ? 'PREMIUM' : tier
  return categorias
    .map(c => ({
      categoria: c.key,
      beneficios: c.rows.flatMap(fila => {
        const valor = valorDeCelda(fila, columna, tierDe)
        return valor === false ? [] : [{ fila, valor }]
      }),
    }))
    .filter(c => c.beneficios.length > 0)
}

/** Extras que no son funciones del catálogo (marca propia, API, SLA): sólo Enterprise los tiene. */
export const extrasDelPlan = (tier: PlanTierDef) => (tier.id === 'ENTERPRISE' ? tier.featureKeys.filter(k => !k.startsWith('all')) : [])

/** Cuántos beneficios lista la ventana: el número del botón «Ver todos (N)». */
export const totalDeBeneficios = (
  tier: PlanTierDef,
  tierDe: TierDe = getTierForFeature,
  categorias: CategoriaDeComparacion[] = PLAN_COMPARISON,
) => extrasDelPlan(tier).length + beneficiosDelPlan(tier.id, tierDe, categorias).reduce((n, c) => n + c.beneficios.length, 0)
