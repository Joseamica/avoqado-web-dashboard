/**
 * hz:433063d4:D18 · Lo que comparten el renglón del paquete, su hoja y el caso del folio: la lectura del folio, las cuentas del paquete y
 * qué hacer con un rechazo del SERVIDOR. Sin componentes (así la hoja y el caso no se importan entre sí).
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import i18next from 'i18next'

import { quedoEnDuda } from '@/pages/Commissions/envioUnico'
import { palabrasDelPaquete } from '@/pages/CreditPacks/palabrasDelPaquete'
import { esIdiomaEspanol, textoDelServidorConCodigo } from '@/pages/GiftCards/giftCardText'
import {
  codigoDelPaquete,
  getPaqueteDelFolio,
  paqueteDelFolioKey,
  type CobroDelPaquete,
  type DestinoEfectivo,
  type EstadoDelPaqueteEnElFolio,
  type PaqueteDelFolio,
} from '@/services/creditPackFolio.service'
import { Currency } from '@/utils/currency'

type T = (k: string, o?: any) => string

export const pesos = (cents: number) => Currency(cents / 100)

export const quedaAlRenglon = (p: PaqueteDelFolio) => Math.max(0, p.totalCents - p.devueltoCents)
export const estaVivo = (p: PaqueteDelFolio) => p.estado === 'ENTREGADO' || p.estado === 'RETENIDO'

/** Lo que el SERVIDOR manda en español (`etiqueta` de un cobro, `origen` de una devolución previa) y su clave de traducción; lo demás sale tal cual. */
const ETIQUETAS: Record<string, string> = {
  Efectivo: 'cash',
  Tarjeta: 'card',
  'Cartera digital': 'wallet',
  Transferencia: 'transfer',
  Cripto: 'crypto',
  Otro: 'other',
}
const ORIGENES: Record<string, string> = {
  Terminal: 'terminal',
  Panel: 'panel',
  'Por fuera': 'external',
  POS: 'pos',
  'Panel o POS': 'panelOrPos',
}
export const etiquetaDelCobro = (c: { etiqueta: string }, t: T) =>
  ETIQUETAS[c.etiqueta] ? t(`pack.labels.${ETIQUETAS[c.etiqueta]}`) : c.etiqueta
export const origenDeLaDevolucion = (origen: string, t: T) => (ORIGENES[origen] ? t(`pack.origins.${ORIGENES[origen]}`) : origen)

/** Una tarjeta cobrada en una terminal de Avoqado sólo vuelve a la tarjeta, con la tarjeta presente. Sin la marca del SERVIDOR (versión anterior), se infiere. */
export const seDevuelveEnLaTerminal = (c: CobroDelPaquete) =>
  c.seDevuelveEnLaTerminal ?? (c.porFuera && !c.destinos.some(d => d.destino === 'MISMO_MEDIO'))

/** Un cobro con tarjeta al que todavía le queda algo (venta o sólo propina) por registrar como «Ya se devolvió por fuera». */
export const cobroParaPorFuera = (c: CobroDelPaquete) => c.porFuera && c.quedanVentaCents + c.quedanPropinaCents > 0

type Formatos = { formatTime: (d: string) => string; formatDate: (d: string) => string; formatDateISO: (d: string) => string }

/**
 * El nombre de cada cobro en un selector: «Tarjeta ···4242 · 12:41» (con la fecha si no es el día del folio, en la zona del negocio) y, si
 * con eso dos siguen leyéndose igual, «· cobro de $135.00». Sin `at` (SERVIDOR anterior), como siempre. `conLoQueQueda` arma el texto
 * completo del renglón con el nombre.
 */
