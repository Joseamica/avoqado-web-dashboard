import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import api from '@/api'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useVenueDateTime } from '@/utils/datetime'

/** Contrato del SERVIDOR (`services/shared/cajonSinVenta.service.ts`, hz:e255fb63:D1). */
interface Apertura {
  id: string
  openedAt: string
  /** `true`: el reloj del aparato no era creíble; `openedAt` es cuando llegó. */
  openedAtIsArrival: boolean
  receivedAt: string
  staffName: string
  authorizedByName: string | null
  uploadedByName: string | null
  deviceName: string | null
  result: 'SENT' | 'FAILED' | 'UNKNOWN'
}

interface Aperturas {
  opens: Apertura[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

const POR_PAGINA = 10
/** Con internet llega al momento; más de esto es que el aparato estaba sin conexión. */
const TARDO_MS = 5 * 60_000

/**
 * «Cajón abierto sin venta»: cada vez que alguien tocó «Abrir cajón» en el POS. No mueve dinero ni entra en el corte. Lo ve quien ve el
 * efectivo esperado, y sale aunque nunca se haya abierto una caja.
 */
export function CajonSinVenta() {
  const { t } = useTranslation('shifts')
  const { can } = useAccess()
  const { venueId } = useCurrentVenue()
  const { formatDateTime } = useVenueDateTime()
  const [page, setPage] = useState(1)
  const puede = can('cash-drawer:view-expected')

  const lista = useQuery({
    queryKey: ['cash-drawer', 'sin-venta', venueId, page],
    queryFn: async () =>
      (
        await api.get<Aperturas>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/no-sale-opens`, {
          params: { page, pageSize: POR_PAGINA },
        })
      ).data,
    // Entre páginas de la MISMA sucursal se queda la anterior en vez de parpadear; al cambiar de sucursal, no.
    placeholderData: (anterior, consulta) => (consulta?.queryKey[2] === venueId ? anterior : undefined),
    enabled: !!venueId && puede,
  })

  if (!puede) return null

  const { opens = [], pagination } = lista.data ?? {}
  const totalPages = pagination?.totalPages ?? 1
  // La página que de verdad se ve: mientras baja la siguiente siguen a la vista los renglones de la anterior.
  const enPantalla = pagination?.page ?? page

  return (
    <Card className="mt-6 border-input" data-tour="cash-drawer-no-sale">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('drawer.noSale.title')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('drawer.noSale.subtitle')}</p>
      </CardHeader>
      <CardContent className="p-0">
        {lista.data !== undefined && <AvisoDeCarga query={lista} hayDatos />}
        {lista.data === undefined && !falloDeCarga(lista) ? (
          <p className="p-4 text-sm text-muted-foreground">{t('drawer.loading')}</p>
        ) : lista.data === undefined ? (
          <div className="p-4">
            <AvisoDeCarga query={lista} hayDatos={false} volverAlInicio={page > 1 ? () => setPage(1) : undefined} />
          </div>
        ) : pagination?.total === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{t('drawer.noSale.empty')}</p>
        ) : (
          <>
            <p className="px-4 pb-2 text-sm" data-testid="cajon-sin-venta-total">
              {t('drawer.noSale.total', { count: pagination?.total ?? 0 })}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t('drawer.noSale.col.time')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.noSale.col.by')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.noSale.col.authorizedBy')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.device')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.noSale.col.result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {opens.map(o => (
                    <tr key={o.id} className="border-t border-border">
                      <td className="px-4 py-2 whitespace-nowrap">
                        {formatDateTime(o.openedAt)}
                        {(o.openedAtIsArrival || Date.parse(o.receivedAt) - Date.parse(o.openedAt) > TARDO_MS) && (
                          <span className="block text-xs text-muted-foreground">
                            {o.openedAtIsArrival
                              ? t('drawer.noSale.arrivalOnly')
                              : t('drawer.noSale.arrivedLate', { time: formatDateTime(o.receivedAt) })}
                          </span>
                        )}
                      </td>
                      <td className="min-w-40 px-4 py-2">
                        {o.staffName}
                        {o.uploadedByName && (
                          <span className="block text-xs text-muted-foreground">
                            {t('drawer.noSale.uploadedBy', { name: o.uploadedByName })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2">{o.authorizedByName ?? '—'}</td>
                      <td className="px-4 py-2">{o.deviceName ?? '—'}</td>
                      <td className="px-4 py-2">{t(`drawer.noSale.result.${o.result}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-border p-3 text-sm">
            <span className="text-muted-foreground">{t('drawer.page', { page: enPantalla, total: totalPages })}</span>
            <Button
              size="sm"
              variant="outline"
              aria-label={t('drawer.noSale.previous')}
              disabled={lista.isPlaceholderData || page <= 1}
              onClick={() => setPage(p => p - 1)}
            >
              ‹
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label={t('drawer.noSale.next')}
              disabled={lista.isPlaceholderData || page >= totalPages}
              onClick={() => setPage(p => p + 1)}
            >
              ›
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
