import { Badge } from '@/components/ui/badge'
import { useTerminology } from '@/hooks/use-terminology'
import type { Order } from '@/types'
import { getOrderTypeConfig } from '@/utils/orderStatus'
import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'
import { fechaEnSuIdioma } from '@/utils/i18n-locale'
import { clienteDeLaVenta, nombreDelClienteDeLaVenta } from '../../clienteDeLaVenta'

interface Props {
  order: Order
  venueTimezone: string
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 py-2 border-b border-border last:border-b-0">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className="text-sm font-medium text-foreground text-right">{children}</span>
  </div>
)

export function DetailsSection({ order, venueTimezone }: Props) {
  const { t, i18n } = useTranslation('orders')
  const { category, term } = useTerminology()
  const isNonFoodService = category !== 'FOOD_SERVICE'

  const cliente = clienteDeLaVenta(order)
  const email = order.customerEmail || cliente?.email
  const phone = order.customerPhone || cliente?.phone
  const customerName = nombreDelClienteDeLaVenta(order) || (cliente && t('customerWithoutName'))
  // Lo escrito en la cuenta puede ser de otra persona: el POS lo conserva al cambiar a la clienta. Se dice que es de la cuenta.
  const emailDeLaCuenta = cliente && order.customerEmail && order.customerEmail !== cliente.email
  const phoneDeLaCuenta = cliente && order.customerPhone && order.customerPhone !== cliente.phone
  const server = order.servedBy ?? order.createdBy
  const serverName = server ? `${server.firstName ?? ''} ${server.lastName ?? ''}`.trim() : null
  const createdAt = fechaEnSuIdioma(
    DateTime.fromISO(order.createdAt, { zone: 'utc' }).setZone(venueTimezone),
    i18n?.language,
    "d 'de' LLL yyyy, HH:mm",
    'LLL d, yyyy, HH:mm',
  )
  const typeCfg = getOrderTypeConfig(order.type)
  const normalizedType = (order.type || '').toUpperCase()
  const typeLabel =
    isNonFoodService && (normalizedType === 'DINE_IN' || normalizedType === 'TAKEOUT')
      ? term('order')
      : t(`types.${order.type}`, { defaultValue: typeCfg.label })

  return (
    <section>
      <h2 className="text-lg font-semibold text-foreground mb-3">{t('drawer.sections.details')}</h2>
      <div className="rounded-lg border border-border bg-background px-4">
        {email && <Row label={t(emailDeLaCuenta ? 'drawer.details.accountEmail' : 'drawer.details.email')}>{email}</Row>}
        {phone && <Row label={t(phoneDeLaCuenta ? 'drawer.details.accountPhone' : 'drawer.details.phone')}>{phone}</Row>}
        {customerName && <Row label={t('drawer.details.customer')}>{customerName}</Row>}
        <Row label={t('drawer.details.createdAt')}>{createdAt}</Row>
        <Row label={t('drawer.details.source')}>{t(`drawer.sources.${order.source}`, { defaultValue: order.source })}</Row>
        {order.terminal?.name && <Row label={t('drawer.details.terminal')}>{order.terminal.name}</Row>}
        {order.table?.number && <Row label={t('drawer.details.table')}>{order.table.number}</Row>}
        {serverName && <Row label={t('drawer.details.server')}>{serverName}</Row>}
        <Row label={t('drawer.details.type')}>
          <Badge variant="outline" className={`${typeCfg.bg} ${typeCfg.color} border-transparent`}>
            {typeLabel}
          </Badge>
        </Row>
      </div>
    </section>
  )
}
