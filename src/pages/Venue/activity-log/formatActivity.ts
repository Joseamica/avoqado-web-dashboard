/**
 * Lógica de presentación de la bitácora de actividad.
 *
 * Vive aparte del componente porque son decisiones que se prueban sin montar
 * React: qué identificador se puede leer, qué dato se oculta, cómo se corta
 * la lista por días.
 */

import { includesNormalized } from '@/lib/utils'
import { pasoConDinero } from '@/pages/WorkOrders/ficha/pasoConDinero'
import { esCorreoDeRelleno, SIN_CORREO } from '@/utils/correoDeRelleno'
import { Currency } from '@/utils/currency'

// ── Identificadores ───────────────────────────────────────────────────────────

const CUID_RE = /^c[a-z0-9]{20,32}$/i
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * ¿Es un identificador interno que a una persona no le dice nada?
 *
 * 🔴 Importa porque `entityId` NO siempre es un id: `PERMISSION_DENIED` guarda
 * ahí el NOMBRE del permiso (`settlements:read`). Cortar eso a 8 caracteres
 * producía "#settleme" — el defecto que se ve en la pantalla de producción.
 */
export function isOpaqueId(value: string): boolean {
  return CUID_RE.test(value) || UUID_RE.test(value)
}

export interface FormattedEntityId {
  text: string
  /** El nombre de alguien (`personas`): va con la letra de siempre, no con la de un código. */
  isName?: boolean
  /** true ⇒ hay que ofrecer el valor completo (tooltip / copiar) */
  truncated: boolean
}

export function formatEntityId(entityId: string | null | undefined, personas?: Record<string, string>): FormattedEntityId | null {
  const value = entityId?.trim()
  if (!value) return null
  const nombre = personas?.[value]
  if (typeof nombre === 'string' && nombre) return { text: nombre, truncated: false, isName: true }
  if (isOpaqueId(value)) return { text: `${value.slice(0, 8)}…`, truncated: true }
  return { text: value, truncated: false }
}

// ── Redacción (defensa en profundidad) ────────────────────────────────────────

// Permisos 4e-3 (hz:1c2e2347:D7): `auth(?!or)` deja leer `authorizedBy…`; `authorization` sigue tapando el código del banco.
const SENSITIVE_KEY_RE =
  /pass(word)?|secret|token|api[-_]?key|authorization|auth(?!or)|cvv|clabe|\bpan\b|card[-_]?number|account[-_]?number|private[-_]?key/i

export const REDACTED = '••• redacted'

export function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => (SENSITIVE_KEY_RE.test(k) ? [k, REDACTED] : [k, redactSensitive(v)])),
    )
  }
  return value
}

// ── Detalle expandido ─────────────────────────────────────────────────────────

/** Palabras que dependen del idioma; se inyectan para no acoplar el módulo a i18next. */
export type WordFn = (word: 'yes' | 'no' | 'empty') => string

const isOpaqueIdString = (v: unknown): v is string => typeof v === 'string' && isOpaqueId(v)

// Un correo interno de relleno (persona agregada sólo con PIN) nunca se enseña: ni suelto, ni en una lista, ni dentro de un objeto.
const sinRelleno = (_k: string, v: unknown) => (typeof v === 'string' && esCorreoDeRelleno(v) ? SIN_CORREO : v)

