/**
 * ManualSalesUpload — "Subir ventas fuera de TPV" (PlayTelecom / Walmart).
 *
 * Upload page for the org-scoped manual-sales bulk import built in Tasks 5-9:
 * an operator drags in the "ventas fuera de TPV" Excel sheet, gets a dry-run
 * preview classified into crear ✅ / omitir ⏭️ / error ❌ (with a motivo per
 * skipped/failed row), then confirms to actually create the sales.
 *
 * Flow:
 *   1. <BulkUploadSection onUpload> → parseSalesFile(file) → previewManualSales(orgId, rows)
 *   2. Render the preview table (ICCID · Vendedor · Tienda · Fecha · Monto · Estado)
 *      bucketed by row index into crear/omitir/error, with counts per bucket.
 *   3. "Crear N ventas" (disabled when crear.length === 0) → applyManualSales(orgId, rows)
 *      → result summary (creadas / omitidas / errores).
 *   4. "Descargar template" → downloadTemplate().
 *
 * Access is gated by the route's <OwnerProtectedRoute> (OWNER/SUPERADMIN) — NOT by an
 * in-component <PermissionGate>. On /organizations/:orgId routes there is no active
 * venue, so useAccess().can() is disabled (use-access.ts: `enabled: !!venueId`) and
 * returns false for EVERYONE (incl. SUPERADMIN); a venue-scoped PermissionGate here
 * would render null and blank the whole page. This matches the sibling org pages
 * (OrgStockControlPage.tsx / OrgComisionesPage.tsx, which gate by role / route guard).
 * orgId comes from useCurrentOrganization(). The backend still enforces
 * `manual-sales:create` on the preview/apply endpoints.
 */
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, Download, SkipForward, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { GlassCard } from '@/components/ui/glass-card'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { toast } from '@/hooks/use-toast'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { numberAlertText, useOrgLinkingNumberEnabled } from '@/services/saleVerification.org.service'
import { BulkUploadSection } from '@/pages/playtelecom/Stock/components/BulkUploadSection'
import {
  applyManualSales,
  downloadTemplate,
  parseSalesFile,
  previewManualSales,
  type BulkManualSalesResult,
  type ManualSaleRow,
  type RowResult,
} from '@/services/manualSale.service'

type RowBucket = 'crear' | 'omitir' | 'error'

