import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { DateTime } from 'luxon'
import { Currency } from '@/utils/currency'
import { ComparisonPeriod } from './useDashboardData'
import type { Cambio } from '@/lib/cambioDeCifra'
import { useVenueDateTime } from '@/utils/datetime'
import { DashboardProgressiveService, type FilasDeDetalle } from '@/services/dashboard.progressive.service'

const comoNumero = (c: Cambio): number | null => (typeof c === 'number' ? c : null)

interface UseDashboardExportProps {
  venueId: string
  selectedRange: { from: Date; to: Date }
  basicData: any
  filteredPayments: any[]
  filteredReviews: any[]
  paymentMethodsData: any[]
  totalAmount: number
  fiveStarReviews: number
  tipStats: { totalTips: number; avgTipPercentage: number | string | null }
  compareType: ComparisonPeriod
  comparacionLista?: boolean
  /** D15: las tarjetas (periodo actual o de comparación) vinieron marcadas `legacyUnavailable`. */
  cobrosQrIncompletos?: boolean
  comparisonLabel: string
  /** hz:117e7d39:D9: hasta qué momento se leyó el periodo anterior (`null` = completo). */
  comparacionHasta?: Date | null
  compareAmount: number
  compareFiveStarReviews: number
  compareTipStats: { totalTips: number; avgTipPercentage: number | string | null }
  amountChangePercentage: Cambio
  reviewsChangePercentage: Cambio
  tipsChangePercentage: Cambio
  tipAvgChangePercentage: Cambio
}