export function formatDetailValue(value: unknown, word: WordFn): string {
  if (value === null || value === undefined || value === '') return word('empty')
  // El cierre de caja sin internet guarda `isOfflineReplay: 'true'`, como texto.
  if (typeof value === 'boolean' || value === 'true' || value === 'false') return String(value) === 'true' ? word('yes') : word('no')
  if (Array.isArray(value)) {
    if (value.length === 0) return word('empty')
    // hz:nube0000:na9a2722: una lista de ids internos (`orderDiscountIds`) no le dice nada a una persona; cuántos son, sí.
    if (value.every(isOpaqueIdString)) return String(value.length)
    if (value.every(v => typeof v === 'string' || typeof v === 'number')) return value.map(v => sinRelleno('', v)).join(', ')
    return JSON.stringify(value, sinRelleno)
  }
  if (typeof value === 'object') {
    // Lo mismo con un mapa por id (`porDescuento: { <id>: 2 }`): se dice de cuántos es.
    const keys = Object.keys(value as Record<string, unknown>)
    if (keys.length > 0 && keys.every(isOpaqueId)) return String(keys.length)
    return JSON.stringify(value, sinRelleno)
  }
  return String(sinRelleno('', value))
}

export interface DetailRow {
  key: string
  label: string
  value: string
}

/** Llaves que guardan QUÉ campos cambiaron, con su nombre de código (hz:2d85d6fc:D16). */
const LISTAS_DE_CAMPOS = ['fields', 'updatedFields', 'changedKeys', 'changed', 'changes', 'campos']

/**
 * Convierte el `data` crudo en pares legibles.
 *
 * El JSON crudo en inglés dentro de una pantalla en español era la mitad del
 * problema: `{"hasPermissionSet": false}` no se lee, "Tiene conjunto de
 * permisos · No" sí.
 */
export function toDetailRows(
  data: unknown,
  labelOf: (key: string) => string | null,
  word: WordFn,
  /**
   * Nombre de un valor conocido de ese campo (`camino: 'cancelOrder'` → «Cancelar la cuenta en el POS», hz:nube0000:na9a2722).
   * `null` = no lo conoce y se muestra como viene: un valor nuevo del servidor nunca se esconde.
   */
  valueOf?: (key: string, value: string) => string | null,
): DetailRow[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  const safe = redactSensitive(data) as Record<string, unknown>
  const named = (key: string, value: unknown) => (typeof value === 'string' && value !== '' ? (valueOf?.(key, value) ?? value) : value)
  const esDato = (v: unknown) => v === null || typeof v !== 'object'
  const esObjeto = (v: unknown, cabe: (x: unknown) => boolean) =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length > 0 &&
    Object.entries(v).every(([k, x]) => !isOpaqueId(k) && cabe(x))
  const esPlano = (v: unknown): v is Record<string, unknown> => esObjeto(v, esDato)
  const esRenglon = (v: unknown): v is object => esObjeto(v, x => esDato(x) || esPlano(x))
  const plano = (v: Record<string, unknown>) =>
    Object.entries(v)
      .map(([k, x]) => `${labelOf(k) ?? k}: ${textOf(k, x)}`)
      .join(' · ')
  // Un renglón de una lista (`ingredients`, `comandas`, `items` de cocina). Su id interno no le dice nada a una persona y no se pinta. Lo
  // suyo va primero y lo anidado (`hoy`) al final: la base ordena las llaves por su largo y lo ponía antes del nombre.
  const renglon = (v: object) =>
    Object.entries(v)
      .filter(([k, x]) => !isOpaqueIdString(named(k, x)))
      .sort(([, a], [, b]) => Number(esPlano(a)) - Number(esPlano(b)))
      .map(([k, x]) => (esPlano(x) ? `${labelOf(k) ?? k} (${plano(x)})` : `${labelOf(k) ?? k}: ${textOf(k, x)}`))
      .join(' · ')
  const textOf = (key: string, value: unknown): string => {
    // `…Cents` llega en centavos (convención del servidor). Con etiqueta, ésta
    // dice «(MXN)» y el valor va en pesos; sin etiqueta se queda crudo, porque
    // el nombre del campo que se ve sigue diciendo «Cents».
    if (/Cents$/.test(key) && typeof value === 'number' && labelOf(key)) return (value / 100).toFixed(2)
    if (Array.isArray(value) && value.length > 0 && value.every(esRenglon)) {
      return value.map(renglon).filter(Boolean).join('; ') || String(value.length)
    }
    if (Array.isArray(value)) {
      const nombres = value.map(v => named(key, v))
      // Una lista de ids internos dice cuántos son; si alguno tiene nombre, los nombres y el código corto de los demás.
      if (value.length > 0 && value.every(isOpaqueIdString)) {
        return nombres.every((n, i) => n === value[i]) ? String(value.length) : nombres.map(n => formatEntityId(n as string)?.text).join(', ')
      }
      // Sólo lo que parece nombre de campo: una frase con «:» o «.» la tomaría i18next como otra llave.
      const campo = (n: unknown) => (typeof n === 'string' && /^\w+$/.test(n) ? (labelOf(n) ?? n) : n)
      return formatDetailValue(LISTAS_DE_CAMPOS.includes(key) ? nombres.map(campo) : nombres, word)
    }
    // Un solo nivel (`antes`, `despues`) se lee igual que el resto del detalle; lo más hondo y los mapas por id, como están.
    if (esPlano(value)) return plano(value)
    return formatDetailValue(named(key, value), word)
  }
  // Sin traducción se muestra el nombre crudo del campo, nunca la clave i18n
  // ("detailKeys.loQueSea"). Quién decide eso es el llamador, que es el único
  // que sabe bajo qué prefijo vive la clave.
  // hz:0e9fdf20:D1: el id de algo cuyo folio va al lado (`cancelledOrderId` y `cancelledOrderNumber`) no se pinta, como en un renglón.
  return Object.entries(safe)
    .filter(([key, value]) => !(/Id$/.test(key) && isOpaqueIdString(named(key, value)) && safe[key.replace(/Id$/, 'Number')]))
    .map(([key, value]) => ({ key, label: labelOf(key) ?? key, value: textOf(key, value) }))
}