export function nombresDeCobros(
  cobros: CobroDelPaquete[],
  t: T,
  f: Formatos,
  diaDelFolio: string | undefined,
  conLoQueQueda: (c: CobroDelPaquete, nombre: string) => string,
): Map<string, string> {
  const nombre = (c: CobroDelPaquete, conTotal: boolean) => {
    const partes = [c.last4 ? t('pack.withLast4', { label: etiquetaDelCobro(c, t), last4: c.last4 }) : etiquetaDelCobro(c, t)]
    if (c.at) {
      if (diaDelFolio && f.formatDateISO(c.at) !== f.formatDateISO(diaDelFolio)) partes.push(f.formatDate(c.at))
      partes.push(f.formatTime(c.at))
    }
    if (conTotal && c.totalCents != null) partes.push(t('pack.paymentTotal', { total: pesos(c.totalCents) }))
    return partes.join(' · ')
  }
  const sinTotal = cobros.map(c => conLoQueQueda(c, nombre(c, false)))
  return new Map(
    cobros.map((c, i) => [
      c.paymentId,
      sinTotal.indexOf(sinTotal[i]) !== i || sinTotal.lastIndexOf(sinTotal[i]) !== i ? conLoQueQueda(c, nombre(c, true)) : sinTotal[i],
    ]),
  )
}

/**
 * A dónde va el dinero cuando NO regresa por el mismo medio (se dice en el botón): `null` si regresa como entró. Efectivo a un cobro en
 * efectivo y transferencia a una transferencia son el mismo medio.
 */
export function aDondeVaElDinero(destino: DestinoEfectivo, c: CobroDelPaquete): 'storeCredit' | 'cash' | 'transfer' | null {
  if (destino === 'SALDO_A_FAVOR') return 'storeCredit'
  if (destino === 'GAVETA' || destino === 'EFECTIVO_ESCOGIDO') return c.metodo === 'CASH' ? null : 'cash'
  if (destino === 'TRANSFERENCIA') return c.metodo === 'BANK_TRANSFER' ? null : 'transfer'
  return null
}

/** El destino con su nombre: el efectivo devuelto «por el mismo medio» se dice «Efectivo». */
export const nombreDelDestino = (destino: DestinoEfectivo, c: CobroDelPaquete, t: T) =>
  destino === 'MISMO_MEDIO' && c.metodo === 'CASH' ? t('pack.destinos.MISMO_MEDIO_CASH') : t(`pack.destinos.${destino}`)

/** Las clases del paquete cuando todas se cuentan (con compra, no ilimitado): cuántas trae y cuántas le quedan. */
export function clasesDelPaquete(p: PaqueteDelFolio): { total: number; restantes: number } | null {
  const c = p.compra
  if (!c || c.ilimitado || c.clases.length === 0 || c.clases.some(x => x.total == null || x.restantes == null)) return null
  return c.clases.reduce((s, x) => ({ total: s.total + (x.total ?? 0), restantes: s.restantes + (x.restantes ?? 0) }), {
    total: 0,
    restantes: 0,
  })
}

/** El `context` con que se cuenta: vacío = «clases» (o un SERVIDOR viejo, que no manda los tipos); «créditos» si algo no es clase. */
export function unidadDe(...paquetes: PaqueteDelFolio[]) {
  const tipos = paquetes.flatMap(p => p.compra?.productTypes ?? [])
  return tipos.length > 0 ? palabrasDelPaquete(tipos).unidad : {}
}

/** Lo que cambió en el folio y obliga a volver a leerlo antes de seguir. */
const REPINTAN = new Set([
  'PACK_NEW_REFUND',
  'PACK_CLASSES_CHANGED',
  'PACK_OVER_LINE',
  'PACK_OTHER_PACK_SHORT',
  'PACK_ALREADY_REFUNDED',
  'PACK_RULE_BROKEN',
  'PACK_CASE_CHANGED',
  'PACK_NOT_PAID',
  'PACK_EXTERNAL_DUPLICATE',
  'IDEMPOTENCY_KEY_REUSED',
])
export const pideRepintar = (err: unknown) => REPINTAN.has(codigoDelPaquete(err) ?? '')

