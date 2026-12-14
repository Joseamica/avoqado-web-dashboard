import { useQuery } from '@tanstack/react-query'
import { PackageSearch } from 'lucide-react'
import { Component, type ReactNode, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { purchaseOrderService, type ArticuloYaPedido } from '@/services/purchaseOrder.service'

/**
 * D54 (hz:77bc0e80:D54): «Ya pedido: 30 kg en la orden OC-12 · Enviada», bajo cada artículo que ya viene en OTRA orden
 * abierta de la sucursal. Sólo avisa; nunca frena el guardado, y si la consulta falla no se enseña nada.
 */

type Renglon = { rawMaterialId?: string | null; productId?: string | null }

/** El servidor acepta hasta 100 artículos por consulta: una orden más larga se pregunta por lotes. */
const LOTE = 100
/**
 * El aviso no se relee solo con el formulario abierto (dirección B, founder 9-dic: como Toast y Odoo, y sin consultas de
 * fondo). Al volver a la pestaña sí se relee, y lo leído hace más de esto ya pudo recibirse o cancelarse: no se enseña
 * mientras llega la lectura nueva (Codex r2 #2).
 */
const VIGENCIA_MS = 90_000
const llaveDe = (r: Renglon) => (r.rawMaterialId ? `rm:${r.rawMaterialId}` : r.productId ? `p:${r.productId}` : '')

/**
 * Lee lo ya pedido de los artículos que están HOY en el formulario (también los que llegaron sin elegirse uno por uno:
 * duplicar una orden, agregar una familia). Se vuelve a leer al cambiar los artículos y al regresar a la pestaña.
 */
// eslint-disable-next-line react-refresh/only-export-components -- el hook y su aviso viajan juntos
export function useYaPedido(venueId: string | undefined, items: Renglon[], excludeOrderId?: string) {
  const conArticulo = items.map(llaveDe).filter(Boolean)
  const llaves = [...new Set(conArticulo)].sort().join(',')
  const { data, isError, isFetching, dataUpdatedAt } = useQuery({
    // Renglón por renglón, en su orden: repetir un artículo o cambiar un renglón por otro que ya está en la orden también es
    // «cambiar los artículos» (Codex r4 #5 y r5 #5). La pregunta sigue siendo una por artículo (`llaves`).
    queryKey: ['purchase-orders-on-order', venueId, excludeOrderId ?? null, conArticulo.join(',')],
    queryFn: async ({ signal }) => {
      const todas = llaves.split(',')
      const lotes = Array.from({ length: Math.ceil(todas.length / LOTE) }, (_, k) => todas.slice(k * LOTE, (k + 1) * LOTE))
      const respuestas = await Promise.all(
        lotes.map(lote =>
          purchaseOrderService.getOnOrder(
            venueId!,
            {
              rawMaterialIds: lote.filter(l => l.startsWith('rm:')).map(l => l.slice(3)),
              productIds: lote.filter(l => l.startsWith('p:')).map(l => l.slice(2)),
              ...(excludeOrderId ? { excludeOrderId } : {}),
            },
            signal,
          ),
        ),
      )
      return respuestas.flat()
    },
    enabled: !!venueId && llaves !== '',
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
    // Sin internet la lectura se INTENTA (y falla): en pausa dejaría a la vista la cantidad de antes (Codex r3 #7).
    networkMode: 'always',
  })

  // Una lectura que falló, o una vieja con la nueva todavía en camino, no deja a la vista el aviso anterior: pudo recibirse
  // o cancelarse mientras tanto.
  const sinDato = isError || (isFetching && Date.now() - dataUpdatedAt > VIGENCIA_MS)
  const porLlave = useMemo(() => new Map((sinDato ? [] : (data ?? [])).map(a => [llaveDe(a), a] as const)), [data, sinDato])
  return useCallback((item: Renglon | undefined) => (item ? porLlave.get(llaveDe(item)) : undefined), [porLlave])
}

type PropsDelAviso = { pedido?: ArticuloYaPedido; orderBasePath: string }

/**
 * El aviso es opcional y nunca tumba la captura: si pintarlo truena (una respuesta rara que pasó el filtro del servicio),
 * ese renglón sólo se queda sin aviso (Codex r6 #4). Barrera propia y mínima: la general de la app pinta una pantalla
 * completa de error y arranca i18n al importarse.
 */
class SinAvisoSiTruena extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false }
  static getDerivedStateFromError = () => ({ fallo: true })
  render() {
    return this.state.fallo ? null : this.props.children
  }
}

export function AvisoYaPedido(props: PropsDelAviso) {
  return (
    <SinAvisoSiTruena>
      <Aviso {...props} />
    </SinAvisoSiTruena>
  )
}

function Aviso({ pedido, orderBasePath }: PropsDelAviso) {
  const { t } = useTranslation('purchaseOrders')
  const { getShortLabel } = useUnitTranslation()
  if (!pedido?.ordenes.length) return null
  const mas = pedido.totalDeOrdenes - new Set(pedido.ordenes.map(o => o.id)).size

  return (
    <div role="status" data-tour="po-on-order" className="mt-1.5 flex gap-1.5 text-xs text-muted-foreground">
      <PackageSearch className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <div className="space-y-0.5">
        {pedido.ordenes.map(o => (
          <p key={`${o.id}|${o.unit}|${o.presentationName ?? ''}`}>
            {t('onOrder.line', {
              quantity: String(Number(Number(o.pendiente).toFixed(3))),
              unit: o.presentationName || getShortLabel(o.unit),
              folio: o.orderNumber,
              // «En camino» afirmaría que la mercancía ya salió; el aviso sólo dice que falta por recibir (Codex r3 #11).
              status: o.status === 'SHIPPED' ? t('onOrder.pendingReceipt') : t(`statuses.${o.status}`),
            })}{' '}
            <a
              href={`${orderBasePath}/${encodeURIComponent(o.id)}`}
              target="_blank"
              rel="noopener"
              className="font-medium text-foreground underline underline-offset-2"
            >
              {t('onOrder.viewOrder')}
            </a>
          </p>
        ))}
        {mas > 0 && <p>{t('onOrder.more', { count: mas })}</p>}
      </div>
    </div>
  )
}