export const useDashboardExport = ({
  venueId,
  selectedRange,
  basicData,
  filteredPayments,
  filteredReviews,
  paymentMethodsData,
  totalAmount,
  fiveStarReviews,
  tipStats,
  compareType,
  comparacionLista,
  cobrosQrIncompletos,
  comparisonLabel,
  comparacionHasta,
  compareAmount,
  compareFiveStarReviews,
  compareTipStats,
  amountChangePercentage,
  reviewsChangePercentage,
  tipsChangePercentage,
  tipAvgChangePercentage,
}: UseDashboardExportProps) => {
  const { t, i18n } = useTranslation('home')
  const { formatDate } = useVenueDateTime()
  const [exportLoading, setExportLoading] = useState(false)

  const loadCompleteExportRows = useCallback(async (): Promise<FilasDeDetalle[]> => {
    const service = new DashboardProgressiveService(venueId)
    try {
      return await Promise.all([
        service.getAllBasicMetricDetails('payments', selectedRange),
        service.getAllBasicMetricDetails('reviews', selectedRange),
      ])
    } catch (error: any) {
      // Safe rolling-deploy fallback: an older server has no details route, but
      // also has no `meta` and therefore returned the complete legacy arrays.
      if (error?.response?.status === 404 && !basicData?.meta) {
        return [filteredPayments, filteredReviews]
      }
      throw error
    }
  }, [venueId, selectedRange, basicData?.meta, filteredPayments, filteredReviews])

  // Helper function to convert data to CSV
  const convertToCSV = (data: any[], headers: string[]): string => {
    const csvHeaders = headers.join(',')
    const csvRows = data.map(row =>
      headers
        .map(header => {
          const value = row[header] ?? ''
          // Escape commas and quotes in values
          const stringValue = String(value).replace(/"/g, '""')
          return `"${stringValue}"`
        })
        .join(','),
    )
    return [csvHeaders, ...csvRows].join('\n')
  }

  const exportToCSV = useCallback(async () => {
    if (!basicData) return

    setExportLoading(true)
    try {
      const [completePayments, completeReviews] = await loadCompleteExportRows()

      // Prepare payment data for CSV
      const paymentsForCSV = completePayments.map(payment => ({
        id: payment.id,
        amount: payment.amount,
        method: payment.method,
        source: payment.source || '',
        cardBrand: payment.cardBrand || '',
        maskedPan: payment.maskedPan || '',
        createdAt: formatDate(payment.createdAt),
        tips: payment.tips?.reduce((sum: number, tip: any) => sum + Number(tip.amount), 0) || 0,
        status: payment.status,
      }))

      // Prepare reviews data for CSV
      const reviewsForCSV = completeReviews.map(review => ({
        id: review.id,
        stars: review.stars,
        comment: review.comment || '',
        createdAt: formatDate(review.createdAt),
        customerName: review.customerName || '',
      }))

      // Prepare payment methods summary for CSV
      const paymentMethodsForCSV = paymentMethodsData.map(method => ({
        method: method.method,
        total: method.total,
        count: method.count || 0,
      }))

      // Create CSV content
      const paymentsCSV = convertToCSV(paymentsForCSV, [
        'id',
        'amount',
        'method',
        'source',
        'cardBrand',
        'maskedPan',
        'createdAt',
        'tips',
        'status',
      ])

      const reviewsCSV = convertToCSV(reviewsForCSV, ['id', 'stars', 'comment', 'createdAt', 'customerName'])

      const paymentMethodsCSV = convertToCSV(paymentMethodsForCSV, ['method', 'total', 'count'])

      // D15: si a las tarjetas o a CUALQUIER página del detalle le faltaron cobros del sistema anterior de QR, el archivo lo dice
      // arriba. La marca del detalle se lee del arreglo original (`.map` la pierde).
      const incompleto = cobrosQrIncompletos || completePayments.legacyUnavailable

      // Combine all data with section headers
      const combinedCSV = [
        ...(incompleto ? ['# ' + t('common:loadFailure.legacyQr'), ''] : []),
        '# ' + t('export.payments'),
        paymentsCSV,
        '',
        '# ' + t('export.reviews'),
        reviewsCSV,
        '',
        '# ' + t('export.paymentMethods'),
        paymentMethodsCSV,
        '',
        '# ' + t('export.summary'),
        `"${t('cards.totalSales')}","${Currency(totalAmount)}"`,
        `"${t('cards.fiveStars')}","${fiveStarReviews}"`,
        `"${t('cards.totalTips')}","${Currency(tipStats.totalTips)}"`,
        `"${t('cards.avgTipPercentage')}","${tipStats.avgTipPercentage == null ? '—' : `${tipStats.avgTipPercentage}%`}"`,
      ].join('\n')

      // Create and download file
      const blob = new Blob([combinedCSV], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `dashboard-data-${DateTime.now().toFormat('yyyy-MM-dd')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (error) {
      console.error('Export to CSV failed:', error)
    } finally {
      setExportLoading(false)
    }
  }, [basicData, loadCompleteExportRows, cobrosQrIncompletos, paymentMethodsData, totalAmount, fiveStarReviews, tipStats, t, formatDate])

  const exportToJSON = useCallback(async () => {
    if (!basicData) return

    setExportLoading(true)
    try {
      const [completePayments, completeReviews] = await loadCompleteExportRows()

      // Prepare comprehensive data for JSON export
      const exportData = {
        metadata: {
          exportDate: new Date().toISOString(),
          dateRange: {
            from: selectedRange.from.toISOString(),
            to: selectedRange.to.toISOString(),
          },
          venue: venueId,
          locale: i18n.language,
          // D15: mismo aviso que el CSV (tarjetas o alguna página del detalle sin los cobros del sistema anterior de QR).
          ...(cobrosQrIncompletos || completePayments.legacyUnavailable
            ? { legacyUnavailable: true, warning: t('common:loadFailure.legacyQr') }
            : {}),
        },
        summary: {
          totalSales: totalAmount,
          fiveStarReviews,
          totalTips: tipStats.totalTips,
          avgTipPercentage: tipStats.avgTipPercentage == null ? null : parseFloat(String(tipStats.avgTipPercentage)),
          totalPayments: completePayments.length,
          totalReviews: completeReviews.length,
        },
        payments: completePayments.map(payment => ({
          ...payment,
          tips: payment.tips?.reduce((sum: number, tip: any) => sum + Number(tip.amount), 0) || 0,
          createdAt: new Date(payment.createdAt).toISOString(),
        })),
        reviews: completeReviews.map(review => ({
          ...review,
          createdAt: new Date(review.createdAt).toISOString(),
        })),
        paymentMethods: paymentMethodsData,
        // Hasta leer el periodo anterior, sus ceros y su «+100 %» no van en el archivo.
        comparison: compareType && comparacionLista
          ? {
              type: compareType,
              label: comparisonLabel,
              // El periodo anterior se leyó sólo hasta este momento («a la misma hora»); `null` = completo (hz:117e7d39:D9).
              comparedUntil: comparacionHasta?.toISOString() ?? null,
              data: {
                totalSales: compareAmount,
                fiveStarReviews: compareFiveStarReviews,
                totalTips: compareTipStats.totalTips,
                avgTipPercentage: compareTipStats.avgTipPercentage == null ? null : parseFloat(String(compareTipStats.avgTipPercentage)),
              },
              // Números como siempre (o `null` sin dato); lo que antes era 0 va en `newSincePreviousZero`, no como «+100 %»
              // (hz:117e7d39:D8). El archivo lleva lo que la pantalla enseñaba al tocar «Exportar».
              percentageChanges: {
                sales: comoNumero(amountChangePercentage),
                reviews: comoNumero(reviewsChangePercentage),
                tips: comoNumero(tipsChangePercentage),
                avgTipPercentage: comoNumero(tipAvgChangePercentage),
              },
              newSincePreviousZero: (
                [
                  ['sales', amountChangePercentage],
                  ['reviews', reviewsChangePercentage],
                  ['tips', tipsChangePercentage],
                  ['avgTipPercentage', tipAvgChangePercentage],
                ] as const
              )
                .filter(([, c]) => c === 'nuevo')
                .map(([k]) => k),
            }
          : null,
      }

      // Create and download file
      const jsonString = JSON.stringify(exportData, null, 2)
      const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `dashboard-data-${DateTime.now().toFormat('yyyy-MM-dd')}.json`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (error) {
      console.error('Export to JSON failed:', error)
    } finally {
      setExportLoading(false)
    }
  }, [
    basicData,
    loadCompleteExportRows,
    paymentMethodsData,
    totalAmount,
    fiveStarReviews,
    tipStats,
    selectedRange,
    venueId,
    i18n.language,
    t,
    compareType,
    comparacionLista,
    cobrosQrIncompletos,
    comparisonLabel,
    comparacionHasta,
    compareAmount,
    compareFiveStarReviews,
    compareTipStats,
    amountChangePercentage,
    reviewsChangePercentage,
    tipsChangePercentage,
    tipAvgChangePercentage,
  ])

  return {
    exportLoading,
    exportToCSV,
    exportToJSON,
  }
}
