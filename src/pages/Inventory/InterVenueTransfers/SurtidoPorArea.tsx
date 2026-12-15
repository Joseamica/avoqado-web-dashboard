import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DateRangePicker } from '@/components/date-range-picker'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { motivoDelError } from '@/lib/motivoDelError'
import { interVenueTransferService } from '@/services/interVenueTransfer.service'
import { getLast30Days } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'

/**
 * «Surtido por área» (hz:5e629f81:D4): lo que salió de esta sucursal en esos días, por tienda, área e insumo. Todas las sumas las hace el
 * SERVIDOR con las reglas de la remisión; aquí sólo se enseñan.
 */
export function SurtidoPorArea() {
  const { t, i18n } = useTranslation('inventory')
  const { getShortLabel } = useUnitTranslation()
  const { venue, venueId } = useCurrentVenue()
  const zona = venue?.timezone ?? 'America/Mexico_City'
  const [rango, setRango] = useState(() => getLast30Days(zona))
  const from = fechaDelNegocio(rango.from, zona).toISODate()!
  const to = fechaDelNegocio(rango.to, zona).toISODate()!

  const query = useQuery({
    queryKey: ['inter-venue-transfers', 'supplied-by-area', venueId, from, to],
    queryFn: () => interVenueTransferService.suppliedByArea(venueId!, from, to),
    enabled: !!venueId,
  })
  const fallo = falloDeCarga(query)
  const pesos = new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: venue?.currency || 'MXN' })
  const importe = (monto: string | null) => (monto === null ? t('interVenueTransfers.form.noPrice') : pesos.format(Number(monto)))
  const data = query.data

  return (
    <div className="space-y-4" data-tour="inter-venue-transfers-supplied">
      <div className="flex flex-wrap items-center gap-3">
        <DateRangePicker
          initialDateFrom={rango.from}
          initialDateTo={rango.to}
          align="start"
          showCompare={false}
          onUpdate={({ range }) => setRango({ from: range.from, to: range.to ?? range.from })}
        />
        <p className="text-sm text-muted-foreground">{t('interVenueTransfers.supplied.hint')}</p>
      </div>

      {fallo && (
        <SummaryQueryBoundary
          isError
          message={motivoDelError(query.error, t('interVenueTransfers.messages.loadError'))}
          retryLabel={t('common:retry')}
          onRetry={() => void query.refetch()}
        >
          {null}
        </SummaryQueryBoundary>
      )}
      {!data && !fallo && (
        <div className="flex min-h-56 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
      {data && (
        <Card className="border-input">
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('interVenueTransfers.supplied.areaAndMaterial')}</TableHead>
                  <TableHead className="text-right">{t('interVenueTransfers.form.quantity')}</TableHead>
                  <TableHead className="text-right">{t('interVenueTransfers.detail.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.areas.map(grupo => (
                  <Fragment key={`${grupo.destinationVenueId}|${grupo.area ?? ''}`}>
                    <TableRow className="bg-muted/50 font-medium">
                      <TableCell colSpan={2}>
                        {grupo.destinationVenueName} · {grupo.area ?? t('interVenueTransfers.supplied.noArea')}
                      </TableCell>
                      <TableCell className="text-right">{importe(grupo.amount)}</TableCell>
                    </TableRow>
                    {grupo.items.map(insumo => (
                      <TableRow key={`${insumo.rawMaterialId}|${insumo.unit}`}>
                        <TableCell className="pl-8">{insumo.name}</TableCell>
                        <TableCell className="text-right">
                          {Number(insumo.quantity)} {getShortLabel(insumo.unit)}
                        </TableCell>
                        <TableCell className="text-right">
                          {importe(insumo.amount)}
                          {insumo.amount !== null && insumo.missingPrice && (
                            <p className="text-xs text-muted-foreground">{t('interVenueTransfers.supplied.partOfIt')}</p>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
                {data.areas.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="h-40 text-center text-muted-foreground">
                      {t('interVenueTransfers.supplied.empty')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
              {data.totalAmount !== null && (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={2}>
                      {t(data.missingPrice ? 'interVenueTransfers.detail.partialTotal' : 'interVenueTransfers.detail.total')}
                    </TableCell>
                    <TableCell className="text-right">{importe(data.totalAmount)}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