/**
 * Salen del candado de la venta ANTES de reconocer la llave: pueden llegar aunque la operación con esa llave YA se haya escrito
 * (`rechazoDeSaldo.ts` del SERVIDOR, que por eso no los disfraza). Cuentan como duda.
 */
const PUEDEN_YA_ESTAR_ESCRITOS = new Set(['REFUND_AUTHORITY_UNAVAILABLE', 'REFUND_AUTHORITY_CHANGED', 'ORDER_LOCK_SCOPE_TOO_LARGE'])

/** No se sabe cómo terminó: sin respuesta, tiempo agotado, 5xx, «en curso», o un rechazo que pudo llegar con lo ya escrito. */
export const quedoEnDudaElPaquete = (err: unknown) => quedoEnDuda(err) || PUEDEN_YA_ESTAR_ESCRITOS.has(codigoDelPaquete(err) ?? '')

/**
 * Un rechazo definitivo (un 4xx, también envuelto en STORE_CREDIT_REJECTED) no escribió nada: el siguiente intento lleva llave NUEVA, porque
 * una llave queda atada a su cuerpo (como en Stripe). Sólo en duda se reusa la misma, para que el SERVIDOR devuelva lo que ya hizo y no lo
 * haga dos veces.
 */
export const llaveNuevaTras = (err: unknown) => !quedoEnDudaElPaquete(err)

/**
 * En duda, lo que pinta el folio puede ser viejo (la devolución pudo entrar): se vuelve a leer el paquete y la cuenta. La foto de una hoja
 * abierta es aparte: su reintento con la misma llave no cambia.
 */
export function releerSiQuedoEnDuda(qc: QueryClient, venueId: string, orderId: string, err: unknown) {
  if (!quedoEnDudaElPaquete(err)) return
  void qc.invalidateQueries({ queryKey: paqueteDelFolioKey(venueId, orderId) })
  void qc.invalidateQueries({ queryKey: ['order', venueId, orderId] })
}

/** Los rechazos con datos: el SERVIDOR los manda en `details` con el nombre de su hueco en la tabla de errores (`n`, `quién`, `hh:mm`, `folio`). */
const DATOS_DEL_TEXTO: Record<string, Record<string, string>> = {
  PACK_OVER_LINE: { n: 'n' },
  PACK_OTHER_PACK_SHORT: { n: 'n' },
  PACK_EXTERNAL_DUPLICATE: { quién: 'quien', 'hh:mm': 'hora' },
  PACK_PURCHASE_IN_FOLIO: { folio: 'folio' },
}

/** El texto de un rechazo traducido por su código, con sus datos si los lleva; `undefined` si falta la traducción o algún dato. */
function porCodigo(code: string, err: unknown, t: T): string | undefined {
  if (!i18next.exists(`orders:pack.errors.codes.${code}`)) return undefined
  const huecos = DATOS_DEL_TEXTO[code]
  if (!huecos) return t(`pack.errors.codes.${code}`)
  const details = (err as { response?: { data?: { details?: Record<string, unknown> } } } | null)?.response?.data?.details
  const datos = Object.fromEntries(Object.entries(huecos).map(([delServidor, delTexto]) => [delTexto, details?.[delServidor]]))
  return Object.values(datos).every(v => typeof v === 'string' || typeof v === 'number') ? t(`pack.errors.codes.${code}`, datos) : undefined
}

/** El texto de un rechazo: el del SERVIDOR (con el panel en otro idioma, su traducción por código si la hay); si no, duda, permiso o genérico. */
export function textoDelRechazo(err: unknown, t: T): string {
  const code = codigoDelPaquete(err)
  const traducido = code && !esIdiomaEspanol() ? porCodigo(code, err, t) : undefined
  if (traducido) return traducido
  const delServidor = textoDelServidorConCodigo(err)
  if (delServidor) return delServidor
  if (quedoEnDuda(err)) return t('pack.errors.unknown')
  return t((err as { response?: { status?: number } } | null)?.response?.status === 403 ? 'pack.errors.forbidden' : 'pack.errors.generic')
}

