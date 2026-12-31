import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { useWorkOrderHistory } from '@/hooks/use-work-orders'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import type { EventoDeEncargo } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { useDias } from '../useDias'

type Entrega = { promisedOn: string | null; promisedTime: string | null }

/** Qué pasó, lo más nuevo primero. */
export function Historial({ venueId, id }: { venueId: string; id: string }) {
  const { t } = useTranslation('workOrders')
  const { t: tPago } = useTranslation('payment')
  const { formatDateTime } = useVenueDateTime()
  const { dia, entrega } = useDias()
  const query = useWorkOrderHistory(venueId, id)
  // Si entró otro paso entre una página y otra, el último de la anterior llega otra vez.
  const eventos = [...new Map(query.data?.pages.flatMap(p => p.events.map(e => [e.id, e] as const))).values()]

  const frase = ({ action, by, data }: EventoDeEncargo): string => {
    // Sin persona (la cuenta maestra, o alguien que ya se borró) se cuenta en impersonal.
    const con = (llave: string, datos?: Record<string, unknown>) =>
      t(`detail.history.${llave}.${by ? 'by' : 'nobody'}`, { by, n: data.quoteNumber, ...datos })
    // Sin el importe que la frase dice, la genérica: «un abono de $0.00» sería mentira.
    const generica = t('detail.history.someone')
    const deCuanto = (llave: string, importe = data.amount) =>
      Number(importe) > 0 ? con(llave, { amount: Currency(Number(importe)), reason: data.reason }) : generica
    const cambio = (llave: string, siEsNull?: number) => {
      const [before, after] = [data.before, data.after].map(x => Number(x === null ? siEsNull : x))
      return before >= 0 && after >= 0 ? con(llave, { before: Currency(before), after: Currency(after) }) : generica
    }
    switch (action) {
      case 'WORK_ORDER_CREATED':
        return con('created')
      case 'WORK_ORDER_DRAFT_SAVED':
        return con('draftSaved')
      case 'WORK_ORDER_QUOTE_SENT':
        return con('sent')
      case 'WORK_ORDER_APPROVED':
        return data.via === 'LINK' ? t('detail.history.approvedByLink', { name: data.name ?? by, n: data.quoteNumber }) : con('approved')
      case 'WORK_ORDER_CHANGE_DISCARDED':
        return data.draftNumber ? con('discardedBoth', { draft: data.draftNumber }) : con('discarded')
      case 'WORK_ORDER_DATE_CHANGED':
        return con('dateMoved', { before: entrega(data.before as Entrega), after: entrega(data.after as Entrega) })
      case 'WORK_ORDER_LINK_RENEWED':
        return con('linkRenewed')
      case 'WORK_ORDER_CANCELLED':
        return Number(data.keep) > 0 ? deCuanto('cancelledKeeping', data.keep) : con('cancelled')
      case 'WORK_ORDER_PHOTO_ADDED':
        return con('photoAdded')
      case 'WORK_ORDER_PHOTO_DELETED':
        return con('photoDeleted')
      case 'WORK_ORDER_PIECE_MOVED':
        // `null` es «Listo», que no es una etapa.
        return con('pieceMoved', { to: data.to ?? t('detail.pieces.ready') })
      case 'WORK_ORDER_PAYMENT_ADDED':
        return deCuanto('paymentAdded')
      case 'WORK_ORDER_REFUNDED':
        return deCuanto('refunded')
      case 'WORK_ORDER_PAYMENT_CORRECTED':
        return cambio('corrected')
      case 'WORK_ORDER_STILL_OWED':
        return deCuanto('stillOwed')
      case 'WORK_ORDER_DELIVERED':
        return Number(data.amount) > 0 ? deCuanto('deliveredOwing') : con('delivered')
      case 'WORK_ORDER_DELIVERY_UNDONE':
        return con('deliveryUndone')
      case 'WORK_ORDER_FORGIVEN':
        return deCuanto('forgiven')
      case 'WORK_ORDER_RECEIVED_BEFORE_SET':
        // Aquí `null` es que no había nada.
        return cambio('receivedBeforeSet', 0)
      case 'WORK_ORDER_SENT_TO_TERMINAL':
        return deCuanto('sentToTerminal')
      case 'WORK_ORDER_TERMINAL_REMOVED':
        return con('terminalRemoved')
      default:
        return generica
    }
  }

  /** La pieza, o con qué, en qué caja y para cuándo; y siempre a qué hora. */
  const detalle = ({ at, data }: EventoDeEncargo) =>
    [
      data.piece,
      data.method && etiquetaDeMetodo(data.method as string, tPago),
      data.register,
      data.dueOn && t('detail.history.due', { date: dia(data.dueOn as string) }),
      formatDateTime(at),
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <section aria-label={t('detail.history.title')} className="rounded-2xl border border-input bg-card p-4 md:p-6">
      <h2 className="text-base font-semibold">{t('detail.history.title')}</h2>
      <AvisoDeCarga query={query} hayDatos={eventos.length > 0} />
      {query.isLoading && (
        <div className="py-4" role="status" aria-label={t('detail.loading')}>
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}
      <ul className="mt-3 flex flex-col gap-4 text-sm">
        {eventos.map(e => (
          <li key={e.id}>
            <p className="break-words">{frase(e)}</p>
            <p className="break-words text-muted-foreground">{detalle(e)}</p>
          </li>
        ))}
      </ul>
      {query.hasNextPage && !query.isFetchNextPageError && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
          data-tour="work-order-history-more"
        >
          {t(query.isFetchingNextPage ? 'detail.loading' : 'detail.history.more')}
        </Button>
      )}
    </section>
  )
}