/**
 * `valueOf` de `toDetailRows` sacado de `activityLog.detailValues` del idioma activo. Un valor puede traer `:` o `.`
 * (`payCashOrder:cola`), que i18next toma como espacio de nombres o anidación (y lo hace también por dentro del mapa con
 * `returnObjects`: salía «cola»). Por eso en el JSON esos signos se escriben `_` (`payCashOrder_cola`) y aquí se buscan igual.
 */
export const detailValueKey = (value: string) => value.replace(/[:.]/g, '_')

/**
 * Valores que ya tienen nombre en otra pantalla: se leen de ahí, con las mismas palabras y sin copiarlos en `detailValues`
 * (hz:bbceb700:D11). Va por campo o por `campo_Entidad`, `*` es el valor, y lo de `detailValues` manda.
 */
const EN_OTRA_PANTALLA: Record<string, string> = {
  unit: 'inventory:units.*',
  oldUnit: 'inventory:units.*',
  newUnit: 'inventory:units.*',
  reasonCode: 'inventory:waste.reasons.*.label',
  originalMethod: 'payment:receipt.methods.*',
  refundMethod: 'payment:receipt.methods.*',
  method_Order: 'payment:receipt.methods.*',
  method_Payment: 'payment:receipt.methods.*',
  method_WorkOrder: 'payment:receipt.methods.*',
  reason_Payment: 'payment:refund.reasons.*',
  source_Payment: 'payment:sources.*',
  method_Reservation: 'reservations:detail.checkInMethod.*',
  status_Reservation: 'reservations:status.*',
  scope_Discount: 'promotions:discounts.form.scopes.*',
  type_Discount: 'promotions:discounts.form.types.*',
  status_TerminalPaymentRequest: 'tpv:paymentRelease.status.*',
  previousStatus_TerminalPaymentRequest: 'tpv:paymentRelease.status.*',
  priorStatus: 'tpv:paymentRelease.status.*',
  role: 'organization:terminals.staffAccess.roles.*',
  userRole: 'organization:terminals.staffAccess.roles.*',
  authorizerRole: 'organization:terminals.staffAccess.roles.*',
  requesterRole: 'organization:terminals.staffAccess.roles.*',
  source: 'orders:drawer.sources.*',
  // Las funciones se llaman como en «Tu plan». Los planes (`PLAN_PRO`) van en `detailValues`.
  featureCode: 'billing:hybrid.featureNames.*',
}

