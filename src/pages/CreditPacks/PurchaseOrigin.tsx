import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import type { CreditPackPurchase } from '@/types/creditPack'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'

/**
 * hz:433063d4:D18 · De dónde vino una compra de paquete: «Tienda · folio W7K3P» (liga a la cuenta) y, si se devolvió desde el folio,
 * «Devuelto por … el …: $1,000, 10 clases» con lo devuelto de verdad. Lo manda el SERVIDOR ya resuelto; una compra de Stripe o de
 * mostrador no trae `origen` y no pinta nada.
 */
export function PurchaseOrigin({ purchase }: { purchase: Pick<CreditPackPurchase, 'origen' | 'devolucion'> }) {
  const { t, i18n } = useTranslation('creditPacks')
  const { fullBasePath } = useCurrentVenue()
  const { formatDate } = useVenueDateTime()
  const { origen, devolucion } = purchase
  if (!origen) return null

  const amount = new Intl.NumberFormat(getIntlLocale(i18n.language), {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 0,
  }).format(devolucion ? devolucion.devueltoCents / 100 : 0)
  const returned = devolucion && {
    who: devolucion.quien,
    date: formatDate(devolucion.at),
    amount,
  }

  return (
    <div className="space-y-0.5 text-xs text-muted-foreground">
      <div>
        <Link to={`${fullBasePath}/orders/${origen.orderId}`} className="underline underline-offset-2 hover:text-foreground">
          {t('origin.store', { folio: origen.folio })}
        </Link>
      </div>
      {returned && (
        <div>
          {devolucion.clasesRetiradas > 0
            ? t('origin.returned', { ...returned, count: devolucion.clasesRetiradas })
            : t('origin.returnedNoClasses', returned)}
        </div>
      )}
    </div>
  )
}
