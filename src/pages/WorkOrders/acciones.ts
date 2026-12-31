/**
 * Qué se le puede hacer a un encargo, y sobre qué versión. Es el único lugar que lo decide: la ficha pinta lo que sale de aquí.
 *
 * Un encargo tiene hasta tres versiones: la aprobada (`agreed`), la mandada que falta aprobar (`pending`) y el borrador (`draft`). Lo que se manda o se
 * aprueba es siempre lo más nuevo; lo que se quita es todo lo que falta aprobar.
 */
import type { TFunction } from 'i18next'
import type { CotizacionVista, FichaVista } from '@/types/workOrder'

/** El mensaje que acompaña a la liga: una cotización por aprobar, un cambio a lo ya aprobado, el encargo aprobado o el aviso de que está listo. */
export type Mensaje = 'quote' | 'change' | 'order' | 'ready'
export const mensajeDe = ({ agreed, pending }: Pick<FichaVista, 'agreed' | 'pending'>): Mensaje =>
  pending ? (agreed ? 'change' : 'quote') : 'order'

/** `texto`: su llave en `detail.actions`. */
export type Accion =
  /** La manda en el SERVIDOR y luego enseña la liga. */
  | { tipo: 'send'; texto: 'sendQuote' | 'sendChange' | 'sendNew'; version: number }
  /** Sólo enseña la liga: lo que ve el cliente no cambia. */
  | { tipo: 'share'; texto: 'sendAgain' | 'sendLink' | 'notifyReady'; mensaje: Mensaje }
  | { tipo: 'approve'; texto: 'approve'; version: number }
  | { tipo: 'discard'; texto: 'discardDraft' | 'discardChange'; quita: number[]; queda: number }
  | SinVersion<'renew' | 'moveDate' | 'edit' | 'newLink' | 'cancel'>
type SinVersion<T extends string> = T extends string ? { tipo: T; texto: T } : never

/** En orden: la primera es el botón fuerte. */
export function accionesDe(ficha: FichaVista, puede: (permiso: string) => boolean): Accion[] {
  if (!puede('work-orders:manage') || (ficha.status !== 'QUOTED' && ficha.status !== 'ACCEPTED')) return []
  const { agreed, pending, draft } = ficha
  const porAprobar = draft ?? pending
  const acciones: Accion[] = []

  // Vencida, el cliente ya no la puede aprobar y el SERVIDOR no la manda: primero se le pone otra vigencia.
  if (pending?.expired || draft?.expired) acciones.push({ tipo: 'renew', texto: 'renew' })
  if (draft && !draft.expired)
    acciones.push({ tipo: 'send', texto: pending ? 'sendNew' : agreed ? 'sendChange' : 'sendQuote', version: draft.number })
  else if (!draft && pending && !pending.expired) acciones.push({ tipo: 'share', texto: 'sendAgain', mensaje: mensajeDe(ficha) })
  else if (!porAprobar) {
    const listo = ficha.items.length > 0 && ficha.items.every(p => p.ready)
    acciones.push({ tipo: 'share', ...(listo ? { texto: 'notifyReady', mensaje: 'ready' } : { texto: 'sendLink', mensaje: 'order' }) })
  }

  if (porAprobar) acciones.push({ tipo: 'approve', texto: 'approve', version: porAprobar.number })
  // Con algo por aprobar, la fecha va en la cotización: movida aparte, al aprobarla regresaría la vieja.
  else acciones.push({ tipo: 'moveDate', texto: 'moveDate' })
  acciones.push({ tipo: 'edit', texto: 'edit' })
  if (ficha.link) acciones.push({ tipo: 'newLink', texto: 'newLink' })
  const quita = agreed ? [pending, draft] : pending ? [draft] : []
  const queda = agreed ?? pending
  if (queda && quita.some(Boolean))
    acciones.push({
      tipo: 'discard',
      texto: agreed ? 'discardChange' : 'discardDraft',
      quita: quita.flatMap(v => (v ? [v.number] : [])),
      queda: queda.number,
    })
  acciones.push({ tipo: 'cancel', texto: 'cancel' })
  return acciones
}

/**
 * Se perdió la respuesta de una acción y se volvió a leer la ficha: ¿lo que se ve fue lo nuestro? Que se vea hecha (`quedo`) no basta: pudo hacerla otra
 * persona, y con otro importe. Sólo fue la nuestra si la versión que se mandó, `desde`, subió una vez y nada más. `null`: mover una pieza no la sube.
 * Abonar, regresar y corregir tampoco: `quedo` mira lo que se pidió (cuánto se perdonó), no algo a lo que también lleva un abono (que falte $0).
 * `cancela`: lo que se pidió fue cancelarlo; en lo demás, un cancelado es que alguien lo canceló.
 */
export const fueLaNuestra = (f: FichaVista, { desde, quedo, cancela }: Pedido) =>
  quedo(f) && (desde === null || (f.version === desde + 1 && (cancela || f.status !== 'CANCELLED')))
interface Pedido {
  desde: number | null
  /** Cómo se ve la ficha si sí entró. */
  quedo: (f: FichaVista) => boolean
  cancela?: boolean
}

/** Lo que hace falta para saber en qué va: la lista lo arma con su renglón, sin tener la ficha. */
type ParaSuEstado = Pick<FichaVista, 'status'> & {
  agreed: object | null
  pending: Pick<CotizacionVista, 'expired'> | null
  draft: object | null
  items: Pick<FichaVista['items'][number], 'ready'>[]
}

/** En qué va, para la persona: su llave en `detail.status`. */
export function estadoDe({ status, agreed, pending, draft, items }: ParaSuEstado) {
  if (status === 'CANCELLED') return 'cancelled'
  if (status === 'DELIVERED') return 'delivered'
  if (agreed) {
    if (pending || draft) return 'changePending'
    return items.length > 0 && items.every(p => p.ready) ? 'ready' : 'approved'
  }
  if (!pending) return 'draft'
  return pending.expired ? 'expired' : 'sent'
}

/** «Pasó de «Por aprobar» a «Aprobado».», si entre una lectura y otra cambió de estado. */
export function pasoDe(antes: FichaVista, ahora: FichaVista, t: TFunction<'workOrders'>) {
  const [before, now] = [estadoDe(antes), estadoDe(ahora)]
  return before === now ? undefined : t('detail.changedStatus', { before: t(`detail.status.${before}`), now: t(`detail.status.${now}`) })
}