/** Los campos que guardan la clave de un plan. `tier` no: también lo usan los referidos (`TIER_2`). */
const CAMPOS_DEL_PLAN = ['planId', 'planTier', 'planQueTermina']

/**
 * Se pide sólo el texto que toca. Pedir la lista entera (`returnObjects`) la traducía completa en cada renglón: con ~370 valores,
 * una página tardaba 104 ms; así, 7 (medido).
 */
export function detailValueOf(
  t: (key: string, opts?: Record<string, unknown>) => unknown,
  entidad?: string | null,
): (key: string, value: string) => string | null {
  const textoDe = (ruta: string) => {
    const texto = t(ruta, { defaultValue: '' })
    return typeof texto === 'string' && texto !== '' && texto !== ruta ? texto : null
  }
  // El founder crea planes y su clave no trae nombre: `BASICO_2` es otro «Básico» (la clave ya estaba usada) y `PRO_ESPECIAL`, «Pro
  // Especial». El contador es de una o dos cifras; un año (`CLASICO_2025`) es parte del nombre.
  const nombreDelPlan = (id: string) => {
    if (!/^[A-Z][A-Z0-9_]{1,23}$/.test(id)) return null
    const base = id.replace(/_\d{1,2}$/, '')
    return (
      textoDe(`activityLog.detailValues.planId.${base}`) ??
      base
        .split('_')
        .map(palabra => palabra.charAt(0) + palabra.slice(1).toLowerCase())
        .join(' ')
    )
  }
  return (key, value) => {
    const code = detailValueKey(value)
    const nombreEn = (campo: string) =>
      textoDe(`activityLog.detailValues.${campo}.${code}`) ??
      (Object.prototype.hasOwnProperty.call(EN_OTRA_PANTALLA, campo) ? textoDe(EN_OTRA_PANTALLA[campo].replace('*', () => code)) : null)
    const campo = key === 'featureCodes' ? 'featureCode' : key
    // Un valor que sólo se traduce en una entidad (`OTHER` al cancelar el plan) va en `clave_Entidad`, como las etiquetas.
    return nombreEn(`${campo}_${entidad}`) ?? nombreEn(campo) ?? (CAMPOS_DEL_PLAN.includes(campo) ? nombreDelPlan(value) : null)
  }
}

const ISO_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * `detailValueOf` + quién es cada id: el SERVIDOR manda `personas` (id de la membresía → nombre) y decide qué llaves
 * llevan nombre. Con un SERVIDOR viejo no llega y el detalle sale como viene.
 *
 * Y una fecha con hora (`…T…Z`) sale con `formatDateTime`, el del negocio; un día suelto (`2026-12-20`) se queda como viene,
 * salvo los de un encargo (su entrega, «Queda de pagar el»): salen con `formatCalendarDate`, que no los pasa por la zona.
 */
export function detailValueWithPeopleOf(
  t: (key: string, opts?: Record<string, unknown>) => unknown,
  personas?: Record<string, string>,
  formatDateTime?: (iso: string) => string,
  entidad?: string | null,
  formatCalendarDate?: (iso: string) => string,
): (key: string, value: string) => string | null {
  const valueOf = detailValueOf(t, entidad)
  return (key, value) => {
    const persona = personas?.[value]
    // `typeof`: un valor como «constructor» encontraría lo heredado del objeto.
    if (typeof persona === 'string' && persona) return persona
    if (formatDateTime && ISO_DATE_TIME_RE.test(value) && !Number.isNaN(Date.parse(value))) return formatDateTime(value)
    if (formatCalendarDate && entidad === 'WorkOrder' && ISO_DATE_RE.test(value)) return formatCalendarDate(value)
    return valueOf(key, value)
  }
}

