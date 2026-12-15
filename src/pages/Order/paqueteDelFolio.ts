/**
 * hz:433063d4:D18 · Lo que comparten el renglón del paquete, su hoja y el caso del folio: la lectura del folio, las cuentas del paquete y
 * qué hacer con un rechazo del SERVIDOR. Sin componentes (así la hoja y el caso no se importan entre sí).
 */
import { useQuery, type QueryClient } from '@tanstack/react-query'
import i18next from 'i18next'

import { quedoEnDuda } from '@/pages/Commissions/envioUnico'
import { esIdiomaEspanol, textoDelServidorConCodigo } from '@/pages/GiftCards/giftCardText'
import {
  codigoDelPaquete,
  getPaqueteDelFolio,
  paqueteDelFolioKey,
  type EstadoDelPaqueteEnElFolio,
  type PaqueteDelFolio,
} from '@/services/creditPackFolio.service'
import { Currency } from '@/utils/currency'

type T = (k: string, o?: any) => string

export const pesos = (cents: number) => Currency(cents / 100)

export const quedaAlRenglon = (p: PaqueteDelFolio) => Math.max(0, p.totalCents - p.devueltoCents)
export const estaVivo = (p: PaqueteDelFolio) => p.estado === 'ENTREGADO' || p.estado === 'RETENIDO'

/** Las clases del paquete cuando todas se cuentan (con compra, no ilimitado): cuántas trae y cuántas le quedan. */
export function clasesDelPaquete(p: PaqueteDelFolio): { total: number; restantes: number } | null {
  const c = p.compra
  if (!c || c.ilimitado || c.clases.length === 0 || c.clases.some(x => x.total == null || x.restantes == null)) return null
  return c.clases.reduce((s, x) => ({ total: s.total + (x.total ?? 0), restantes: s.restantes + (x.restantes ?? 0) }), {
    total: 0,
    restantes: 0,
  })
}

/** Lo que cambió en el folio y obliga a volver a leerlo antes de seguir. */
const REPINTAN = new Set([
  'PACK_NEW_REFUND',
  'PACK_CLASSES_CHANGED',
  'PACK_OVER_LINE',
  'PACK_ALREADY_REFUNDED',
  'PACK_RULE_BROKEN',
  'PACK_CASE_CHANGED',
  'PACK_NOT_PAID',
  'PACK_EXTERNAL_DUPLICATE',
  'IDEMPOTENCY_KEY_REUSED',
])
export const pideRepintar = (err: unknown) => REPINTAN.has(codigoDelPaquete(err) ?? '')

/** El texto de un rechazo: el del SERVIDOR (con el panel en otro idioma, su traducción por código si la hay); si no, duda, permiso o genérico. */
export function textoDelRechazo(err: unknown, t: T): string {
  const code = codigoDelPaquete(err)
  if (code && !esIdiomaEspanol() && i18next.exists(`orders:pack.errors.codes.${code}`)) return t(`pack.errors.codes.${code}`)
  const delServidor = textoDelServidorConCodigo(err)
  if (delServidor) return delServidor
  if (quedoEnDuda(err)) return t('pack.errors.unknown')
  return t((err as { response?: { status?: number } } | null)?.response?.status === 403 ? 'pack.errors.forbidden' : 'pack.errors.generic')
}

// ── Lectura del folio ────────────────────────────────────────────────────

export function useEstadoDelPaquete(venueId: string, orderId: string) {
  return useQuery({
    queryKey: paqueteDelFolioKey(venueId, orderId),
    queryFn: () => getPaqueteDelFolio(venueId, orderId),
    enabled: !!venueId && !!orderId,
  })
}

/** Vuelve a leer el folio (el panel lo repinta) y devuelve lo de ahora. */
export async function releerPaquete(qc: QueryClient, venueId: string, orderId: string): Promise<EstadoDelPaqueteEnElFolio> {
  void qc.invalidateQueries({ queryKey: ['order', venueId, orderId] })
  return qc.fetchQuery({
    queryKey: paqueteDelFolioKey(venueId, orderId),
    queryFn: () => getPaqueteDelFolio(venueId, orderId),
    staleTime: 0,
  })
}

/** Después de guardar: el paquete, la cuenta y los cobros se vuelven a leer. */
export function trasGuardar(qc: QueryClient, venueId: string, orderId: string, paymentId?: string) {
  void qc.invalidateQueries({ queryKey: paqueteDelFolioKey(venueId, orderId) })
  void qc.invalidateQueries({ queryKey: ['order', venueId, orderId] })
  void qc.invalidateQueries({ queryKey: ['payments', venueId] })
  if (paymentId) {
    void qc.invalidateQueries({ queryKey: ['payment', paymentId] })
    void qc.invalidateQueries({ queryKey: ['refunds', paymentId] })
  }
}
