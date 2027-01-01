import { useTranslation } from 'react-i18next'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import type { FichaVista, PiezaVista } from '@/types/workOrder'
import { aCentavos, Currency } from '@/utils/currency'
import type { Accion } from '../acciones'
import { useDias } from '../useDias'

export type ConPregunta = Extract<Accion, { tipo: 'approve' | 'discard' | 'newLink' }>

interface Props {
  accion: ConPregunta
  /** La que se leyó al preguntar: lo que dice la ventana es lo que se manda. */
  ficha: FichaVista
  abierta: boolean
  onCerrar: () => void
  ocupado: boolean
  esperando: string
  onAceptar: () => void
}

/** Antes de aprobar por el cliente, quitar lo que falta aprobar o hacer otra liga: qué va a pasar exactamente. */
export function PreguntaDialog({ accion, ficha, ...ventana }: Props) {
  const { t } = useTranslation('workOrders')
  const { entrega } = useDias()
  const { agreed, pending, draft } = ficha
  const boton = t(`detail.actions.${accion.texto}`)

  if (accion.tipo === 'newLink')
    return (
      <Ventana
        {...ventana}
        tour="work-order-new-link"
        titulo={t('detail.newLink.title')}
        descripcion={t('detail.newLink.description')}
        boton={boton}
      />
    )

  if (accion.tipo === 'discard') {
    const mandada = pending && accion.quita.includes(pending.number)
    const queda = agreed ?? pending
    const descripcion = !agreed ? 'draftKeepsSent' : !mandada ? 'draft' : draft ? 'sentAndDraft' : 'sent'
    return (
      <Ventana
        {...ventana}
        tour="work-order-discard"
        titulo={t(agreed ? 'detail.discard.titleChange' : 'detail.discard.titleDraft')}
        descripcion={t(`detail.discard.${descripcion}`, { n: pending?.number, total: Currency(queda!.total) })}
        boton={boton}
      />
    )
  }

  const nueva = [draft, pending].find(v => v?.number === accion.version)!
  const lasQueNoEstanEn = (otras: PiezaVista[], piezas: PiezaVista[]) =>
    piezas.filter(p => !otras.some(q => q.itemId === p.itemId)).map(p => p.title)
  const salen = agreed ? lasQueNoEstanEn(nueva.pieces, agreed.pieces) : []
  const entran = agreed ? lasQueNoEstanEn(agreed.pieces, nueva.pieces) : []
  // Al aprobar manda la fecha de la cotización, aunque después se haya movido.
  const cambiaLaEntrega = agreed && entrega(ficha) !== entrega(nueva)
  const { money, receivedBefore } = ficha
  /** Con sus cifras de hoy. Negativo, o por un centavo: el SERVIDOR no la deja aprobar, y su motivo lo dice él. */
  const falta = money
    ? aCentavos(money.remaining + nueva.total - money.agreed)
    : receivedBefore
      ? aCentavos(nueva.total - receivedBefore)
      : -1
  const sePuede = falta >= 0 && falta !== 0.01 && !(money && Math.abs(aCentavos(nueva.total - money.agreed)) === 0.01)
  return (
    <Ventana
      {...ventana}
      tour="work-order-approve"
      titulo={t('detail.approve.title', { n: accion.version })}
      descripcion={t('detail.approve.description', { total: Currency(nueva.total) })}
      boton={boton}
    >
      {(salen.length > 0 || entran.length > 0 || cambiaLaEntrega) && (
        <ul className="flex flex-col gap-1 break-words text-sm">
          {salen.length > 0 && <li>{t('detail.approve.out', { count: salen.length, pieces: salen.join(', ') })}</li>}
          {entran.length > 0 && <li>{t('detail.approve.in', { count: entran.length, pieces: entran.join(', ') })}</li>}
          {cambiaLaEntrega && <li>{t('detail.approve.delivery', { now: entrega(ficha), next: entrega(nueva) })}</li>}
        </ul>
      )}
      {sePuede && <p className="text-sm font-medium">{t(`detail.approve.${falta ? 'left' : 'leftNone'}`, { amount: Currency(falta) })}</p>}
    </Ventana>
  )
}