// ── Agrupación por día ────────────────────────────────────────────────────────

export interface DayGroup<T> {
  day: string
  logs: T[]
}

/**
 * Corta la lista en días conservando el orden que trae el servidor.
 *
 * `dayKeyOf` llega desde fuera porque el día se calcula en la zona del NEGOCIO,
 * nunca en la del navegador (regla de timezone del repo).
 */
export function groupByDay<T extends { createdAt: string }>(logs: T[], dayKeyOf: (createdAt: string) => string): DayGroup<T>[] {
  const groups: DayGroup<T>[] = []
  for (const log of logs) {
    const day = dayKeyOf(log.createdAt)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.logs.push(log)
    else groups.push({ day, logs: [log] })
  }
  return groups
}

// ── Tono de la acción ─────────────────────────────────────────────────────────

export type ActionTone = 'destructive' | 'positive' | 'attention' | 'neutral'

/**
 * Clasifica una acción por FAMILIA, no por lista exacta.
 *
 * 🔴 El servidor emite más de 500 códigos y crecen cada semana: un mapa uno a
 * uno se queda atrás en silencio y la acción nueva sale sin color. Se mira el
 * sufijo/prefijo, que es donde vive el significado.
 *
 * El orden importa — se evalúa de más grave a menos:
 * negado/fallido ▸ destructivo ▸ requiere atención ▸ positivo ▸ neutro.
 */
export function actionTone(action: string): ActionTone {
  const a = action.toUpperCase()

  // Nada que se haya negado, rechazado o roto puede pintarse de verde.
  if (/(DENIED|REJECTED|FAILED|LOCKED|INSUFFICIENT|MISMATCH|CORRUPT|ABANDONED|INCOMPLETE|NOT_CHARGED)/.test(a)) {
    return 'destructive'
  }
  if (/(DELETED|REMOVED|CANCELLED|CANCELED|DISABLED|DEACTIVATED|REVOKED|DISPOSED|RETIRED|EXPIRED|DECLINED)/.test(a)) {
    return 'destructive'
  }
  // Lo que un dueño audita: dinero perdonado, anulado, revertido o autorizado
  // por encima de las reglas normales; algo atorado que alguien debe destrabar,
  // y el dinero cobrado de más o por fuera (tarjeta en línea) que hay que devolver,
  // o un cobro sin internet cuyo saldo no coincidió con el del servidor.
  // `VENTA_SIN_RED_*`: una venta sin internet (dinero ya cobrado) llegó con un
  // problema y el servidor ya le avisó al dueño; no se perdió, hay que revisarla.
  // `MASTER_LOGIN` (entrar con la clave maestra) y `ROLE_CHANGED`: la bitácora de
  // la organización ya los resaltaba como lo que un auditor viene a buscar.
  // `SOBRE_TOPE` / `SIN_APROBACION`: un descuento que pasó de su tope o sin el PIN de gerente; `EN_CUENTA_APARTE`: una mesa o
  // ronda sin internet que el servidor tuvo que poner en otra cuenta (hz:nube0000:nae588e9). Las dos las lee el dueño.
  // `FORGIVEN` y `_PAYMENT_CORRECTED`: lo que se le perdonó a un encargo y un abono anotado con otro importe.
  // `LATE_CARD_RECORDED` (D7): una tarjeta de Pago rápido llegó aprobada tarde; pudo cobrarse también de otra forma.
  if (/(COMPED|VOIDED|FORGIVEN|_PAYMENT_CORRECTED|OVERRIDE|REVERSED|REVERSAL|CLAWBACK|REFUND|DISCREPANC|VARIANCE|WENT_NEGATIVE|OVERPAY|SOBREPAGO|CON_DIFERENCIA|VENTA_SIN_RED_|SOBRE_TOPE|SIN_APROBACION|EN_CUENTA_APARTE|SUSPENDED|QUARANTINED|STUCK|CAPTURED_OUTSIDE|DOUBLE_PAYMENT|LATE_CARD_RECORDED|MASTER_LOGIN|ROLE_CHANGED)/.test(a)) {
    return 'attention'
  }
  if (/(CREATED|ADDED|ISSUED|APPROVED|CONFIRMED|COMPLETED|ACTIVATED|ENABLED|GRANTED|PUBLISHED|RECEIVED|ACCEPTED|REACTIVATED|UNLOCKED|GENERATED)/.test(a)) {
    return 'positive'
  }
  return 'neutral'
}

