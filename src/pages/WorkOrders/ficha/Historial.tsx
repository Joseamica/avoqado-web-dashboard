import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { useWorkOrderHistory } from '@/hooks/use-work-orders'
import type { EventoDeEncargo } from '@/types/workOrder'
import { useVenueDateTime } from '@/utils/datetime'
import { useDias } from '../useDias'

type Entrega = { promisedOn: string | null; promisedTime: string | null }

/** Qué pasó, lo más nuevo primero. */
export function Historial({ venueId, id }: { venueId: string; id: string }) {
  const { t } = useTranslation('workOrders')
  const { formatDateTime } = useVenueDateTime()
  const { entrega } = useDias()
  const query = useWorkOrderHistory(venueId, id)
  // Si entró otro paso entre una página y otra, el último de la anterior llega otra vez.
  const eventos = [...new Map(query.data?.pages.flatMap(p => p.events.map(e => [e.id, e] as const))).values()]

  const frase = ({ action, by, data }: EventoDeEncargo): string => {
    // Sin persona (la cuenta maestra, o alguien que ya se borró) se cuenta en impersonal.
    const con = (llave: string, datos?: Record<string, unknown>) =>
      t(`detail.history.${llave}.${by ? 'by' : 'nobody'}`, { by, n: data.quoteNumber, ...datos })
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
        return con('cancelled')
      case 'WORK_ORDER_PHOTO_ADDED':
        return con('photoAdded')
      case 'WORK_ORDER_PHOTO_DELETED':
        return con('photoDeleted')
      case 'WORK_ORDER_PIECE_MOVED':
        // `null` es «Listo», que no es una etapa.
        return con('pieceMoved', { to: data.to ?? t('detail.pieces.ready') })
      default:
        return t('detail.history.someone')
    }
  }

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
            <p className="break-words text-muted-foreground">
              {[e.data.piece as string | undefined, formatDateTime(e.at)].filter(Boolean).join(' · ')}
            </p>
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