const BUCKET_BADGE: Record<RowBucket, { className: string; icon: typeof CheckCircle2 }> = {
  crear: { className: 'bg-green-500/15 text-green-600 dark:text-green-400 border-transparent', icon: CheckCircle2 },
  omitir: { className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-transparent', icon: SkipForward },
  error: { className: 'bg-destructive/15 text-destructive border-transparent', icon: XCircle },
}

/** Formats a row's `amount` for display — pass through the literal "No aplica" string as-is. */
function formatAmount(amount: ManualSaleRow['amount']): string {
  if (typeof amount === 'number') return `$${amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
  return amount
}

/** Cómo se pinta el resultado declarado de la venta ("Estatus de Venta" del Excel). */
const SALE_STATUS_BADGE: Record<'COMPLETED' | 'REJECTED', string> = {
  COMPLETED: 'bg-muted text-muted-foreground border-transparent',
  REJECTED: 'bg-destructive/15 text-destructive border-transparent',
}

interface PreviewRow {
  bucket: RowBucket
  row: ManualSaleRow
  motivo?: string
  /** Estatus normalizado por el backend; ausente en las filas que ni siquiera se pudieron resolver. */
  saleStatus?: 'COMPLETED' | 'REJECTED'
  linkingDuplicate?: boolean
  linkingDuplicateOf?: RowResult['linkingDuplicateOf']
  linkingDuplicateRows?: number[]
  portedDuplicate?: boolean
}

/** El final de un SIM, como lo dice el back-office («la SIM terminada en …12345F»). */
const simCorto = (iccid: string) => `…${iccid.slice(-6)}`

export default function ManualSalesUpload() {
  const { t } = useTranslation(['playtelecom', 'common'])
  const { orgId } = useCurrentOrganization()
  // `undefined` = todavía no se sabe (cargando o con error): NUNCA se trata como apagado.
  const { enabled: linkingEnabled, refetch: refetchLinking } = useOrgLinkingNumberEnabled(orgId)
  const showLinking = linkingEnabled === true

  const [rows, setRows] = useState<ManualSaleRow[]>([])
  // Columnas que el archivo trae y el parser NO leyó. Se muestran ANTES de confirmar:
  // una columna que el operador cree que se aplica y no se aplica degrada en silencio
  // al valor por defecto — y el default aquí es "venta aprobada", o sea dinero.
  const [unknownHeaders, setUnknownHeaders] = useState<string[]>([])
  const [preview, setPreview] = useState<BulkManualSalesResult | null>(null)
  const [isApplying, setIsApplying] = useState(false)
  const [result, setResult] = useState<BulkManualSalesResult | null>(null)
  // Cada archivo subido es una carga nueva. La respuesta de «Crear» de una carga anterior no se pinta sobre la actual (sus
  // índices son de otro archivo): sólo se avisa (Codex r2, hz:0b19f986:D6).
  const cargaActual = useRef(0)

  const handleUpload = async (file: File) => {
    cargaActual.current += 1
    setResult(null)
    setPreview(null)
    setUnknownHeaders([])

    let parsedRows: ManualSaleRow[] = []
    try {
      const parsed = await parseSalesFile(file)
      parsedRows = parsed.rows
      let unknown = parsed.unknownHeaders
      if (!showLinking) {
        // Apagado o sin saber: las columnas de número no viajan y vuelven a salir como encabezados no leídos.
        const extra = [
          parsedRows.some(r => r.linkingNumber !== undefined) && 'Número de vinculación',
          parsedRows.some(r => r.portedNumber !== undefined) && 'Número portado',
        ].filter((h): h is string => !!h)
        parsedRows = parsedRows.map(({ linkingNumber: _l, portedNumber: _p, ...rest }) => rest)
        unknown = [...unknown, ...extra]
      }
      setRows(parsedRows)
      setUnknownHeaders(unknown)

      if (!orgId) {
        return {
          total: parsedRows.length,
          success: 0,
          errors: parsedRows.length,
          errorDetails: [{ row: 0, error: t('manualSales.noOrg', { defaultValue: 'No se encontró la organización actual' }) }],
        }
      }

      const previewResult = await previewManualSales(orgId, parsedRows)
      setPreview(previewResult)

      return {
        total: parsedRows.length,
        success: previewResult.crear.length,
        errors: previewResult.error.length,
      }
    } catch (err) {
      // Never fail silently. Parse errors and backend rejections must surface: a swallowed
      // rejection leaves the operator staring at a dead "Cargar" button with no preview and
      // no status. (A row with a blank required cell no longer 400s the batch — since
      // 8-oct-2026 the server returns it in `error` with its own motivo.)
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        (err as Error)?.message ||
        t('manualSales.uploadError', { defaultValue: 'No se pudo procesar el archivo. Revísalo e inténtalo de nuevo.' })
      toast({
        title: t('manualSales.uploadErrorTitle', { defaultValue: 'Error al procesar el archivo' }),
        description: message,
        variant: 'destructive',
      })
      return {
        total: parsedRows.length,
        success: 0,
        errors: parsedRows.length || 1,
        errorDetails: [{ row: 0, error: message }],
      }
    }
  }

  const handleDownloadTemplate = () => {
    void downloadTemplate(showLinking)
  }

  const handleCreate = async () => {
    if (!orgId || !preview || preview.crear.length === 0) return

    const carga = cargaActual.current
    setIsApplying(true)
    try {
      const applyResult = await applyManualSales(orgId, rows)
      if (carga === cargaActual.current) {
        setResult(applyResult)
      } else {
        const creadas = applyResult.created ?? applyResult.crear.length
        toast({
          title: t('manualSales.previousResultTitle', { defaultValue: 'Terminó la carga anterior' }),
          description: [
            t('manualSales.createdSummary', { defaultValue: `${creadas} creadas`, count: creadas }),
            t('manualSales.omittedSummary', { defaultValue: `${applyResult.omitir.length} omitidas`, count: applyResult.omitir.length }),
            t('manualSales.erroredSummary', { defaultValue: `${applyResult.error.length} con error`, count: applyResult.error.length }),
          ].join(' · '),
        })
      }
    } finally {
      setIsApplying(false)
    }
  }

  // One display row per (index, bucket) in RowResult, joined back to the parsed
  // ManualSaleRow for the display columns (Vendedor/Fecha/Monto) that RowResult
  // itself doesn't carry. Memoized: this list feeds a table render.
  // Ya creadas, la tabla enseña cómo terminó CADA fila (el resultado), no lo que se iba a hacer (hz:0b19f986:D6).
  const previewRows = useMemo<PreviewRow[]>(() => {
    const fuente = result ?? preview
    if (!fuente) return []

    const toPreviewRows = (bucket: RowBucket, results: RowResult[]): PreviewRow[] =>
      results
        .map((r): PreviewRow | null => {
          const row = rows[r.index]
          if (!row) return null
          return {
            bucket,
            row,
            motivo: r.motivo,
            saleStatus: r.saleStatus,
            linkingDuplicate: r.linkingDuplicate,
            linkingDuplicateOf: r.linkingDuplicateOf,
            linkingDuplicateRows: r.linkingDuplicateRows,
            portedDuplicate: r.portedDuplicate,
          }
        })
        .filter((r): r is PreviewRow => r !== null)

    return [
      ...toPreviewRows('crear', fuente.crear),
      ...toPreviewRows('omitir', fuente.omitir),
      ...toPreviewRows('error', fuente.error),
    ].sort((a, b) => rows.indexOf(a.row) - rows.indexOf(b.row))
  }, [preview, result, rows])

  const crearCount = preview?.crear.length ?? 0
  const omitirCount = preview?.omitir.length ?? 0
  const errorCount = preview?.error.length ?? 0
  // Cuántas de las que se van a crear son ventas RECHAZADAS. Se muestra aparte
  // porque una rechazada creada por error queda como venta perdida y sólo se
  // deshace a mano: el operador tiene que verlas antes de confirmar.
  const rechazadasCount = preview?.crear.filter(r => r.saleStatus === 'REJECTED').length ?? 0
  const rechazadasCreadas = result?.crear.filter(r => r.saleStatus === 'REJECTED').length ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <PageTitleWithInfo
            title={t('manualSales.title', { defaultValue: 'Subir ventas fuera de TPV' })}
            className="text-xl font-bold tracking-tight"
            tooltip={t('manualSales.tooltip', {
              defaultValue:
                'Carga el Excel de ventas de SIMs realizadas fuera del TPV (por ejemplo, capturadas manualmente por el promotor).',
            })}
          />
          <p className="mt-1 text-sm text-muted-foreground">
            {t('manualSales.subtitle', { defaultValue: 'Sube el archivo, revisa la vista previa y confirma para crear las ventas.' })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {linkingEnabled === undefined && (
            <Button variant="ghost" onClick={refetchLinking}>
              {t('manualSales.retry', { defaultValue: 'Reintentar' })}
            </Button>
          )}
          <Button variant="outline" disabled={linkingEnabled === undefined} onClick={handleDownloadTemplate}>
            <Download className="mr-2 h-4 w-4" />
            {t('manualSales.downloadTemplate', { defaultValue: 'Descargar template' })}
          </Button>
        </div>
      </div>

      {/* BulkUploadSection is shared with the SIM-stock upload, whose default copy describes a
          stock CSV (serial/category/batch_id) and whose own "Plantilla" button downloads that
          stock template — both wrong here. Pass this page's copy and hide that button; the
          page header already offers the correct "Descargar template". */}
      <BulkUploadSection
        onUpload={handleUpload}
        accept=".xlsx,.csv"
        showTemplateButton={false}
        summaryLabels={{
          done: t('manualSales.uploadSummary.done', { defaultValue: 'Archivo leído' }),
          partial: t('manualSales.uploadSummary.partial', { defaultValue: 'Archivo leído, con filas con error' }),
          success: t('manualSales.uploadSummary.success', { defaultValue: 'Listas para crear' }),
          errors: t('manualSales.uploadSummary.errors', { defaultValue: 'Con error' }),
        }}
        dragDropLabel={t('manualSales.dragDrop', { defaultValue: 'Arrastra aquí tu Excel de ventas (.xlsx)' })}
        formatHint={
          showLinking
            ? t('manualSales.formatHintLinking', {
                defaultValue:
                  'Excel (.xlsx) con columnas: ID SIM, Promotor, ID Promotor, ID Tienda, Nombre de la Tienda, Fecha, Tipo de Venta, Forma de Pago, Monto de Venta, Número de vinculación y, en las portabilidades, Número portado. Opcionales: Estatus de Venta (Aprobada o Rechazada) y Motivo de Rechazo.',
              })
            : t('manualSales.formatHint', {
                defaultValue:
                  'Excel (.xlsx) con columnas: ID SIM, Promotor, ID Promotor, ID Tienda, Nombre de la Tienda, Fecha, Tipo de Venta, Forma de Pago, Monto de Venta. Opcionales: Estatus de Venta (Aprobada o Rechazada) y Motivo de Rechazo.',
              })
        }
      />

      {unknownHeaders.length > 0 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-4">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="text-sm">
              <p className="font-medium text-amber-700 dark:text-amber-400">
                {t('manualSales.unknownHeadersTitle', { defaultValue: 'Hay columnas de tu archivo que no estoy leyendo' })}
              </p>
              <p className="mt-1 text-amber-700/90 dark:text-amber-400/90">{unknownHeaders.join(' · ')}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {t('manualSales.unknownHeadersHint', {
                  defaultValue:
                    'Si alguna de ellas debía afectar la venta (por ejemplo el estatus), revisa que su nombre coincida con el de la plantilla antes de confirmar.',
                })}
              </p>
            </div>
          </div>
        </div>
      )}

      {result && (
        <GlassCard className="p-5">
          <div className="mb-2 flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-base font-semibold">{t('manualSales.resultTitle', { defaultValue: 'Resultado' })}</h2>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="text-green-600 dark:text-green-400">
              {t('manualSales.createdSummary', {
                defaultValue: `${result.created ?? 0} creada${(result.created ?? 0) === 1 ? '' : 's'}`,
                count: result.created ?? 0,
              })}
            </span>
            <span className="text-amber-600 dark:text-amber-400">
              {t('manualSales.omittedSummary', {
                defaultValue: `${result.omitir.length} omitida${result.omitir.length === 1 ? '' : 's'}`,
                count: result.omitir.length,
              })}
            </span>
            <span className="text-destructive">
              {t('manualSales.erroredSummary', {
                defaultValue: `${result.error.length} con error`,
                count: result.error.length,
              })}
            </span>
            {rechazadasCreadas > 0 && (
              <span className="text-muted-foreground">
                {t('manualSales.rejectedSummary', {
                  defaultValue: `de ellas, ${rechazadasCreadas} rechazada${rechazadasCreadas === 1 ? '' : 's'}`,
                  count: rechazadasCreadas,
                })}
              </span>
            )}
          </div>
          {result.error.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t('manualSales.retryHint', {
                defaultValue:
                  'Revisa el motivo de cada fila con «Error». Si dice que no se pudo confirmar, búscala en «Ventas» antes de volver a subirla; las demás corrígelas y sube sólo esas filas.',
              })}
            </p>
          )}
        </GlassCard>
      )}

      {preview && (
        <GlassCard className="p-5">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">
              {result
                ? t('manualSales.resultRowsTitle', { defaultValue: 'Resultado por fila' })
                : t('manualSales.previewTitle', { defaultValue: 'Vista previa' })}
            </h2>
            {!result && (
              <>
                <Badge className={BUCKET_BADGE.crear.className}>
                  {t('manualSales.crearCount', { defaultValue: `${crearCount} a crear`, count: crearCount })}
                </Badge>
                <Badge className={BUCKET_BADGE.omitir.className}>
                  {t('manualSales.omitirCount', { defaultValue: `${omitirCount} a omitir`, count: omitirCount })}
                </Badge>
                <Badge className={BUCKET_BADGE.error.className}>
                  {t('manualSales.errorCount', { defaultValue: `${errorCount} con error`, count: errorCount })}
                </Badge>
                {rechazadasCount > 0 && (
                  <Badge className={SALE_STATUS_BADGE.REJECTED}>
                    {t('manualSales.rejectedCount', {
                      defaultValue: `${rechazadasCount} rechazada${rechazadasCount === 1 ? '' : 's'}`,
                      count: rechazadasCount,
                    })}
                  </Badge>
                )}
              </>
            )}
          </div>

          {previewRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('manualSales.noRows', { defaultValue: 'El archivo no contiene filas para procesar.' })}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase text-muted-foreground">
                  <tr className="border-b border-input">
                    <th className="py-2 pr-3 font-medium">ICCID</th>
                    <th className="py-2 pr-3 font-medium">{t('manualSales.vendedor', { defaultValue: 'Vendedor' })}</th>
                    <th className="py-2 pr-3 font-medium">{t('manualSales.tienda', { defaultValue: 'Tienda' })}</th>
                    <th className="py-2 pr-3 font-medium">{t('manualSales.fecha', { defaultValue: 'Fecha' })}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t('manualSales.monto', { defaultValue: 'Monto' })}</th>
                    <th className="py-2 pr-3 font-medium">{t('manualSales.venta', { defaultValue: 'Venta' })}</th>
                    <th className="py-2 pr-3 font-medium">{t('manualSales.estado', { defaultValue: 'Estado' })}</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map(({ bucket, row, motivo, saleStatus, linkingDuplicate, portedDuplicate, ...choque }, idx) => {
                    const { className, icon: Icon } = BUCKET_BADGE[bucket]
                    // Con qué choca, a la vista y no sólo al pasar el ratón (hz:0b19f986:D2). Un servidor viejo no lo manda.
                    const conVenta =
                      choque.linkingDuplicateOf && numberAlertText({ code: 'LINKING_DUPLICATE', ...choque.linkingDuplicateOf })
                    const otrasFilas = (choque.linkingDuplicateRows ?? []).flatMap(i => (rows[i] ? [simCorto(rows[i].iccid)] : []))
                    return (
                      <tr key={`${row.iccid}-${idx}`} className="border-b border-input/50 align-top">
                        <td className="py-2 pr-3 font-mono text-xs">{row.iccid}</td>
                        <td className="py-2 pr-3">{row.promoterName || row.promoterCode || '—'}</td>
                        <td className="py-2 pr-3">{row.storeName}</td>
                        <td className="py-2 pr-3">{row.saleDate}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatAmount(row.amount)}</td>
                        <td className="py-2 pr-3">
                          {saleStatus ? (
                            <Badge className={SALE_STATUS_BADGE[saleStatus]}>
                              {saleStatus === 'REJECTED'
                                ? t('manualSales.saleStatus.rejected', { defaultValue: 'Rechazada' })
                                : t('manualSales.saleStatus.approved', { defaultValue: 'Aprobada' })}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">{row.saleStatus || '—'}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-1.5">
                            <Badge className={`gap-1 ${className}`}>
                              <Icon className="h-3 w-3" />
                              {result
                                ? t(`manualSales.bucketDone.${bucket}`, {
                                    defaultValue: bucket === 'crear' ? 'Creada' : bucket === 'omitir' ? 'Omitida' : 'Error',
                                  })
                                : t(`manualSales.bucket.${bucket}`, {
                                    defaultValue: bucket === 'crear' ? 'Crear' : bucket === 'omitir' ? 'Omitir' : 'Error',
                                  })}
                            </Badge>
                            {/* Sólo lo que manda el SERVIDOR: «desconocido» nunca es «apagado» en un aviso que protege dinero. */}
                            {(linkingDuplicate || portedDuplicate) && (
                              <Badge
                                className="border-transparent bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                title={[
                                  linkingDuplicate &&
                                    t('manualSales.linkingDuplicate', {
                                      defaultValue: 'Este número de vinculación ya fue registrado en otra venta',
                                    }),
                                  portedDuplicate &&
                                    t('manualSales.portedDuplicate', {
                                      defaultValue: 'Este número portado ya fue registrado en otra venta',
                                    }),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              >
                                {t('manualSales.duplicate', { defaultValue: 'Repetido' })}
                              </Badge>
                            )}
                            {motivo && <span className="text-xs text-muted-foreground">{motivo}</span>}
                          </div>
                          {conVenta && (
                            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                              {t('manualSales.duplicateOrg', {
                                number: row.linkingNumber ?? '',
                                detail: conVenta,
                                defaultValue: `${row.linkingNumber ?? ''}: ${conVenta}`,
                              })}
                            </p>
                          )}
                          {otrasFilas.length > 0 && (
                            <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                              {t('manualSales.duplicateInFile', {
                                sims: otrasFilas.join(', '),
                                defaultValue: `También en este archivo: SIM ${otrasFilas.join(', ')}`,
                              })}
                            </p>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!result && (
            <div className="mt-4 flex justify-end">
              <Button disabled={crearCount === 0 || isApplying} onClick={handleCreate}>
                {t('manualSales.createButton', {
                  defaultValue: `Crear ${crearCount} venta${crearCount === 1 ? '' : 's'}`,
                  count: crearCount,
                })}
              </Button>
            </div>
          )}
        </GlassCard>
      )}
    </div>
  )
}
