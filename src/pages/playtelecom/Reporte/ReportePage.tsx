/**
 * ReportePage - Closing Report (Excel-style view)
 *
 * Displays:
 * - Back button to supervisor
 * - Download .XLSX button
 * - Excel-style table with green headers
 * - Footer with total
 *
 * Access: MANAGER+ only
 */

import { useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft, Download, Table2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import { getClosingReportData, downloadClosingReportXlsx } from '@/services/storesAnalysis.service'
import { cn } from '@/lib/utils'

export function ReportePage() {
  const { t } = useTranslation(['playtelecom', 'common'])
  const navigate = useNavigate()
  const { activeVenue } = useAuth()
  const { fullBasePath, venueId } = useCurrentVenue()

  const reportQuery = useQuery({
    queryKey: ['stores-analysis', venueId, 'closing-report'],
    queryFn: () => getClosingReportData(venueId!),
    enabled: !!venueId,
    staleTime: 60000,
  })
  const { data: reportData } = reportQuery

  const rows = useMemo(() => reportData?.rows ?? [], [reportData])
  const total = useMemo(() => reportData?.totalAmount ?? rows.reduce((acc, r) => acc + r.amount, 0), [reportData, rows])

  const formatCurrency = useMemo(
    () => (value: number) =>
      new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: activeVenue?.currency || 'MXN',
        minimumFractionDigits: 2,
      }).format(value),
    [activeVenue?.currency],
  )

  const handleBack = useCallback(() => {
    navigate(`${fullBasePath}/playtelecom/supervisor`)
  }, [navigate, fullBasePath])

  const handleDownload = useCallback(async () => {
    if (!venueId) return
    try {
      const blob = await downloadClosingReportXlsx(venueId)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `reporte-cierre-${hoyParaArchivo(activeVenue?.timezone)}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Download failed:', err)
    }
  }, [venueId, activeVenue?.timezone])

  const saleTypeColor = (type: string) => {
    if (type.includes('Portabilidad')) return 'bg-purple-900/40 text-purple-300 border-purple-800'
    if (type.includes('Recarga')) return 'bg-amber-900/40 text-amber-300 border-amber-800'
    return 'bg-blue-900/40 text-blue-300 border-blue-800'
  }

  const saleStatusColor = (status?: string) => {
    switch (status) {
      case 'Aprobada':
        return 'bg-green-900/40 text-green-300 border-green-800'
      case 'En revisión por administración':
        return 'bg-yellow-900/40 text-yellow-300 border-yellow-800'
      case 'Revisar por promotor':
        return 'bg-red-900/40 text-red-300 border-red-800'
      case 'Sin verificación':
      default:
        return 'bg-muted/40 text-muted-foreground border-border'
    }
  }

  return (
    <div className="flex flex-col h-full -m-6">
      {/* Header */}
      <div className="shrink-0 h-14 border-b border-border/50 bg-background flex items-center justify-between px-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={handleBack} className="gap-1">
            <ArrowLeft className="w-4 h-4" />
            {t('playtelecom:reporte.back', { defaultValue: 'Atras' })}
          </Button>
          <h2 className="font-bold text-lg text-green-500 flex items-center gap-2">
            <Table2 className="w-5 h-5" />
            {t('playtelecom:reporte.title', { defaultValue: 'Reporte de Cierre (Vista Excel)' })}
          </h2>
        </div>
        <Button
          size="sm"
          onClick={handleDownload}
          className="bg-[#107c41] hover:bg-[#0b5c2f] gap-2"
        >
          <Download className="w-3.5 h-3.5" />
          {t('playtelecom:reporte.saveXlsx', { defaultValue: 'Guardar .XLSX' })}
        </Button>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto p-4 bg-muted/20">
        <AvisoDeCarga query={reportQuery} hayDatos={reportData !== undefined} />
        <div className="inline-block min-w-full shadow-md rounded-sm overflow-hidden bg-card">
          <table className="min-w-full border-collapse">
            <thead>
              <tr>
                <th className="w-10 text-center border border-border/50 px-3 py-2 text-xs font-semibold uppercase text-muted-foreground bg-muted/50">
                  #
                </th>
                {['Ciudad', 'Tienda', 'ICCID', 'Tipo Venta', 'Es Portabilidad', 'Status de Venta', 'Promotor', 'Fecha', 'Monto Cobrado'].map(h => (
                  <th
                    key={h}
                    className={cn(
                      'border border-green-900/50 px-3 py-2 text-xs font-semibold uppercase',
                      'bg-green-900/60 text-green-100',
                      h === 'Monto Cobrado' && 'text-right',
                      (h === 'Es Portabilidad' || h === 'Status de Venta') && 'text-center'
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reportData === undefined ? (
                !falloDeCarga(reportQuery) && <tr>
                  <td colSpan={10} className="p-0">
                    <div className="space-y-0">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="flex items-center gap-3 px-3 py-2 border-b border-border/30">
                          <Skeleton className="h-4 w-8" />
                          <Skeleton className="h-4 w-20" />
                          <Skeleton className="h-4 w-24" />
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-4 w-20" />
                          <Skeleton className="h-4 w-16" />
                          <Skeleton className="h-4 w-16" />
                          <Skeleton className="h-4 w-20 ml-auto" />
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center text-muted-foreground text-sm">
                    {t('playtelecom:reporte.noData', { defaultValue: 'No hay datos para mostrar' })}
                  </td>
                </tr>
              ) : rows.map(row => (
                <tr key={row.row} className="hover:bg-muted/20 transition">
                  <td className="text-center border border-border/30 px-3 py-2 text-xs font-mono text-muted-foreground bg-muted/30">
                    {row.row}
                  </td>
                  <td className="border border-border/30 px-3 py-2 text-sm">{row.city}</td>
                  <td className="border border-border/30 px-3 py-2 text-sm">{row.store}</td>
                  <td className="border border-border/30 px-3 py-2 font-mono text-xs">{row.iccid ?? '--'}</td>
                  <td className="border border-border/30 px-3 py-2">
                    <Badge className={cn('text-xs', saleTypeColor(row.saleType))}>
                      {row.saleType}
                    </Badge>
                  </td>
                  {/* Es Portabilidad — back-office filter for Walmart payout requirement */}
                  <td className="border border-border/30 px-3 py-2 text-center text-sm font-semibold">
                    {row.isPortabilidad ? (
                      <span className="text-purple-400">Si</span>
                    ) : (
                      <span className="text-muted-foreground">No</span>
                    )}
                  </td>
                  {/* Status de Venta — back-office documentation review status */}
                  <td className="border border-border/30 px-3 py-2 text-center">
                    <Badge className={cn('text-xs whitespace-normal text-center', saleStatusColor(row.saleStatus))}>
                      {row.saleStatus ?? 'Sin verificación'}
                    </Badge>
                  </td>
                  <td className="border border-border/30 px-3 py-2 text-sm">{row.promoter}</td>
                  <td className="border border-border/30 px-3 py-2 text-sm">{row.date}</td>
                  <td className="border border-border/30 px-3 py-2 text-right font-mono text-sm">
                    {formatCurrency(row.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            {reportData !== undefined && (
              <tfoot>
                <tr className="bg-muted/50 font-bold">
                  <td colSpan={9} className="border border-border/30 px-3 py-3 text-right text-sm uppercase">
                    {t('playtelecom:reporte.total', { defaultValue: 'Total' })}
                  </td>
                  <td className="border border-border/30 px-3 py-3 text-right font-mono text-lg text-green-400">
                    {formatCurrency(total)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  )
}

export default ReportePage
