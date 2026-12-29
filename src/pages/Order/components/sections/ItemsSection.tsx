import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import type { Order, OrderItem, OrderPromotionSummary } from '@/types'
import { Currency } from '@/utils/currency'
import { Package, Tags } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { juntarExtrasRepetidos, nombreConVeces } from '@/lib/juntarExtrasRepetidos'
import { totalesDelPedido } from '@/lib/pedidoDeApp'
import { cobroParaPorFuera, estaVivo, pesos, useEstadoDelPaquete, useFolioAlDia } from '../../paqueteDelFolio'
import { PackRefundSheet, RetirePackDialog, type ModoDeLaHoja } from '../PackRefundSheet'

interface Props {
  order: Order
  /** Con el negocio, el renglón de un paquete trae sus botones («Devolver paquete», «Retirar el paquete»…). Sin él, sólo su etiqueta. */
  venueId?: string
}

const initials = (name: string) =>
  name
    .split(' ')
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

const ItemRow = ({ item, extra }: { item: OrderItem; extra?: ReactNode }) => {
  const { t } = useTranslation('orders')
  const name = item.productName || (item as any).product?.name || t('drawer.items.customAmount')
  const sku = (item as any).productSku || (item as any).product?.sku
  const image = (item as any).product?.image
  const isCustom = !(item as any).productId
  const isPack = !!item.creditPackId
  const total = Number(item.total ?? 0)
  const unitPrice = Number(item.unitPrice ?? 0)
  const qty = Number((item as any).quantity ?? 1)
  // hz:fe3173c2:D4: la app de reparto lo retiró de un pedido ya pagado; el SERVIDOR ya lo sacó del subtotal y del total.
  const retirado = !!item.removedAt

  return (
    <div className="flex items-start gap-3 py-3 border-b border-border last:border-b-0">
      {image ? (
        <img src={image} alt="" className="w-10 h-10 rounded-md object-cover bg-muted" />
      ) : (
        <div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center text-xs font-medium text-muted-foreground">
          {isPack ? <Package className="h-4 w-4" /> : isCustom ? 'Cu' : initials(name)}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex justify-between gap-2">
          {/* `div` y no `p`: la insignia del paquete es un `div` (un `div` dentro de un `p` no es HTML válido). */}
          <div className="text-sm font-medium text-foreground line-clamp-2">
            <span className="font-semibold">{name}</span> × {qty}
            {isPack && (
              <Badge variant="secondary" className="ml-2 align-middle">
                {t('pack.badge')}
              </Badge>
            )}
          </div>
          <p className={`text-sm font-medium whitespace-nowrap ${retirado ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
            {Currency(total)}
          </p>
        </div>
        {retirado && <p className="text-xs text-muted-foreground mt-0.5">{t('drawer.items.removedByApp')}</p>}
        {(sku || qty > 1) && (
          <div className="flex justify-between text-xs text-muted-foreground mt-0.5">
            <span>{sku ? `SKU: ${sku}` : ''}</span>
            {qty > 1 && (
              <span>
                {Currency(unitPrice)} {t('drawer.items.perUnit')}
              </span>
            )}
          </div>
        )}
        {(item as any).modifiers && (item as any).modifiers.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {juntarExtrasRepetidos((item as any).modifiers).map((m, idx) => (
              <li key={idx} className="text-xs text-muted-foreground">
                • {nombreConVeces(m)} {m.price > 0 && `(+${Currency(m.price)})`}
              </li>
            ))}
          </ul>
        )}
        {extra}
      </div>
    </div>
  )
}

/**
 * hz:433063d4:D18 · Lo que se puede hacer con el renglón de un paquete. Los botones salen de `puede` del SERVIDOR; en `SIN_PAGAR`, ninguno.
 */
function PackLine({
  venueId,
  orderId,
  orderItemId,
  creadoEn,
}: {
  venueId: string
  orderId: string
  orderItemId: string
  creadoEn?: string
}) {
  const { t } = useTranslation('orders')
  const { data: estado, isError, isFetching, refetch } = useEstadoDelPaquete(venueId, orderId)
  const { actualizando, fallo } = useFolioAlDia(venueId, orderId)
  const apagado = actualizando || fallo
  const [hoja, setHoja] = useState<ModoDeLaHoja | null>(null)
  const [retirar, setRetirar] = useState(false)
  const paquete = estado?.paquetes.find(p => p.orderItemId === orderItemId)

  if (!estado) {
    return isError ? (
      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
        {t('pack.loadFailed')}
        <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
          {t('pack.retry')}
        </Button>
      </div>
    ) : null
  }
  if (!paquete) return null
  const { puede } = estado
  const vivo = estaVivo(paquete)
  const devuelto = paquete.estado === 'DEVUELTO'

  return (
    <div id={`pack-line-${orderItemId}`} data-testid={`pack-line-${orderItemId}`} className="mt-2 space-y-2">
      {devuelto && (
        <p className="text-xs text-muted-foreground">
          {paquete.devueltoCents === 0
            ? t('pack.retiredNoMoney')
            : paquete.devueltoCents < paquete.totalCents
              ? t('pack.retired', { refunded: pesos(paquete.devueltoCents), total: pesos(paquete.totalCents) })
              : t('pack.retiredAll', { total: pesos(paquete.totalCents) })}
        </p>
      )}
      {paquete.estado === 'RETENIDO' && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
        >
          <p className="font-semibold">{t('pack.undelivered.title')}</p>
          <p>{t('pack.undelivered.body')}</p>
        </div>
      )}
      {actualizando && <p className="text-xs text-muted-foreground">{t('pack.updating')}</p>}
      {fallo && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {t('pack.loadFailed')}
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {t('pack.retry')}
          </Button>
        </div>
      )}
      {vivo && !puede.devolver && <p className="text-xs text-muted-foreground">{t('pack.noPermission')}</p>}
      <div className="flex flex-wrap gap-2">
        {vivo && puede.devolver && (
          <Button size="sm" className="rounded-full" disabled={apagado} onClick={() => setHoja('devolver')} data-tour="pack-refund-btn">
            {t('pack.actions.refund')}
          </Button>
        )}
        {vivo && puede.retirar && (
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            disabled={apagado}
            onClick={() => setRetirar(true)}
            data-tour="pack-retire-btn"
          >
            {t('pack.actions.retire')}
          </Button>
        )}
        {devuelto && paquete.devolverMas && puede.devolver && (
          <Button size="sm" variant="outline" className="rounded-full" disabled={apagado} onClick={() => setHoja('devolverMas')}>
            {t('pack.actions.refundMore')}
          </Button>
        )}
        {/* Para anotar el comprobante que llega después de retirar el paquete. */}
        {devuelto && puede.devolver && paquete.cobros.some(cobroParaPorFuera) && (
          <Button size="sm" variant="outline" className="rounded-full" disabled={apagado} onClick={() => setHoja('porFuera')}>
            {t('pack.actions.external')}
          </Button>
        )}
      </div>
      {hoja && (
        <PackRefundSheet
          venueId={venueId}
          orderId={orderId}
          orderItemId={orderItemId}
          estado={estado}
          modo={hoja}
          creadoEn={creadoEn}
          open
          onOpenChange={open => !open && setHoja(null)}
        />
      )}
      {retirar && (
        <RetirePackDialog
          venueId={venueId}
          orderId={orderId}
          paquete={paquete}
          faltanteVistoCents={null}
          open
          onOpenChange={open => !open && setRetirar(false)}
        />
      )}
    </div>
  )
}

/**
 * El bloque de un combo: nombre arriba, componentes anidados debajo.
 *
 * Es el patrón que usa TODO el mercado y que aquí faltaba — el detalle mostraba
 * los tres productos sueltos y un descuento anónimo, sin decir nunca que venían
 * de "Combo Café + 2 Medialunas". Fudo imprime "el nombre del combo y, debajo,
 * cada producto asociado"; Square marca el refresco como "part of the Burger
 * Combo"; Maitre'D lo lleva a reportes, pantalla, cuenta y recibo.
 *
 * El nombre viene del snapshot del server: es el que se COBRÓ, no el actual.
 */
const PromotionBlock = ({
  promotion,
  items,
  extraDe,
}: {
  promotion: OrderPromotionSummary
  items: OrderItem[]
  extraDe: (item: OrderItem) => ReactNode
}) => {
  const { t } = useTranslation('orders')

  return (
    <div className="border-b border-border last:border-b-0">
      <div className="flex items-center justify-between gap-2 pt-3">
        <div className="flex min-w-0 items-center gap-2">
          <Tags className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="truncate text-sm font-semibold text-foreground">{promotion.name}</span>
        </div>
        {promotion.discount > 0 && (
          <span className="whitespace-nowrap text-sm font-medium text-emerald-600 dark:text-emerald-400">
            -{Currency(promotion.discount)}
          </span>
        )}
      </div>
      {promotion.needsReview && (
        <p className="pl-6 pt-1 text-xs text-amber-600 dark:text-amber-400">
          {/* El motivo lo escribe el servidor: lo vendido sin internet conserva su precio y lo demás entra a precio de lista. */}
          {promotion.reviewReason || t('drawer.items.promotionNeedsReview')}
        </p>
      )}
      <div className="pl-6">
        {items.map(item => (
          <ItemRow key={item.id} item={item} extra={extraDe(item)} />
        ))}
      </div>
    </div>
  )
}

export function ItemsSection({ order, venueId }: Props) {
  const { t } = useTranslation('orders')
  const extraDe = (item: OrderItem) =>
    venueId && item.creditPackId ? (
      <PackLine venueId={venueId} orderId={order.id} orderItemId={item.id} creadoEn={order.createdAt} />
    ) : undefined
  const items = order.items ?? []
  const subtotal = Number(order.subtotal ?? 0)
  const discount = Number((order as any).discountAmount ?? 0)
  const tax = Number(order.taxAmount ?? 0)
  const tip = Number(order.tipAmount ?? 0)
  // El descuento de un pedido de app es una promoción del canal, nunca una cortesía del negocio. Sus cargos (hz:a0119304:D2) y su total
  // con la propina una sola vez (hz:fe3173c2:D1): `totalesDelPedido`.
  const { isAppOrder, deliveryFee, total } = totalesDelPedido(order)
  // hz:a5bfc2b4:D2: el cargo por servicio de la cuenta. En un pedido de app lo que hay sobre la comida ya sale en «Cargos del pedido».
  const serviceCharge = isAppOrder ? 0 : Number(order.serviceChargeAmount ?? 0)
  // 100% off (discount covers full subtotal) = cortesía; anything less = descuento parcial.
  const isFullyComped = !isAppOrder && discount > 0 && subtotal > 0 && discount >= subtotal
  const discountLabel = isAppOrder
    ? t('drawer.totals.appPromotion')
    : isFullyComped
      ? t('drawer.totals.courtesy', { defaultValue: 'Cortesía' })
      : t('drawer.totals.discount')

  // Agrupación por promoción. Aditiva: si el server no manda `promotions` (o la
  // orden no trae combos), `promotionBlocks` queda vacío y la lista se pinta
  // plana, exactamente como antes.
  const promotions = order.promotions ?? []
  const itemsById = new Map(items.map(i => [i.id, i]))
  const claimedItemIds = new Set<string>()
  const promotionBlocks = promotions
    .map(promotion => {
      const promotionItems = promotion.itemIds.map(id => itemsById.get(id)).filter((i): i is OrderItem => Boolean(i))
      promotionItems.forEach(i => claimedItemIds.add(i.id))
      return { promotion, items: promotionItems }
    })
    .filter(block => block.items.length > 0)
  const looseItems = items.filter(i => !claimedItemIds.has(i.id))

  return (
    <section>
      <h2 className="text-lg font-semibold text-foreground mb-3">{t('drawer.sections.items')}</h2>
      <div className="rounded-lg border border-border bg-background px-4">
        {items.length > 0 ? (
          <>
            {promotionBlocks.map(block => (
              <PromotionBlock key={block.promotion.id} promotion={block.promotion} items={block.items} extraDe={extraDe} />
            ))}
            {looseItems.map(item => (
              <ItemRow key={item.id} item={item} extra={extraDe(item)} />
            ))}
          </>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">{t('drawer.items.noItems', { defaultValue: 'Sin productos' })}</p>
        )}
        <Separator className="my-2" />
        <div className="py-2 space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">{t('drawer.totals.subtotal')}</span>
            <span className="text-foreground">{Currency(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{discountLabel}</span>
              <span className={isFullyComped ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-foreground'}>
                -{Currency(discount)}
              </span>
            </div>
          )}
          {deliveryFee > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('drawer.totals.deliveryFee')}</span>
              <span className="text-foreground">{Currency(deliveryFee)}</span>
            </div>
          )}
          {serviceCharge > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('drawer.totals.serviceCharge')}</span>
              <span className="text-foreground">{Currency(serviceCharge)}</span>
            </div>
          )}
          {tax > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('drawer.totals.tax')}</span>
              <span className="text-foreground">{Currency(tax)}</span>
            </div>
          )}
          {tip > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{t('drawer.totals.tip')}</span>
              <span className="text-foreground">{Currency(tip)}</span>
            </div>
          )}
          <div className="flex justify-between pt-2 border-t border-border">
            <span className="font-semibold text-foreground">{t('drawer.totals.total')}</span>
            <span className="font-bold text-base text-foreground">{Currency(total)}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
