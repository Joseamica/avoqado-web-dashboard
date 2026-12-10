import api from '@/api'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { conSigno } from '@/lib/redondeoDeEfectivo'
import { useVenueDateTime } from '@/utils/datetime'
import { fechaDeLaUrl, juntarPaginas } from './cajaDespuesDelCorte'

/** Contrato del SERVIDOR (`services/shared/efectivoSinCorte.ts`, hz:de3ca3e4:D1 plan v12 §4). */
interface RenglonSinCorte {
  paymentId: string
  llave: string
  tipo: 'VENTA' | 'DEVOLUCION'
  montoCents: number
  hora: string
  horaDeRegistro: string
  orderId: string | null
  /** Opcional: el folio de la venta, si el servidor lo manda. */
  folio?: string | number | null
  aparato: string | null
  cobradoPor: string | null
}

interface PaginaSinCorte {
  /** El día de negocio que aplicó el servidor (AAAA-MM-DD). Un servidor anterior puede no mandarlo. */
  fecha?: string
  totalCents: number
  cuenta: number
  renglones: RenglonSinCorte[]
  siguiente: string | null
}

const POR_PAGINA = 50

/**
 * «Efectivo sin corte»: el efectivo de un día de negocio que no entró a ninguna caja (aparato en «Ninguna», cobro sin caja abierta…).
 * El día (4:00 a 4:00 en la zona de la sucursal), el total exacto y las páginas los decide el SERVIDOR. Sin `?fecha=` el servidor
 * toma «hoy»; un aviso puede abrir otro día con `?fecha=AAAA-MM-DD`.
 */
export function EfectivoSinCorte() {
  const { t } = useTranslation('shifts')
  const { can } = useAccess()
  const { venueId, fullBasePath } = useCurrentVenue()
  const { formatDateTime } = useVenueDateTime()
  const [params, setParams] = useSearchParams()
  const fecha = fechaDeLaUrl(params.get('fecha'))
  const puede = can('payments:read')

  // Sin `placeholderData`: al cambiar de día se ve «Cargando…», nunca los renglones ni el total del día anterior bajo el día nuevo.
  const lista = useInfiniteQuery({
    queryKey: ['cash-drawer', 'sin-corte', venueId, fecha ?? 'hoy'],
    queryFn: async ({ pageParam }) => {
      // «Ver más» sigue el día de la lista en pantalla: el que contestó el servidor en la primera página, aunque el usuario no
      // haya elegido día (si pasan las 4:00 entre una página y otra, el cursor no cae en el día nuevo).
      const dia = pageParam?.fecha ?? fecha
      return (
        await api.get<PaginaSinCorte>(`/api/v1/dashboard/venues/${venueId}/cash-without-drawer`, {
          params: { ...(dia ? { fecha: dia } : {}), ...(pageParam ? { cursor: pageParam.cursor } : {}), limite: POR_PAGINA },
        })
      ).data
    },
    initialPageParam: null as { cursor: string; fecha: string | null } | null,
    getNextPageParam: (last, paginas) =>
      last.siguiente ? { cursor: last.siguiente, fecha: fechaDeLaUrl(paginas[0]?.fecha) ?? null } : undefined,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: 1,
    enabled: !!venueId && puede,
  })

  // Al entrar desde el aviso (`?fecha=` en la URL al abrir), la pantalla baja hasta esta lista en cuanto carga. Sólo esa vez:
  // cambiar el día aquí mismo no mueve la pantalla.
  const tarjetaRef = useRef<HTMLDivElement>(null)
  const bajarAlCargar = useRef(!!fecha)
  const cargo = lista.data !== undefined
  useEffect(() => {
    if (!cargo || !bajarAlCargar.current) return
    bajarAlCargar.current = false
    tarjetaRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [cargo])

  if (!puede) return null

  const primera = lista.data?.pages[0]
  const renglones = juntarPaginas(lista.data?.pages.map(p => p.renglones) ?? [], r => r.llave)
  const elegirDia = (valor: string) => {
    const siguiente = new URLSearchParams(params)
    if (fechaDeLaUrl(valor)) siguiente.set('fecha', valor)
    else siguiente.delete('fecha')
    setParams(siguiente, { replace: true })
  }

  return (
    <Card ref={tarjetaRef} className="mt-6 scroll-mt-4 border-input" data-tour="cash-without-drawer">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle className="text-base">{t('drawer.withoutDrawer.title')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('drawer.withoutDrawer.subtitle')}</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">{t('drawer.withoutDrawer.day')}</span>
            <Input
              type="date"
              className="h-9 w-auto"
              value={fecha ?? primera?.fecha ?? ''}
              onChange={e => elegirDia(e.target.value)}
              data-tour="cash-without-drawer-day"
            />
          </label>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {lista.data !== undefined && <AvisoDeCarga query={lista} hayDatos />}
        {lista.data === undefined && !falloDeCarga(lista) ? (
          <p className="p-4 text-sm text-muted-foreground">{t('drawer.loading')}</p>
        ) : lista.data === undefined ? (
          <div className="p-4">
            <AvisoDeCarga query={lista} hayDatos={false} />
          </div>
        ) : renglones.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{t('drawer.withoutDrawer.empty')}</p>
        ) : (
          <>
            <p className="px-4 pb-2 text-sm" data-testid="sin-corte-total">
              {t('drawer.withoutDrawer.total', { count: primera?.cuenta ?? 0, amount: conSigno((primera?.totalCents ?? 0) / 100) })}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t('drawer.withoutDrawer.col.time')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.withoutDrawer.col.type')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.withoutDrawer.col.sale')}</th>
                    <th className="px-4 py-2 text-right font-medium">{t('drawer.withoutDrawer.col.amount')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.device')}</th>
                    <th className="px-4 py-2 font-medium">{t('drawer.withoutDrawer.col.by')}</th>
                  </tr>
                </thead>
                <tbody>
                  {renglones.map(r => (
                    <tr key={r.llave} className="border-t border-border">
                      <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(r.hora)}</td>
                      <td className="px-4 py-2">{t(r.tipo === 'DEVOLUCION' ? 'drawer.after.type.refund' : 'drawer.after.type.sale')}</td>
                      <td className="px-4 py-2">
                        {r.folio != null && r.folio !== '' && (
                          <span className="mr-2 tabular-nums">{t('drawer.withoutDrawer.folio', { folio: r.folio })}</span>
                        )}
                        {r.orderId ? (
                          <Link className="underline underline-offset-2" to={`${fullBasePath}/orders/${r.orderId}`}>
                            {t('drawer.withoutDrawer.viewSale')}
                          </Link>
                        ) : r.folio == null || r.folio === '' ? (
                          '—'
                        ) : null}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{conSigno(r.montoCents / 100)}</td>
                      <td className="px-4 py-2">{r.aparato ?? t('drawer.after.noDevice')}</td>
                      <td className="px-4 py-2">{r.cobradoPor ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {lista.hasNextPage && (
              <div className="flex justify-center border-t border-border p-3">
                <Button size="sm" variant="outline" disabled={lista.isFetchingNextPage} onClick={() => lista.fetchNextPage()}>
                  {lista.isFetchingNextPage ? t('drawer.loading') : t('drawer.after.more')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
