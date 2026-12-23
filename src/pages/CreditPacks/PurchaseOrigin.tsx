import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import type { CreditPackPurchase } from '@/types/creditPack'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { palabrasDelPaquete, tiposDe } from './palabrasDelPaquete'

/**
 * hz:433063d4:D18 · De dónde vino una compra de paquete: «Tienda · folio W7K3P» (liga a la cuenta) y, si se devolvió desde el folio,
 * «Devuelto por … el …: $1,000.00, 10 clases» con lo devuelto de verdad. Lo manda el SERVIDOR ya resuelto: una compra de Stripe o de
 * mostrador no trae `origen` (no dice «Tienda»); la devolución se pinta aunque no haya `origen`. Sin nombre de quien devolvió
 * (el negocio ya no tiene a esa persona), la frase queda sin «por …».
 */
export function PurchaseOrigin({
  purchase,
}: {
  purchase: Pick<CreditPackPurchase, 'origen' | 'devolucion' | 'importada' | 'itemBalances'>
}) {
  const { t, i18n } = useTranslation('creditPacks')
  const { can } = useAccess()
  const { fullBasePath } = useCurrentVenue()
  const { formatDate } = useVenueDateTime()
  const { origen, devolucion, importada } = purchase
  if (!origen && !devolucion && !importada) return null

  let returned: string | null = null
  if (devolucion) {
    // Sin `devueltoCents` (quien lo ve no puede ver pagos) la frase va sin el importe.
    const sinMonto = devolucion.devueltoCents === undefined
    const common = {
      date: formatDate(devolucion.at),
      ...(sinMonto ? {} : { amount: Currency(devolucion.devueltoCents!, true, i18n.language) }),
    }
    const sinNombre = !devolucion.quien.trim()
    const conClases = devolucion.clasesRetiradas > 0
    const datos = sinNombre ? common : { ...common, who: devolucion.quien }
    // Quien retiró y cuándo son de «Retirado»; si además salió dinero, se suma aparte y sin atribuirlo (nunca «Devuelto por» quien sólo retiró).
    const retirado = devolucion.origen === 'RETIRAR'
    const sinImporte = retirado ? '' : sinMonto ? 'NoAmount' : ''
    returned = t(`origin.${retirado ? 'retired' : 'returned'}${sinNombre ? 'NoWho' : ''}${sinImporte}${conClases ? '' : 'NoClasses'}`, {
      ...datos,
      count: devolucion.clasesRetiradas,
      ...palabrasDelPaquete(tiposDe(purchase.itemBalances)).unidad,
    })
    if (retirado && (devolucion.devueltoCents ?? 0) > 0) {
      returned += ` · ${t('origin.retiredMoney', { amount: Currency(devolucion.devueltoCents!, true, i18n.language) })}`
    }
  }

  return (
    <div className="space-y-0.5 text-xs text-muted-foreground">
      {importada && <div>{t('origin.imported')}</div>}
      {origen && (
        <div>
          {/* La liga lleva a una venta: sin orders:read, el texto va solo. */}
          {can('orders:read') ? (
            <Link to={`${fullBasePath}/orders/${origen.orderId}`} className="underline underline-offset-2 hover:text-foreground">
              {t('origin.store', { folio: origen.folio })}
            </Link>
          ) : (
            t('origin.store', { folio: origen.folio })
          )}
        </div>
      )}
      {returned && <div>{returned}</div>}
    </div>
  )
}
