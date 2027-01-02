/**
 * Qué se le puede hacer a un encargo, y sobre qué versión. Es el único lugar que lo decide: la ficha pinta lo que sale de aquí.
 *
 * Un encargo tiene hasta tres versiones: la aprobada (`agreed`), la mandada que falta aprobar (`pending`) y el borrador (`draft`). Lo que se manda o se
 * aprueba es siempre lo más nuevo; lo que se quita es todo lo que falta aprobar.
 */
import type { TFunction } from 'i18next'
import type { AccionDeDinero, CotizacionVista, DineroVista, FichaVista } from '@/types/workOrder'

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
  /** Abre su ventana en `VentanasDeDinero`. */
  | { tipo: 'money'; accion: keyof typeof DE_DINERO; texto: (typeof DE_DINERO)[keyof typeof DE_DINERO] }
  /** Ésta no viene en `actions`: la dicen sus cuentas. */
  | { tipo: 'money'; accion: 'INVOICED_OUTSIDE'; texto: 'invoicedOutside' }
type SinVersion<T extends string> = T extends string ? { tipo: T; texto: T } : never

/** `CANCEL` abre la ventana de siempre, y `TERMINAL_REMOVE` va en su banda. */
const DE_DINERO = {
  COLLECT: 'collect',
  TERMINAL: 'terminal',
  DELIVER: 'deliver',
  DELIVER_OWING: 'deliver',
  UNDO_DELIVERY: 'undoDelivery',
  FORGIVE: 'forgive',
  CANCEL_WITH_MONEY: 'cancel',
  RECEIVED_BEFORE: 'receivedBefore',
} as const satisfies Partial<Record<AccionDeDinero, string>>

/** En orden: la primera es el botón fuerte, lo que sigue. Las de dinero las dice el SERVIDOR en `actions`; sin `actions` (uno de antes) no hay ninguna. */
export function accionesDe(ficha: FichaVista, puede: (permiso: string) => boolean): Accion[] {
  const { status, pending, draft, items, actions, money } = ficha
  const cotiza = puede('work-orders:manage') && (status === 'QUOTED' || status === 'ACCEPTED')
  const cotizacion = cotiza ? deLaCotizacion(ficha) : []
  const cancelar: Accion = { tipo: 'cancel', texto: 'cancel' }
  if (!actions) return cotiza ? [...cotizacion, cancelar] : []

  const boton = (accion: keyof typeof DE_DINERO): Accion => ({ tipo: 'money', accion, texto: DE_DINERO[accion] })
  const deDinero = (...cuales: (keyof typeof DE_DINERO)[]) => cuales.filter(a => actions.includes(a)).map(boton)
  // Lo que no vino sólo por el permiso se queda, después de lo que sí se puede, y su ventana lo explica. Si falta por otra cosa, no sale.
  const enMarcha = cotiza && status === 'ACCEPTED' && !!money && !money.atTerminal
  const entregar = deDinero('DELIVER', 'DELIVER_OWING')
  const explica = !entregar.length && enMarcha && faltaPermisoDeFiar(ficha, puede) ? [boton('DELIVER_OWING')] : []
  // Ninguna terminal sirve, pero alguna serviría si se actualiza: su ventana lo dice.
  if (status === 'ACCEPTED' && actions.includes('COLLECT') && money && !money.terminal.any && money.terminal.needsUpdate > 0)
    explica.push(boton('TERMINAL'))
  const alFinal = actions.includes('CANCEL') ? [cancelar] : deDinero('CANCEL_WITH_MONEY')
  // Sin un solo cobro no hay nada que devolver, aunque ya tenga cuenta.
  if (!alFinal.length && enMarcha && money.movements.length > 0 && !puede('work-orders:refund')) alFinal.push(boton('CANCEL_WITH_MONEY'))

  const porAprobar = pending || draft
  const listo = estaListo(items)
  const cobrar = listo ? deDinero('TERMINAL', 'COLLECT') : deDinero('COLLECT', 'TERMINAL')
  const [antes, despues] = porAprobar ? [[], [...cobrar, ...entregar]] : listo ? [[...cobrar, ...entregar], []] : [cobrar, entregar]
  return [
    ...antes,
    ...cotizacion.slice(0, 2),
    ...despues,
    ...cotizacion.slice(2),
    ...deDinero('UNDO_DELIVERY', 'FORGIVE'),
    ...explica,
    // Con algo recibido, se corrige en su renglón de «Dinero».
    ...(ficha.receivedBefore ? [] : deDinero('RECEIVED_BEFORE')),
    ...(conFacturaPorFuera(money) ? [{ tipo: 'money', accion: 'INVOICED_OUTSIDE', texto: 'invoicedOutside' } as const] : []),
    ...alFinal,
  ]
}

/** Alguna cuenta se puede marcar como facturada por el contador, o ya lo está. Sin facturación no hay ninguna. */
export const conFacturaPorFuera = (money: FichaVista['money']) => !!money?.accounts.some(c => c.canMarkInvoiced || c.invoicedOutsideAt)

const estaListo = (items: Pick<FichaVista['items'][number], 'ready'>[]) => items.length > 0 && items.every(p => p.ready)

/** Debe y lo único que falta para entregarlo así o perdonarlo es el permiso: no espera en la terminal ni tiene un cambio por aprobar. */
export const faltaPermisoDeFiar = ({ money, pending, draft }: FichaVista, puede: (permiso: string) => boolean) =>
  !!money && money.remaining > 0 && !money.atTerminal && !pending && !draft && !puede('work-orders:credit')

/**
 * Perdonar o cancelar cierra la cuenta que sigue abierta: ¿lo que tenía recibido cuenta como venta de hoy? `rest`: sólo eso, porque la otra ya se pagó.
 * `already`: ya se había contado, el día que se pagó. Es su llave en `detail.money.sale`.
 */
export function ventaAlCerrar({ accounts }: Pick<DineroVista, 'accounts'>) {
  const antes = accounts.some(a => a.state === 'PAID')
  if (accounts.some(a => a.state === 'OPEN' && a.total > a.remaining)) return antes ? 'rest' : 'today'
  return antes ? 'already' : undefined
}

/** Mandar, aprobar, editar y lo que toca a sus versiones. */
function deLaCotizacion(ficha: FichaVista): Accion[] {
  const { agreed, pending, draft } = ficha
  const porAprobar = draft ?? pending
  const acciones: Accion[] = []

  // Vencida, el cliente ya no la puede aprobar y el SERVIDOR no la manda: primero se le pone otra vigencia.
  if (pending?.expired || draft?.expired) acciones.push({ tipo: 'renew', texto: 'renew' })
  if (draft && !draft.expired)
    acciones.push({ tipo: 'send', texto: pending ? 'sendNew' : agreed ? 'sendChange' : 'sendQuote', version: draft.number })
  else if (!draft && pending && !pending.expired) acciones.push({ tipo: 'share', texto: 'sendAgain', mensaje: mensajeDe(ficha) })
  else if (!porAprobar) {
    const listo = estaListo(ficha.items)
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
    return estaListo(items) ? 'ready' : 'approved'
  }
  if (!pending) return 'draft'
  return pending.expired ? 'expired' : 'sent'
}

/** «Pasó de «Por aprobar» a «Aprobado».», si entre una lectura y otra cambió de estado. */
export function pasoDe(antes: FichaVista, ahora: FichaVista, t: TFunction<'workOrders'>) {
  const [before, now] = [estadoDe(antes), estadoDe(ahora)]
  return before === now ? undefined : t('detail.changedStatus', { before: t(`detail.status.${before}`), now: t(`detail.status.${now}`) })
}
