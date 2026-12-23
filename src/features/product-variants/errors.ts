import type { TFunction } from 'i18next'
import { textoDelServidor } from '@/utils/apiError'
import type { PlanQueTrae } from '@/hooks/usePlanQueTrae'

type Resp = { response?: { status?: number; data?: unknown } }
const cuerpo = (err: unknown) => {
  const d = (err as Resp | null)?.response?.data
  return d && typeof d === 'object' ? (d as Record<string, unknown>) : undefined
}

/** El candado de plan responde 403 en INGLÉS y sin `code` (contrato §0): se reconoce por `featureCode`. Incluye vencido/suspendido. */
export function esCandadoDeVariantes(err: unknown): boolean {
  return (err as Resp | null)?.response?.status === 403 && cuerpo(err)?.featureCode === 'PRODUCT_VARIANTS'
}

export function codigoDelError(err: unknown): string | undefined {
  const c = cuerpo(err)?.code
  return typeof c === 'string' ? c : undefined
}

/** El texto para un toast, siempre en el idioma del usuario: nunca el `message` de axios ni el inglés de un 403. */
/** `planes` = lo que da `usePlanQueTrae()('PRODUCT_VARIANTS')`: los planes que la traen según la versión vigente (`null` = ninguno). */
export function mensajeDeVariantes(err: unknown, t: TFunction, planes: PlanQueTrae): string {
  const r = (err as Resp | null)?.response
  if (esCandadoDeVariantes(err)) return planes ? t('variants:errors.planRequired', { planes: planes.planes }) : t('billing:featureGate.notInPlans')
  if (r?.status === 403) return t('variants:errors.noPermission')
  if (!r) return t('variants:errors.network')
  return textoDelServidor(err) ?? t('variants:errors.generic')
}
