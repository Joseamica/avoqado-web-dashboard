// Lectura PÚBLICA de la oferta vigente de planes: `GET /api/v1/public/plan-offer`.
// 🔴 `publicApi` (sin credenciales), igual que launchOffer.service: el router público responde `Access-Control-Allow-Origin: *`.
import { publicApi } from '@/api'

/** Copia del tipo del SERVIDOR (`planesPublicos.ts`). Dinero en CENTAVOS. */
export interface PrecioPublico {
  netCents: number
  grossCents: number
}
export interface PlanDeLaOferta {
  displayName: string
  onSale: boolean
  requiresCard: boolean
  trialDays: number
  /** Funciones (códigos editables) que trae el plan. Opcional: un servidor anterior no lo manda. */
  features?: string[]
  monthly: PrecioPublico
  annual: PrecioPublico
}
/** Planes libres: un plan de la v2 como lo ve cualquiera (copia de `PlanPublico` del SERVIDOR). Gratis va sin precios. */
export interface PlanPublico {
  id: string
  displayName: string
  rango: number
  features: string[]
  /** Tope de usuarios; `null` = sin tope. */
  usuarios: number | null
  monthly: PrecioPublico | null
  annual: PrecioPublico | null
  requiresCard: boolean
  trialDays: number | null
}
export interface PlanesPublicos {
  /** Número de la vigente SÓLO si la publicó el editor (≥ 2); `null` con la v1, el respaldo o sin versiones. */
  offerVersion: number | null
  FREE: { displayName: string; features?: string[] }
  PRO: PlanDeLaOferta
  PREMIUM: PlanDeLaOferta
  /** Nombre de cada función editable por idioma. Opcional (servidor anterior). */
  featureNames?: Record<string, { es?: string; en?: string; fr?: string }>
  /** Funciones destacadas por giro, en el orden de las viñetas. Opcional (servidor anterior). */
  destacadasPorGiro?: Record<string, string[]>
  /** Planes libres, sólo con una v2 vigente: los planes a la venta por rango, más el oculto de la liga de quien abre la página. */
  planes?: PlanPublico[]
}

const esEntero = (n: unknown, minimo: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= minimo
const precioValido = (p: any) => !!p && esEntero(p.netCents, 1) && esEntero(p.grossCents, 1)
const planValido = (p: any, exigeNombre: boolean) =>
  !!p &&
  typeof p.displayName === 'string' &&
  (!exigeNombre || p.displayName.trim().length > 0) &&
  typeof p.onSale === 'boolean' &&
  typeof p.requiresCard === 'boolean' &&
  esEntero(p.trialDays, 0) &&
  precioValido(p.monthly) &&
  precioValido(p.annual)

/** El 200 también se valida: lo que no cuadra con el contrato es «sin dato», nunca «$0» ni un nombre vacío. */
function validar(body: any): PlanesPublicos {
  const data = body?.data
  const v = data?.offerVersion
  const exigeNombre = typeof v === 'number' && v >= 2
  const ok =
    body?.success === true &&
    !!data &&
    (v === null || typeof v === 'number') &&
    typeof data.FREE?.displayName === 'string' &&
    (!exigeNombre || data.FREE.displayName.trim().length > 0) &&
    planValido(data.PRO, exigeNombre) &&
    planValido(data.PREMIUM, exigeNombre)
  if (!ok) throw new Error('plan-offer inválida')
  return data as PlanesPublicos
}

const listaDeCodigos = (x: unknown): string[] | undefined =>
  Array.isArray(x) && x.every(c => typeof c === 'string') ? (x as string[]) : undefined

const ID_DE_PLAN = /^[A-Z][A-Z0-9_]{1,23}$/
const planPublicoValido = (p: any): boolean =>
  !!p &&
  typeof p.id === 'string' &&
  ID_DE_PLAN.test(p.id) &&
  typeof p.displayName === 'string' &&
  p.displayName.trim().length > 0 &&
  esEntero(p.rango, 0) &&
  listaDeCodigos(p.features) !== undefined &&
  (p.usuarios === null || esEntero(p.usuarios, 1)) &&
  // Gratis no lleva precios; un plan de pago lleva los dos (como el SERVIDOR: Codex D1 código r1 #5).
  (p.id === 'FREE' ? p.monthly === null && p.annual === null : precioValido(p.monthly) && precioValido(p.annual)) &&
  typeof p.requiresCard === 'boolean' &&
  (p.trialDays === null || esEntero(p.trialDays, 0))

/** Los campos de funciones son aditivos: si faltan o vienen mal formados se quitan (se decide como hoy), nunca tumban la oferta. */
function sanear(data: PlanesPublicos): PlanesPublicos {
  const out: any = { ...data }
  for (const t of ['FREE', 'PRO', 'PREMIUM'] as const) {
    const features = listaDeCodigos((data[t] as any).features)
    const { features: _viejo, ...resto } = data[t] as any
    out[t] = features ? { ...resto, features } : resto
  }
  const nombres = (data as any).featureNames
  if (nombres && typeof nombres === 'object' && !Array.isArray(nombres)) out.featureNames = nombres
  else delete out.featureNames
  const dest = (data as any).destacadasPorGiro
  if (dest && typeof dest === 'object' && !Array.isArray(dest)) {
    out.destacadasPorGiro = Object.fromEntries(Object.entries(dest).flatMap(([g, l]) => (listaDeCodigos(l) ? [[g, l]] : [])))
  } else delete out.destacadasPorGiro
  // Planes libres: la escalera entera o nada. Un plan mal formado quita la lista y todo se decide como hoy (una escalera a medias
  // mentiría el orden y los precios).
  const planes = (data as any).planes
  if (Array.isArray(planes) && planes.every(planPublicoValido)) out.planes = planes
  else delete out.planes
  return out
}

export const planOfferService = {
  /** Lanza ante cualquier respuesta que no sea 200 válido (503 = oferta dañada, 404 incluido): quien lo usa decide «sin dato». */
  async get(liga?: string): Promise<PlanesPublicos> {
    // Con la liga de un plan oculto, el SERVIDOR agrega ese plan a `planes` (y contesta `no-store`).
    const response = liga
      ? await publicApi.get('/api/v1/public/plan-offer', { params: { liga } })
      : await publicApi.get('/api/v1/public/plan-offer')
    return sanear(validar(response.data))
  },
}
