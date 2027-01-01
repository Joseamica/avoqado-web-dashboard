import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNombresDelPlan, usePlanDeFuncion } from '@/hooks/usePlanOffer'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios, PanelReview } from '@/services/businessPanel.service'
import { esAjena } from '../panelData'
import { ENLACE } from './porRevisar'
import { VenueLink, type AbrirSucursal } from './VenueLink'

/** Aparte de la tarjeta para que los planes se lean sólo si a alguna sucursal le falta algo. */
export function SinRevisarPorPlan({
  panel,
  withoutPlan: { sales, cash },
  onOpenVenue,
}: {
  panel: PanelDeNegocios
  withoutPlan: PanelReview['withoutPlan']
  onOpenVenue?: AbrirSucursal
}) {
  const { t } = useTranslation('businesses')
  const planDe = usePlanDeFuncion()
  const nombreDelPlan = useNombresDelPlan()
  const [planDeVentas, planDeCaja] = [planDe('ADVANCED_REPORTS'), planDe('CASH_RECONCILIATION')]
  const lasMismas = planDeVentas === planDeCaja && sales.length === cash.length && sales.every(id => cash.includes(id))
  const grupos = lasMismas
    ? [{ que: 'both', ids: sales, plan: planDeVentas }]
    : [
        { que: 'sales', ids: sales, plan: planDeVentas },
        { que: 'cash', ids: cash, plan: planDeCaja },
      ]
  return grupos.map(({ que, ids, plan }) => {
    // `null`: ningún plan lo trae, y no hay qué ofrecer.
    if (!plan || !ids.length) return null
    const primera = panel.venues.find(v => v.venueId === ids[0])
    const donde = ids.length === 1 ? (primera?.name ?? t('table.venues', { count: 1 })) : t('table.venues', { count: ids.length })
    return (
      <div key={que} className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
        <p>{t(`review.withoutPlan.${que}`, { donde, plan: nombreDelPlan(plan) })}</p>
        <VenueLink
          venue={primera}
          destino="planes"
          ajena={esAjena(panel, ids[0])}
          onOpenVenue={onOpenVenue}
          className={cn(ENLACE, 'text-foreground')}
        >
          {t('review.seePlans')} <span className="sr-only">{primera?.name}</span>
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </VenueLink>
      </div>
    )
  })
}