// ── Lectura del folio ────────────────────────────────────────────────────

/** Cada cuánto se vuelve a leer el folio con la cuenta abierta (TanStack lo pausa con la pestaña oculta). */
const CADA_CUANTO_SE_RELEE_MS = 20_000

/** `sondear`: sólo UN lector por cuenta lo pide (el caso del folio); así una devolución de la terminal aparece sin recargar. */
export function useEstadoDelPaquete(venueId: string, orderId: string, opciones?: { sondear?: boolean }) {
  const porDefecto = useQueryClient().getDefaultOptions().queries?.retry ?? 3
  return useQuery({
    queryKey: paqueteDelFolioKey(venueId, orderId),
    queryFn: () => getPaqueteDelFolio(venueId, orderId),
    enabled: !!venueId && !!orderId,
    refetchInterval: opciones?.sondear ? CADA_CUANTO_SE_RELEE_MS : false,
    // Un 403 (sin orders:read) no se arregla reintentando; lo demás, los reintentos de siempre.
    retry: (intentos, err) => {
      if ((err as { response?: { status?: number } } | null)?.response?.status === 403) return false
      return typeof porDefecto === 'function'
        ? porDefecto(intentos, err)
        : typeof porDefecto === 'number'
          ? intentos < porDefecto
          : porDefecto
    },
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

/** La marca de «guardé yo»: la hora de la última lectura del folio al guardar. Mientras no haya una lectura NUEVA, nadie opera sobre números viejos. */
const guardadoKey = (venueId: string, orderId: string) => ['creditPackFolioGuardado', venueId, orderId] as const

function marcarGuardado(qc: QueryClient, venueId: string, orderId: string) {
  const leidoEn = qc.getQueryState(paqueteDelFolioKey(venueId, orderId))?.dataUpdatedAt ?? 0
  const previa = qc.getQueryData<number>(guardadoKey(venueId, orderId))
  // Si ya espera una lectura nueva, se conserva la marca más vieja.
  if (previa !== undefined && leidoEn <= previa) return
  qc.setQueryData(guardadoKey(venueId, orderId), leidoEn)
}

/**
 * Después de guardar yo: el folio se vuelve a leer y, hasta que llegue esa lectura, los botones del paquete (renglón y caso) quedan
 * apagados con «Actualizando…»; si la lectura falla, siguen apagados y la línea ofrece «Reintentar». Lo que cargó otra persona o el foco
 * de la ventana no apaga nada: sólo la lectura que sigue a MI guardado. Nunca se manda como «visto» lo que la pantalla no enseñó.
 */
export function trasGuardar(qc: QueryClient, venueId: string, orderId: string, paymentId?: string) {
  marcarGuardado(qc, venueId, orderId)
  void qc.invalidateQueries({ queryKey: paqueteDelFolioKey(venueId, orderId) })
  void qc.invalidateQueries({ queryKey: ['order', venueId, orderId] })
  void qc.invalidateQueries({ queryKey: ['payments', venueId] })
  if (paymentId) {
    void qc.invalidateQueries({ queryKey: ['payment', paymentId] })
    void qc.invalidateQueries({ queryKey: ['refunds', paymentId] })
  }
}

/** ¿El folio espera la lectura que sigue a mi guardado (`actualizando`) o esa lectura falló (`fallo`)? Con cualquiera, los botones se apagan. */
export function useFolioAlDia(venueId: string, orderId: string): { actualizando: boolean; fallo: boolean } {
  const lectura = useEstadoDelPaquete(venueId, orderId)
  const { data: leidoAlGuardar } = useQuery({
    queryKey: guardadoKey(venueId, orderId),
    queryFn: () => null as number | null,
    enabled: false,
    staleTime: Infinity,
  })
  const esperando = leidoAlGuardar != null && lectura.dataUpdatedAt <= leidoAlGuardar
  const fallo = esperando && lectura.isError && !lectura.isFetching
  return { actualizando: esperando && !fallo, fallo }
}