/** Fallback legible para acciones históricas o nuevas sin llave i18n. */
export function formatActionFallback(action: string): string {
  return action.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())
}

/**
 * Quién lo hizo. Sin ficha ligada es el sistema, salvo «Abrir cajón» de alguien cuya ficha ya se eliminó: el SERVIDOR manda su
 * `staffName` en `data` y decir «Sistema» sería falso (hz:e255fb63:D1, Codex r2 #3). Un encargo aprobado desde la liga lo aprobó el cliente.
 */
export function quienLoHizo(
  log: { action: string; data?: unknown; staff?: { firstName: string; lastName: string } | null },
  t: (key: string) => string,
): string | null {
  if (log.staff) return `${log.staff.firstName} ${log.staff.lastName}`.trim()
  const data = log.data as { staffName?: unknown; via?: unknown } | null | undefined
  if (log.action.startsWith('WORK_ORDER_') && data?.via === 'LINK') return t('activityLog.customer')
  const nombre = log.action === 'CASH_DRAWER_OPENED_NO_SALE' ? data?.staffName : null
  return typeof nombre === 'string' && nombre ? nombre : null
}

/** De un pago anotado a mano (`manualPayment.service.ts` del SERVIDOR), lo que a una persona no le dice nada. */
const DEL_SISTEMA = ['orderId', 'shadowOrder', 'waiterId', 'sesionDeValesCerrada']

/**
 * El `data` de una acción, listo para `toDetailRows`. Al mover una pieza de un encargo, `null` es «Listo», que no es una etapa del negocio
 * (`tablero.service.ts` del SERVIDOR), y saldría «—»: se dice con la palabra de la ficha. Y el dinero de un encargo va en pesos. De un pago anotado
 * a mano sale sólo lo que se escribió: un «IVA: 0.00» diría que no llevó.
 */
export function datosDe({ action, data }: { action: string; data?: unknown }, t: (key: string) => string): unknown {
  if (action === 'payment.manual.create' && data)
    return Object.fromEntries(Object.entries(data).filter(([k, v]) => !DEL_SISTEMA.includes(k) && v !== null && v !== '0.00'))
  if (!action.startsWith('WORK_ORDER_') || !data) return data
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => {
      if (action === 'WORK_ORDER_PIECE_MOVED' && v === null && (k === 'from' || k === 'to')) return [k, t('workOrders:detail.pieces.ready')]
      return [k, typeof v === 'number' && ['amount', 'before', 'after', 'keep'].includes(k) ? Currency(v) : v]
    }),
  )
}

/** El detalle de un movimiento, igual en la bitácora del negocio, en su Excel y en la de la organización. */
export function detalleDelMovimiento(
  log: { action: string; entity?: string | null; data?: unknown },
  t: (key: string, opts?: Record<string, unknown>) => string,
  personas: Record<string, string> | undefined,
  formatDateTime: (iso: string) => string,
  formatCalendarDate: (iso: string) => string,
): DetailRow[] {
  return toDetailRows(
    datosDe(log, t),
    key => {
      const full = `activityLog.detailKeys.${key}`
      // La misma clave quiere decir otra cosa en otra entidad (`tier` de un plan o de un referido): `clave_Entidad`, si existe.
      const translated = t(full, { context: log.entity })
      return translated === full ? null : translated
    },
    word => t(`activityLog.words.${word}`),
    detailValueWithPeopleOf(t, personas, formatDateTime, log.entity, formatCalendarDate),
  )
}

