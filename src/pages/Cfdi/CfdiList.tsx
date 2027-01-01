import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { DateTime } from 'luxon'
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { Clock, Download, FilePlus2, FileText, Loader2, Mail, MoreHorizontal, RefreshCw, Search, X, XCircle } from 'lucide-react'

import DataTable from '@/components/data-table'
import { CheckboxFilterContent, FilterPill, FilterPillBar } from '@/components/filters'
import { DateRangePicker } from '@/components/date-range-picker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAccess } from '@/hooks/use-access'
import { useDebounce } from '@/hooks/useDebounce'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useVenueDateTime } from '@/utils/datetime'
import { Currency } from '@/utils/currency'
import {
  useCfdis,
  useConsultarCancelacion,
  useDownloadCfdiFile,
  useExtraccionesPendientes,
  useProductosSinClaveSat,
} from '@/hooks/use-cfdi'
import { FeatureGate } from '@/components/billing/FeatureGate'
import cfdiService, { type Cfdi, type CfdiFlow } from '@/services/cfdi.service'
import { CancelCfdiDialog } from './components/CancelCfdiDialog'
import { ExtraccionesPendientesAviso } from './components/ExtraccionesPendientesAviso'
import { ProductosSinClaveAviso } from './components/ProductosSinClaveAviso'
import { FaltaParaFacturarDialog } from './components/FaltaParaFacturarDialog'
import { useFaltaParaFacturar } from './components/faltaParaFacturar'
import { nombreDeLaForma } from './components/facturaGlobalUi'
import { GlobalComplementariaDialog } from './components/GlobalComplementariaDialog'
import { IssueCfdiDialog } from './components/IssueCfdiDialog'
import { PickOrderToInvoiceDialog } from './components/PickOrderToInvoiceDialog'
import { ReplaceCfdiDialog } from './components/ReplaceCfdiDialog'
import { SendCfdiEmailDialog } from './components/SendCfdiEmailDialog'
import {
  STATUS_GROUPS,
  estatusDelServidor,
  conDudaConocida,
  insigniaDeEstatus,
  mesEnCurso,
  sePuedeConsultarLaCancelacion,
  sePuedeReenviar,
  sePuedeTerminarLaSustitucion,
  textoDeLaCancelacion,
  ticketDeLaVenta,
  todasLasFechas,
} from './cfdiListFilters'
import { renglonesDelExcel } from './facturasExcel'

const FLOW_OPTIONS: CfdiFlow[] = ['STAFF_B', 'AUTOFACTURA_A', 'GLOBAL_C']

/**
 * Placeholder rows shown BEHIND the teaser blur when the venue lacks the CFDI
 * feature. Realistic-looking fake data so the paywall reads like a real screen.
 * Never hits the API — purely visual.
 */
const SAMPLE_CFDIS: Cfdi[] = [
  {
    id: 'sample-1',
    type: 'I',
    status: 'STAMPED',
    flow: 'STAFF_B',
    isGlobal: false,
    orderId: null,
    receptorRfc: 'XAXX010101000',
    receptorNombre: 'Cliente Mostrador',
    serie: 'A',
    folio: '1042',
    uuid: null,
    subtotalCents: 45000,
    taxCents: 7200,
    totalCents: 52200,
    stampedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    cancelStatus: null,
    xmlUrl: null,
    pdfUrl: null,
    globalPeriod: null,
  },
  {
    id: 'sample-2',
    type: 'I',
    status: 'STAMPED',
    flow: 'AUTOFACTURA_A',
    isGlobal: false,
    orderId: null,
    receptorRfc: 'GODE561231GR8',
    receptorNombre: 'Distribuidora del Norte SA de CV',
    serie: 'A',
    folio: '1041',
    uuid: null,
    subtotalCents: 128000,
    taxCents: 20480,
    totalCents: 148480,
    stampedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    cancelStatus: null,
    xmlUrl: null,
    pdfUrl: null,
    globalPeriod: null,
  },
  {
    id: 'sample-3',
    type: 'I',
    status: 'STAMPED',
    flow: 'GLOBAL_C',
    isGlobal: true,
    orderId: null,
    receptorRfc: 'XAXX010101000',
    receptorNombre: 'Público en General',
    serie: 'G',
    folio: '0087',
    uuid: null,
    subtotalCents: 310000,
    taxCents: 49600,
    totalCents: 359600,
    stampedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    cancelStatus: null,
    xmlUrl: null,
    pdfUrl: null,
    globalPeriod: null,
  },
  {
    id: 'sample-4',
    type: 'I',
    status: 'PENDING',
    flow: 'STAFF_B',
    isGlobal: false,
    orderId: null,
    receptorRfc: 'MABO751210I27',
    receptorNombre: 'María Bonilla',
    serie: 'A',
    folio: '1040',
    uuid: null,
    subtotalCents: 86000,
    taxCents: 13760,
    totalCents: 99760,
    stampedAt: null,
    createdAt: new Date().toISOString(),
    cancelStatus: null,
    xmlUrl: null,
    pdfUrl: null,
    globalPeriod: null,
  },
]

export default function CfdiList() {
  const { t } = useTranslation('cfdi')
  const { can } = useAccess()
  const { formatDate } = useVenueDateTime()
  const { venue, venueId, fullBasePath } = useCurrentVenue()
  const { toast } = useToast()
  const tz = venue?.timezone ?? 'America/Mexico_City'

  // Format a venue-local JS Date (start/end of day from the DateRangePicker) as
  // the VENUE-timezone calendar day. Using `toISOString()` would format in UTC,
  // which for a Mexico evening rolls `to` forward to the next calendar day.
  const toIsoDay = (date: Date | undefined): string | undefined =>
    date ? (DateTime.fromJSDate(date).setZone(tz).toISODate() ?? undefined) : undefined

  // CFDI is a paid feature shown as a VISIBLE teaser. When the venue hasn't
  // subscribed we keep the page discoverable but render sample rows behind a
  // blurred upsell overlay and NEVER call the (feature-gated) backend.
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')

  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 })
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [flowFilter, setFlowFilter] = useState<string[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const debouncedBusqueda = useDebounce(busqueda, 300)
  // 🔴 Un solo estado para lo que el selector PINTA y lo que la lista FILTRA. Antes el selector mostraba
  // «hoy» por su cuenta mientras la lista arrancaba sin filtro: se leía «24 sep» y salían facturas del 21.
  // Arranca en el mes en curso, como Facturapi.
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date }>(() => mesEnCurso(tz))

  const canConfigure = can('cfdi:configure')
  // Reenviar por correo pide lo mismo que facturar (el servidor lo valida igual).
  const canIssue = can('cfdi:issue')
  // «Nueva factura» (founder, 28-oct: los mismos que facturan desde Pedidos). El buscador lee el listado de ventas, que pide
  // `orders:read`: Pedidos → ⋯ → Facturar exige lo mismo de hecho.
  const puedeVerVentas = can('orders:read')
  const canStartInvoice = hasCfdi && canIssue && puedeVerVentas
  const [pickOrderOpen, setPickOrderOpen] = useState(false)
  const faltaParaFacturar = useFaltaParaFacturar({ enabled: canStartInvoice, abierto: pickOrderOpen })
  const [orderToInvoice, setOrderToInvoice] = useState<string | null>(null)

  const [cancelTarget, setCancelTarget] = useState<Cfdi | null>(null)
  const [replaceTarget, setReplaceTarget] = useState<Cfdi | null>(null)
  const [emailTarget, setEmailTarget] = useState<Cfdi | null>(null)
  // C1-25: la complementaria se pide por el id de la principal (y su emisor: la ruta es por emisor).
  const [complementariaTarget, setComplementariaTarget] = useState<{ emisorId: string; principalId: string } | null>(null)

  const filters = useMemo(
    () => ({
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
      // Varios a la vez: el servidor los acepta todos (antes sólo se mandaba si había exactamente uno).
      ...(statusFilter.length > 0 && { status: estatusDelServidor(statusFilter) }),
      ...(flowFilter.length > 0 && { flow: flowFilter as CfdiFlow[] }),
      ...(debouncedBusqueda.trim() && { search: debouncedBusqueda.trim() }),
      ...(toIsoDay(dateRange.from) && { from: toIsoDay(dateRange.from) }),
      ...(toIsoDay(dateRange.to) && { to: toIsoDay(dateRange.to) }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pagination, statusFilter, flowFilter, debouncedBusqueda, dateRange, tz],
  )

  // Filters narrow the result set; if we're on a later page when they change, the
  // narrowed set may not have that page → reset to the first page.
  useEffect(() => {
    setPagination(p => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }))
  }, [statusFilter, flowFilter, debouncedBusqueda, dateRange])

  const listQuery = useCfdis(filters, { enabled: hasCfdi })
  const { data, isLoading } = listQuery
  // C3 (ola final, I-1): ventas sacadas de la global sin factura del cliente. Aviso accesorio: si no responde, no aparece.
  const { data: extraccionesPendientes } = useExtraccionesPendientes({ enabled: hasCfdi })
  // hz:0f68e878:D1: si al volver de Menú la consulta falla, no se queda el número viejo en pantalla (Codex r5 #3).
  const { data: productosSinClave, isError: productosSinClaveFallo } = useProductosSinClaveSat({ enabled: hasCfdi })
  const download = useDownloadCfdiFile()
  // C2 · T10 ronda 1 (I-1): «Consultar estado» manda `soloConsultar`: el servidor SÓLO consulta (nunca anota ni envía un intento nuevo).
  const { mutate: consultarCancelacion, isPending: consultando } = useConsultarCancelacion()
  // When locked, feed the table sample rows so the teaser looks real behind the blur.
  const cfdis = hasCfdi ? (data?.cfdis ?? []) : SAMPLE_CFDIS
  const total = hasCfdi ? (data?.total ?? 0) : SAMPLE_CFDIS.length

  // Con una búsqueda, «sin resultados» en un mes no quiere decir «esa venta no está facturada».
  const nadaEnEstosFiltros = hasCfdi && !!filters.search && !!data && !listQuery.isFetching && !listQuery.isError && total === 0
  const yaBuscaEnTodo =
    statusFilter.length === 0 && flowFilter.length === 0 && dateRange.from?.getTime() === todasLasFechas(tz).from.getTime()
  const buscarEnTodo = () => {
    setStatusFilter([])
    setFlowFilter([])
    setDateRange(todasLasFechas(tz))
  }

  const [exportando, setExportando] = useState(false)
  const exportar = async () => {
    setExportando(true)
    try {
      const { page: _page, pageSize: _pageSize, ...filtros } = filters
      const facturas = await cfdiService.getTodasLasCfdis(venueId!, filtros)
      const { exportToExcel, generateFilename } = await import('@/utils/export')
      await exportToExcel(renglonesDelExcel(facturas, t, tz), generateFilename(t('list.title'), venue?.name), t('list.title'))
    } catch {
      toast({ title: t('excel.error'), variant: 'destructive' })
    } finally {
      setExportando(false)
    }
  }

  const resetFilters = () => {
    setStatusFilter([])
    setFlowFilter([])
    setBusqueda('')
    setDateRange(mesEnCurso(tz))
  }

  const columns = useMemo<ColumnDef<Cfdi, any>[]>(
    () => [
      {
        id: 'folio',
        header: t('columns.folio'),
        cell: ({ row }) => {
          // 🔴 Una factura sustituida sigue STAMPED hasta que el SAT confirme su cancelación. Sin
          // decirlo aquí, la lista enseñaría dos facturas vivas por la misma venta sin explicar
          // que una corrige a la otra.
          const sustituta = row.original.replacedBy?.[0]
          const ticket = ticketDeLaVenta(row.original.orderNumber)
          return (
            <div className="flex flex-col">
              <span className="font-medium">{[row.original.serie, row.original.folio].filter(Boolean).join('-') || '—'}</span>
              {ticket &&
                (puedeVerVentas && row.original.orderId ? (
                  <Link
                    to={`${fullBasePath}/orders/${row.original.orderId}`}
                    className="w-fit whitespace-nowrap text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    {t('list.ticket', { ticket })}
                  </Link>
                ) : (
                  <span className="whitespace-nowrap text-xs text-muted-foreground">{t('list.ticket', { ticket })}</span>
                ))}
              {/* C2-pulido (G3): una nota de crédito no se confunde con una factura de venta. C3: la que sacó un ticket de la
                  factura global se nombra así. */}
              {row.original.type === 'EGRESO' && (
                <Badge variant="outline" className="w-fit whitespace-nowrap text-[10px]">
                  {t(row.original.esExtraccion ? 'list.extraccion' : 'list.creditNoteBadge')}
                </Badge>
              )}
              {/* C3 (Codex C3-10): «falta» sólo sin ninguna factura del cliente viva; viva sin timbrar = se está confirmando (no se repite). */}
              {row.original.facturaDelCliente === 'FALTA' && (
                <span className="max-w-[260px] text-xs text-amber-600 dark:text-amber-400">{t('list.facturaDelClientePendiente')}</span>
              )}
              {row.original.facturaDelCliente === 'EN_PROCESO' && (
                <span className="max-w-[260px] text-xs text-muted-foreground">{t('list.facturaDelClienteEnProceso')}</span>
              )}
              {/* F6 (R7, N10): la factura por el total con notas automáticas que faltan; desplegada, un enlace por devolución (fecha e importe). */}
              {!!row.original.notasDeDevolucionPendientes?.length && (
                <details className="max-w-[260px] text-xs text-amber-600 dark:text-amber-400">
                  <summary className="cursor-pointer">
                    {t('list.notasDeDevolucionPendientes', { count: row.original.notasDeDevolucionPendientes.length })}
                  </summary>
                  {row.original.notasDeDevolucionPendientes.map(n => (
                    <Link
                      key={n.refundPaymentId}
                      to={`${fullBasePath}/payments/${n.refundPaymentId}`}
                      className="block underline underline-offset-2"
                    >
                      {formatDate(n.fecha)} · {Currency(n.importeCents / 100)}
                    </Link>
                  ))}
                </details>
              )}
              {sustituta && (
                <span className="text-xs text-amber-600 dark:text-amber-400">
                  {t('list.replacedByBadge', {
                    folio: [sustituta.serie, sustituta.folio].filter(Boolean).join('-') || sustituta.uuid || '—',
                  })}
                </span>
              )}
            </div>
          )
        },
      },
      {
        id: 'receptor',
        header: t('columns.receptor'),
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="font-medium">{row.original.receptorNombre || '—'}</span>
            <span className="text-xs text-muted-foreground">{row.original.receptorRfc || '—'}</span>
          </div>
        ),
      },
      {
        id: 'total',
        header: t('columns.total'),
        cell: ({ row }) => <span className="tabular-nums">{Currency(row.original.totalCents, true)}</span>,
      },
      {
        id: 'flow',
        header: t('columns.flow'),
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <Badge variant="outline">{t(`flow.${row.original.flow}`, { defaultValue: row.original.flow })}</Badge>
            {/* hz:eebc2dd4:D2: varias globales del mismo periodo se distinguen por su forma de pago. */}
            {row.original.globalDeLaForma && (
              <span className="text-xs text-muted-foreground">{nombreDeLaForma(t, row.original.globalDeLaForma)}</span>
            )}
          </div>
        ),
      },
      {
        id: 'status',
        header: t('columns.status'),
        cell: ({ row }) => {
          // C2 · ronda QA (D4): si esta pestaña ya recibió «en duda» de esta factura, no dice «enviando» mientras corre el reloj del servidor.
          const fila = conDudaConocida(row.original)
          const { clave, variante } = insigniaDeEstatus(fila)
          // C2 · T10 (C2-31, M9): en qué va la cancelación, derivado por el servidor en cada consulta (nunca se adivina aquí).
          const nota = textoDeLaCancelacion(fila)
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge variant={variante}>{t(`statusLabel.${clave}`, { defaultValue: clave })}</Badge>
              {nota && <span className="max-w-[260px] text-xs text-muted-foreground">{nota.literal ?? t(nota.clave)}</span>}
            </div>
          )
        },
      },
      {
        id: 'date',
        header: t('columns.date'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatDate(row.original.stampedAt ?? row.original.updatedAt ?? row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const cfdi = row.original
          // C2 · T10 (I3 de la T2): tras un RECHAZO (o una solicitud caducada) la factura sigue vigente y un intento nuevo lo pide una
          // persona: «Cancelar» y «Sustituir» vuelven. Con la cancelación pedida, la salida es «Consultar estado» (sólo consulta).
          const sinCancelacionViva = !cfdi.cancelStatus || cfdi.cancelStatus === 'REJECTED'
          const canCancel = canConfigure && cfdi.status === 'STAMPED' && sinCancelacionViva
          const canCheck = canConfigure && sePuedeConsultarLaCancelacion(cfdi)
          // C2 · T10 ronda 1 (I-2): la sustituta ya está timbrada y la cancelación de ESTA (la original) no salió o no se pudo pedir. Abre el
          // mismo diálogo de sustitución: el servidor sólo reanuda la cancelación (no timbra otra factura).
          // C2-pulido (G3): una nota de crédito (EGRESO) también tiene `orderId` y queda STAMPED, pero no se sustituye (el servidor la
          // rechaza): sí se descarga, se reenvía y se cancela.
          const esNotaDeCredito = cfdi.type === 'EGRESO'
          const canFinishReplace = canConfigure && !esNotaDeCredito && sePuedeTerminarLaSustitucion(cfdi)
          // Sustituir sólo tiene sentido en una factura de VENTA vigente, ligada a una cuenta y que
          // no se haya corregido ya: el servidor reconstruye el documento desde esa cuenta.
          const canReplace =
            canConfigure &&
            !esNotaDeCredito &&
            cfdi.status === 'STAMPED' &&
            sinCancelacionViva &&
            !cfdi.isGlobal &&
            !!cfdi.orderId &&
            !(cfdi.replacedBy && cfdi.replacedBy.length > 0)
          // C1-25: una global PRINCIPAL timbrada o cancelada —de cualquier periodicidad, también de antes de cambiarla— puede tener
          // complementaria. Sólo si el servidor dice explícitamente que NO es complementaria (`complementariaDe: null`) y de qué
          // emisor es; un servidor que todavía no lo dice no ofrece la acción.
          const emisorDeLaGlobal = cfdi.fiscalEmisorId
          const canComplement =
            canConfigure &&
            cfdi.isGlobal &&
            (cfdi.status === 'STAMPED' || cfdi.status === 'CANCELLED') &&
            cfdi.complementariaDe === null &&
            !!emisorDeLaGlobal
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 cursor-pointer">
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">{t('columns.actions')}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={!cfdi.xmlUrl}
                    onClick={() => cfdi.xmlUrl && download.mutate({ cfdiId: cfdi.id, type: 'xml' })}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    {t('actions.downloadXml')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!cfdi.pdfUrl}
                    onClick={() => cfdi.pdfUrl && download.mutate({ cfdiId: cfdi.id, type: 'pdf' })}
                  >
                    <FileText className="mr-2 h-4 w-4" />
                    {t('actions.downloadPdf')}
                  </DropdownMenuItem>
                  {canIssue && sePuedeReenviar(cfdi) && (
                    <DropdownMenuItem onClick={() => setEmailTarget(cfdi)} data-tour="cfdi-send-email">
                      <Mail className="mr-2 h-4 w-4" />
                      {t('actions.sendEmail')}
                    </DropdownMenuItem>
                  )}
                  {canComplement && emisorDeLaGlobal && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setComplementariaTarget({ emisorId: emisorDeLaGlobal, principalId: cfdi.id })}>
                        <FilePlus2 className="mr-2 h-4 w-4" />
                        {t('globalInvoice.periods.complementary')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {canReplace && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setReplaceTarget(cfdi)}>
                        <RefreshCw className="mr-2 h-4 w-4" />
                        {t('actions.replace')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {canFinishReplace && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setReplaceTarget(cfdi)} data-tour="cfdi-finish-replace">
                        <RefreshCw className="mr-2 h-4 w-4" />
                        {t('actions.finishReplace')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {canCheck && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={consultando}
                        onClick={() => consultarCancelacion({ cfdiId: cfdi.id })}
                        data-tour="cfdi-check-cancel-status"
                      >
                        <Clock className="mr-2 h-4 w-4" />
                        {t('actions.checkStatus')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {canCancel && (
                    <>
                      {!canReplace && !canFinishReplace && <DropdownMenuSeparator />}
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setCancelTarget(cfdi)}>
                        <XCircle className="mr-2 h-4 w-4" />
                        {t('actions.cancel')}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
      },
    ],
    [t, formatDate, canConfigure, canIssue, download, consultarCancelacion, consultando, fullBasePath, puedeVerVentas],
  )

  return (
    <FeatureGate feature="CFDI">
      <div className="p-4 bg-background text-foreground">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t('list.title')}</h1>
            <p className="text-muted-foreground mt-1">{t('list.description')}</p>
          </div>
          {canStartInvoice && (
            <Button size="sm" className="h-9" onClick={() => setPickOrderOpen(true)} data-tour="cfdi-new-invoice-btn">
              <FilePlus2 className="mr-2 h-4 w-4" />
              {t('list.newInvoice')}
            </Button>
          )}
        </div>

        {hasCfdi && extraccionesPendientes && (
          <ExtraccionesPendientesAviso total={extraccionesPendientes.total} enProceso={extraccionesPendientes.enProceso} />
        )}
        {hasCfdi && !productosSinClaveFallo && productosSinClave && productosSinClave.total > 0 && (
          <ProductosSinClaveAviso
            datos={productosSinClave}
            puedeEditarMenu={can('menu:read') && can('menu:update')}
            basePath={fullBasePath}
          />
        )}

        <DataTable
          query={listQuery}
          data={cfdis}
          rowCount={total}
          columns={columns}
          isLoading={hasCfdi && isLoading}
          tableId="cfdi:main"
          pagination={pagination}
          setPagination={setPagination}
          toolbarRight={
            hasCfdi && (
              <Button
                variant="outline"
                onClick={exportar}
                disabled={total === 0 || listQuery.isFetching || busqueda !== debouncedBusqueda || exportando}
                data-tour="cfdi-export"
              >
                {exportando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {t('excel.boton')}
              </Button>
            )
          }
          toolbarLeft={
            <div className="flex flex-wrap items-center gap-2">
              {/* Expandable search (lupa) — mirrors Payments/Orders (ui-patterns.md) */}
              <div className="relative flex items-center">
                {isSearchOpen ? (
                  <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={busqueda}
                        onChange={e => setBusqueda(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Escape' && !busqueda) setIsSearchOpen(false)
                        }}
                        maxLength={100}
                        placeholder={t('filters.searchPlaceholder')}
                        aria-label={t('filters.search')}
                        className="h-7 w-[240px] rounded-full pl-8 pr-7 text-xs"
                        autoFocus
                      />
                      {busqueda && (
                        <button
                          type="button"
                          onClick={() => setBusqueda('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-full"
                      onClick={() => {
                        setBusqueda('')
                        setIsSearchOpen(false)
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant={busqueda ? 'secondary' : 'ghost'}
                    size="icon"
                    className="h-7 w-7 rounded-full"
                    onClick={() => setIsSearchOpen(true)}
                    aria-label={t('filters.search')}
                  >
                    <Search className="h-3.5 w-3.5" />
                  </Button>
                )}
                {busqueda && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
              </div>

              <DateRangePicker
                showCompare={false}
                align="start"
                initialDateFrom={dateRange.from}
                initialDateTo={dateRange.to}
                onUpdate={({ range }) => setDateRange({ from: range.from, to: range.to ?? range.from })}
              />

              <FilterPillBar onReset={resetFilters} resetLabel={t('filters.reset')}>
                <FilterPill
                  label={t('filters.status')}
                  activeCount={statusFilter.length}
                  isActive={statusFilter.length > 0}
                  onClear={() => setStatusFilter([])}
                >
                  <CheckboxFilterContent
                    title={t('filters.filterBy', { field: t('filters.status') })}
                    options={STATUS_GROUPS.map(g => ({ value: g, label: t(`statusGroup.${g}`, { defaultValue: g }) }))}
                    selectedValues={statusFilter}
                    onApply={vals => setStatusFilter(vals)}
                  />
                </FilterPill>

                <FilterPill
                  label={t('filters.flow')}
                  activeCount={flowFilter.length}
                  isActive={flowFilter.length > 0}
                  onClear={() => setFlowFilter([])}
                >
                  <CheckboxFilterContent
                    title={t('filters.filterBy', { field: t('filters.flow') })}
                    options={FLOW_OPTIONS.map(f => ({ value: f, label: t(`flow.${f}`, { defaultValue: f }) }))}
                    selectedValues={flowFilter}
                    onApply={vals => setFlowFilter(vals)}
                  />
                </FilterPill>
              </FilterPillBar>
              <p className="basis-full text-xs text-muted-foreground">{t('list.fechasDeLaFactura')}</p>
              {nadaEnEstosFiltros && (
                <div role="status" className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span>{t(yaBuscaEnTodo ? 'list.nadaEnTodo' : 'list.nadaEnEstosFiltros', { busqueda: filters.search })}</span>
                  {!yaBuscaEnTodo && (
                    <Button variant="link" size="sm" className="h-auto p-0 underline" onClick={buscarEnTodo}>
                      {t('list.buscarEnTodo')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          }
        />

        {hasCfdi && <CancelCfdiDialog cfdi={cancelTarget} onOpenChange={open => !open && setCancelTarget(null)} />}
        {hasCfdi && <ReplaceCfdiDialog cfdi={replaceTarget} onOpenChange={open => !open && setReplaceTarget(null)} />}
        {canStartInvoice && (
          <PickOrderToInvoiceDialog
            open={pickOrderOpen && !faltaParaFacturar}
            onOpenChange={setPickOrderOpen}
            onSelect={orderId => {
              setPickOrderOpen(false)
              setOrderToInvoice(orderId)
            }}
          />
        )}
        {canStartInvoice && <FaltaParaFacturarDialog falta={faltaParaFacturar} open={pickOrderOpen} onOpenChange={setPickOrderOpen} />}
        {canStartInvoice && orderToInvoice && (
          <IssueCfdiDialog
            open
            onOpenChange={open => !open && setOrderToInvoice(null)}
            orderId={orderToInvoice}
            // Codex plan r1 #4 y código r1/r2 #1: con un filtro puesto (otro estado, otro RFC, otro mes, una página posterior) la factura
            // nueva quedaría fuera; y sin filtros tampoco basta, porque el servidor pone primero las NO timbradas (aun del mismo RFC). Se
            // dejan sólo las timbradas del mes, de la más reciente a la más vieja, y del RFC de la factura nueva: sale la primera.
            onIssued={({ receptorRfc: rfc, stampedAt }) => {
              resetFilters()
              setStatusFilter(['STAMPED'])
              setBusqueda(rfc)
              setIsSearchOpen(true)
              // Codex código r4: una factura RECUPERADA (el PAC ya la había timbrado) puede ser de un mes anterior; el rango arranca
              // en el día en que se timbró, en el huso del negocio, para que también se vea.
              const mes = mesEnCurso(tz)
              const dia = stampedAt ? DateTime.fromISO(stampedAt).setZone(tz).startOf('day') : null
              if (dia?.isValid && dia.toJSDate() < mes.from) setDateRange({ from: dia.toJSDate(), to: mes.to })
            }}
          />
        )}
        {hasCfdi && <SendCfdiEmailDialog cfdi={emailTarget} onOpenChange={open => !open && setEmailTarget(null)} />}
        {hasCfdi && (
          <GlobalComplementariaDialog
            emisorId={complementariaTarget?.emisorId ?? null}
            principalId={complementariaTarget?.principalId ?? null}
            onOpenChange={open => !open && setComplementariaTarget(null)}
          />
        )}
      </div>
    </FeatureGate>
  )
}