/**
 * El texto de una acción, igual en la bitácora del negocio y en la de la organización: su llave i18n o, si no
 * tiene, el respaldo sin MAYÚSCULAS ("PERMISSION DENIED" → "Permission denied").
 */
export function actionLabel(action: string, t: (key: string, opts?: Record<string, unknown>) => string): string {
  return t(`activityLog.actions.${action}`, { defaultValue: formatActionFallback(action) })
}

/** El título de un renglón: el nombre de su acción o, si movió el dinero de un encargo, cuánto, con la misma frase de su historial. */
export function tituloDe(
  { action, data }: { action: string; data?: unknown },
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const paso = pasoConDinero(action, (data ?? {}) as Record<string, unknown>)
  return paso ? t(`workOrders:detail.history.${paso[0]}.nobody`, paso[1]) : actionLabel(action, t)
}

/**
 * Las acciones de la lista cuyo nombre EN PANTALLA contiene lo tecleado, para mandarlas con la búsqueda: el SERVIDOR sólo conoce las claves
 * en inglés, y «precio anterior» no encontraba «Precio anterior respetado» (hz:a9657299:D5). Sin acentos ni mayúsculas.
 * La que mueve el dinero de un encargo se lee con otra frase (`tituloDe`), y también se busca por ella, sin su cifra: aquí todavía no se sabe.
 */
export function accionesQueSeLlaman(
  search: string,
  actions: string[] | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string | undefined {
  const texto = search.trim()
  if (!texto) return undefined
  const seLee = (action: string) => {
    const paso = pasoConDinero(action, { amount: 1, keep: 1, before: 1, after: 1 })
    const sinCifra = { amount: '', before: '', after: '', reason: '' }
    return [actionLabel(action, t), ...(paso ? [t(`workOrders:detail.history.${paso[0]}.nobody`, sinCifra)] : [])]
  }
  return (actions ?? []).filter(action => seLee(action).some(x => includesNormalized(x, texto))).join(',') || undefined
}

// ── Filtro de fecha (pill de Stripe) → rango que entiende el servidor ─────────

export interface DateFilterLike {
  operator: 'last' | 'before' | 'after' | 'between' | 'on'
  value: number | string | null
  value2?: string | null
  unit?: 'hours' | 'days' | 'weeks' | 'months'
}

export interface DateRange {
  startDate?: string
  endDate?: string
}

function toDateString(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * `now` entra como parámetro para que el resultado sea comprobable: una función
 * que lee el reloj por dentro no se puede probar sin congelar el tiempo.
 */
export function dateFilterToRange(filter: DateFilterLike | null | undefined, now: Date = new Date()): DateRange {
  if (!filter) return {}
  const { operator, value, value2, unit } = filter

  if (operator === 'on') return value ? { startDate: String(value), endDate: String(value) } : {}
  if (operator === 'between') return value && value2 ? { startDate: String(value), endDate: String(value2) } : {}
  if (operator === 'before') return value ? { endDate: String(value) } : {}
  if (operator === 'after') return value ? { startDate: String(value) } : {}

  if (operator === 'last') {
    const n = typeof value === 'number' ? value : parseInt(String(value ?? ''), 10)
    if (!Number.isFinite(n) || n <= 0) return {}
    const start = new Date(now)
    switch (unit) {
      case 'hours':
        start.setHours(start.getHours() - n)
        break
      case 'weeks':
        start.setDate(start.getDate() - n * 7)
        break
      case 'months':
        start.setMonth(start.getMonth() - n)
        break
      default:
        start.setDate(start.getDate() - n)
    }
    return { startDate: toDateString(start) }
  }

  return {}
}
