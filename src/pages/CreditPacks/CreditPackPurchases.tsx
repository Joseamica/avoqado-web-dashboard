import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { CalendarClock, ChevronDown, ChevronRight, MoreHorizontal, RefreshCcw, Search, Undo2, X } from 'lucide-react'
import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import DataTable from '@/components/data-table'
import { FilterPill, CheckboxFilterContent } from '@/components/filters'
import { PermissionGate } from '@/components/PermissionGate'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Link } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import creditPackService from '@/services/creditPack.service'
import type { CreditPackPurchase, CreditItemBalance, CreditPurchaseStatus } from '@/types/creditPack'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useVenueDateTime } from '@/utils/datetime'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'

import { CambiarVencimiento } from './CambiarVencimiento'
import { describeBalance, diasSinEstrenar, faltasText } from './creditBalanceDisplay'
import { palabrasDelPaquete, tiposDe } from './palabrasDelPaquete'
import { PurchaseOrigin } from './PurchaseOrigin'

/**
 * Lo que ya se le movió a esa clienta y esta ventana no había enseñado (409 `CREDIT_LOOKS_REPEATED`). `remaining` es `null` en un Ilimitado y
 * cuando fue en otro de sus paquetes (`otherPack`): los que quedan en éste no explican nada.
 */
type Repetido = {
  /** Lo que enseña esta pregunta. No se interpreta: se regresa igual con el «Sí». */
  lastTransactionId: string
  quantity: number
  createdAt: string
  createdByName: string | null
  /** De qué fue, si no es de este paquete: otro de los suyos también paga esa clase (hz:cf6cbc51:D5). En las reservas, igual. */
  productName?: string
  remaining: number | null
  otherPack: boolean
  /** Hecho a mano antes de lo de arriba. */
  earlierQuantity?: number
  /** Sus reservas de hoy que ya descontaron. Con `only` no hay nada hecho a mano: lo de arriba es de ellas. */
  reservations?: { count: number; quantity: number; startsAt: string; only: boolean; productName?: string }
}

const SIN_COMPRAS: CreditPackPurchase[] = []

export default function CreditPackPurchasesTab() {
  const { venueId, fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { t, i18n } = useTranslation('creditPacks')
  const { t: tCommon } = useTranslation()

  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 20 })
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearch = useDebounce(searchTerm, 300)
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  // Dialog state
  const [refundingPurchase, setRefundingPurchase] = useState<CreditPackPurchase | null>(null)
  const [refundReason, setRefundReason] = useState('')
  const [cambiandoVencimiento, setCambiandoVencimiento] = useState<CreditPackPurchase | null>(null)
  const [redeemingBalance, setRedeemingBalance] = useState<CreditItemBalance | null>(null)
  // Vencimiento de la compra del saldo que se canjea: un Ilimitado lo enseña en lugar del restante (D679).
  const [redeemingPurchase, setRedeemingPurchase] = useState<CreditPackPurchase | null>(null)
  const [redeemQuantity, setRedeemQuantity] = useState(1)
  const [adjustingBalance, setAdjustingBalance] = useState<CreditItemBalance | null>(null)
  const [adjustQuantity, setAdjustQuantity] = useState<number | undefined>(undefined)
  const [adjustReason, setAdjustReason] = useState('')

  const busqueda = debouncedSearch.trim()
  const listQuery = useQuery({
    queryKey: ['credit-pack-purchases', venueId, pagination.pageIndex, pagination.pageSize, statusFilter, busqueda],
    queryFn: () =>
      creditPackService.getPurchases(venueId, {
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        ...(statusFilter.length > 0 && { status: statusFilter as CreditPurchaseStatus[] }),
        ...(busqueda && { search: busqueda }),
      }),
  })
  const { data: purchasesData, isLoading, isFetching } = listQuery

  // hz:c222f6db:D4: si lo filtrado cabe en menos páginas (o cambiar un vencimiento sacó la última de la lista), se regresa a la que sí hay.
  const ultimaPagina = Math.max((purchasesData?.meta?.totalPages ?? 0) - 1, 0)
  useEffect(() => {
    if (purchasesData && !isFetching && pagination.pageIndex > ultimaPagina) setPagination(p => ({ ...p, pageIndex: ultimaPagina }))
  }, [purchasesData, isFetching, pagination.pageIndex, ultimaPagina])
  const filtrar = (estados: string[]) => {
    setStatusFilter(estados)
    setPagination(p => ({ ...p, pageIndex: 0 }))
  }
  // hz:c417f868:D1: busca el SERVIDOR, en todas las compras; antes sólo se miraban las de la página abierta.
  const buscar = (texto: string) => {
    setSearchTerm(texto)
    setPagination(p => ({ ...p, pageIndex: 0 }))
  }

  // Mutations
  // Dos toques en el mismo instante llegan antes de que `isPending` apague el botón.
  const reembolsando = useRef(false)
  const cerrarReembolso = () => {
    setRefundingPurchase(null)
    setRefundReason('') // el motivo es de esa compra: no pasa a la siguiente
  }
  const refundMutation = useMutation({
    mutationFn: () => creditPackService.refundPurchase(venueId, refundingPurchase!.id, { reason: refundReason }),
    onSuccess: () => {
      toast({ title: t('toasts.refundSuccess') })
      queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
      cerrarReembolso()
    },
    onError: (error: any) => {
      toast({ title: tCommon('common.error'), description: error.response?.data?.message || t('toasts.error'), variant: 'destructive' })
    },
    onSettled: () => void (reembolsando.current = false),
  })

  // hz:16b4e757:D3: cada ventana es UN movimiento, con su llave: tocar otra vez en ella lo repite, nunca hace otro. Al cerrarla no se recuerda
  // nada: lo que ya se movió (desde otra pestaña, otro aparato u otra persona) lo sabe el SERVIDOR, y pregunta «¿Es otro?».
  const { llave } = useLlaveDeLaVentana(!!(redeemingBalance || adjustingBalance))
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const [enDuda, setEnDuda] = useState(false)
  /** Un envío que no quedó o no se sabe: lo que la ventana enseñaba al abrirse (cuántos quedan, si ya empezó) pudo cambiar. */
  const [saldoViejo, setSaldoViejo] = useState(false)
  const [repetido, setRepetido] = useState<Repetido | null>(null)
  /**
   * La pregunta que ya lleva medio segundo EN PANTALLA: sale donde estaba el botón, y el segundo clic de un doble clic no la contesta. No cuenta
   * desde que llegó la respuesta: una computadora lenta tarda más que eso en pintarla.
   */
  const contestable = useRef<Repetido | null>(null)
  useEffect(() => {
    const rato = setTimeout(() => (contestable.current = repetido), RATO_DEL_DOBLE_CLIC_MS)
    return () => clearTimeout(rato)
  }, [repetido])
  /** El último movimiento que esta ventana ya enseñó: «Sí, es otro» vale para ése. */
  const [visto, setVisto] = useState<string | null>(null)
  const cerrarMovimiento = () => {
    setRedeemingBalance(null)
    setAdjustingBalance(null)
    setRedeemQuantity(1)
    setAdjustQuantity(undefined)
    setAdjustReason('')
    setEnDuda(false)
    setSaldoViejo(false)
    setRepetido(null)
    setVisto(null)
  }
  const unSoloMovimiento = (listo: string) => ({
    // Sin internet contesta al momento: con el modo de fábrica se quedaba «Guardando…» y salía solo al volver la red.
    networkMode: 'always' as const,
    onSuccess: () => {
      toast({ title: listo })
      cerrarMovimiento()
    },
    onError: (error: any) => {
      const { code, details, message } = error.response?.data ?? {}
      const sinSaber = sinRespuestaClara(error)
      setEnDuda(sinSaber)
      setSaldoViejo(true)
      if (code === 'CREDIT_LOOKS_REPEATED') setRepetido(details)
      else if (!sinSaber) toast({ title: tCommon('common.error'), description: message || t('toasts.error'), variant: 'destructive' })
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
    },
  })

  const redeemMutation = useMutation({
    mutationFn: (lastSeenTransactionId: string | null) =>
      creditPackService.redeemItem(venueId, redeemingBalance!.id, { quantity: redeemQuantity, lastSeenTransactionId }, llave),
    ...unSoloMovimiento(t('toasts.redeemSuccess')),
  })

  const adjustMutation = useMutation({
    mutationFn: (lastSeenTransactionId: string | null) =>
      creditPackService.adjustBalance(venueId, adjustingBalance!.id, { quantity: adjustQuantity ?? 0, reason: adjustReason, lastSeenTransactionId }, llave),
    ...unSoloMovimiento(t('toasts.adjustSuccess')),
  })

  const enviando = redeemMutation.isPending || adjustMutation.isPending
  const enviar = (ultimoVisto: string | null) =>
    conCandado(() => (redeemingBalance ? redeemMutation : adjustMutation).mutateAsync(ultimoVisto)).catch(() => undefined) // lo dice `onError`
  const siEsOtro = ({ lastTransactionId }: Repetido) => {
    setRepetido(null)
    setVisto(lastTransactionId)
    void enviar(lastTransactionId)
  }

  const toggleRow = useCallback((id: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const getStatusBadgeVariant = useCallback((status: CreditPurchaseStatus) => {
    switch (status) {
      case 'ACTIVE': return 'default' as const
      case 'EXHAUSTED': return 'secondary' as const
      case 'EXPIRED': return 'destructive' as const
      case 'REFUNDED': return 'outline' as const
      default: return 'secondary' as const
    }
  }, [])

  // Fechas en la zona del negocio, no la del navegador.
  const { formatDate, formatTime } = useVenueDateTime()

  const formatPrice = useCallback(
    (amount: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(amount),
    [i18n.language],
  )

  const statusOptions = useMemo(
    () => [
      { value: 'ACTIVE', label: t('status.ACTIVE') },
      { value: 'EXHAUSTED', label: t('status.EXHAUSTED') },
      { value: 'EXPIRED', label: t('status.EXPIRED') },
      { value: 'REFUNDED', label: t('status.REFUNDED') },
    ],
    [t],
  )

  const statusLabels = useMemo(
    () => ({
      ACTIVE: t('status.ACTIVE'),
      EXHAUSTED: t('status.EXHAUSTED'),
      EXPIRED: t('status.EXPIRED'),
      REFUNDED: t('status.REFUNDED'),
    }),
    [t],
  )

  const getFilterDisplayLabel = useCallback(
    (values: string[], label: string, labels: Record<string, string>): string => {
      if (values.length === 0) return label
      if (values.length === 1) return `${label}: ${labels[values[0]] || values[0]}`
      return `${label}: ${values.length}`
    },
    [],
  )

  const renderSubComponent = useCallback(
    (purchase: CreditPackPurchase): ReactNode | null => {
      if (!expandedRows.has(purchase.id)) return null
      // hz:b32ef103:D3: un saldo en 0 también se ajusta: así se regresa el último crédito canjeado por error. Ya vencida la compra, no
      // serviría (la vencida suele seguir ACTIVE: nada la pasa a EXPIRED).
      const ajustableEnCero =
        (purchase.status === 'ACTIVE' || purchase.status === 'EXHAUSTED') &&
        (!purchase.expiresAt || new Date(purchase.expiresAt) > new Date())
      return (
        <div className="px-12 py-4">
          <h4 className="font-medium mb-3 text-sm">{t('purchases.balances')}</h4>
          <div className="space-y-2">
            {purchase.itemBalances.map((balance: CreditItemBalance) => {
              // Un Ilimitado es 99,999 por dentro: se enseña «Ilimitado · vence el … · usó N», nunca el número (D679).
              const saldo = describeBalance(balance, purchase.status)
              const sinEstrenar = diasSinEstrenar(purchase)
              const canjeable = purchase.status === 'ACTIVE' && balance.remainingQuantity > 0
              return (
                <div key={balance.id} className="flex items-center justify-between p-3 rounded-xl border border-border/50 bg-muted/30">
                  <div>
                    <span className="font-medium">{balance.product.name}</span>
                    <span className="text-sm text-muted-foreground ml-2">
                      {saldo.kind === 'unlimited'
                        ? saldo.used === null
                          ? t('unlimited.refunded')
                          : sinEstrenar !== null
                            ? t('unlimited.notStarted', { count: sinEstrenar, ...palabrasDelPaquete(tiposDe(purchase.itemBalances)).reserva })
                            : t('unlimited.active', { date: formatDate(purchase.expiresAt), used: saldo.used })
                        : t('purchases.remaining', { remaining: saldo.remaining, original: saldo.total })}
                    </span>
                  </div>
                  {(canjeable || ajustableEnCero) && (
                    <div className="flex gap-2">
                      {/* Canjear y ajustar dejaron de compartir permiso (founder, 2026-08-16):
                          canjear es OPERAR (`creditPacks:redeem`, que el mostrador ya trae) y
                          ajustar un saldo a mano sigue siendo ADMINISTRAR (`creditPacks:update`).
                          Con un solo gate el boton se le escondia a quien el server SI autoriza. */}
                      {canjeable && (
                        <PermissionGate permission="creditPacks:redeem">
                          <Button size="sm" variant="outline" className="cursor-pointer" onClick={() => { setRedeemingBalance(balance); setRedeemingPurchase(purchase); setRedeemQuantity(1) }}>
                            <RefreshCcw className="h-3 w-3 mr-1" />
                            {t('actions.redeem')}
                          </Button>
                        </PermissionGate>
                      )}
                      {/* Un Ilimitado no tiene saldo que ajustar (el SERVIDOR lo rechaza con CREDIT_UNLIMITED_NO_ADJUST). */}
                      {saldo.kind === 'count' && (
                        <PermissionGate permission="creditPacks:update">
                          <Button size="sm" variant="outline" className="cursor-pointer" onClick={() => { setAdjustingBalance(balance); setAdjustQuantity(undefined); setAdjustReason('') }}>
                            {t('actions.adjust')}
                          </Button>
                        </PermissionGate>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {purchase.faltas && (
            <p className="text-sm text-muted-foreground mt-3">
              {faltasText(t, purchase.faltas)}
            </p>
          )}
        </div>
      )
    },
    [expandedRows, t, formatDate],
  )

  const columns: ColumnDef<CreditPackPurchase>[] = useMemo(
    () => [
      {
        id: 'expand',
        header: '',
        cell: ({ row }) => (
          <button type="button" onClick={() => toggleRow(row.original.id)} className="bg-transparent cursor-pointer p-1">
            {expandedRows.has(row.original.id) ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ),
        size: 32,
      },
      {
        accessorKey: 'customer',
        header: t('purchases.columns.customer'),
        cell: ({ row }) => {
          const c = row.original.customer
          return (
            <div>
              <div className="font-medium">{[c.firstName, c.lastName].filter(Boolean).join(' ') || '—'}</div>
              <div className="text-sm text-muted-foreground">{c.email || c.phone || ''}</div>
            </div>
          )
        },
      },
      {
        accessorKey: 'creditPack',
        header: t('purchases.columns.pack'),
        cell: ({ row }) => (
          <div>
            <span className="font-medium">{row.original.creditPack.name}</span>
            <PurchaseOrigin purchase={row.original} />
          </div>
        ),
      },
      {
        accessorKey: 'amountPaid',
        header: t('purchases.columns.amountPaid'),
        cell: ({ row }) => <span>{row.original.importada ? '—' : formatPrice(row.original.amountPaid)}</span>,
      },
      {
        accessorKey: 'status',
        header: t('purchases.columns.status'),
        cell: ({ row }) => {
          const estado = row.original.displayStatus ?? row.original.status
          return <Badge variant={getStatusBadgeVariant(estado)}>{t(`status.${estado}`)}</Badge>
        },
      },
      {
        accessorKey: 'expiresAt',
        header: t('purchases.columns.expiresAt'),
        cell: ({ row }) => {
          const sinEstrenar = diasSinEstrenar(row.original)
          return (
            <span className="text-sm text-muted-foreground">
              {row.original.expiresAt
                ? formatDate(row.original.expiresAt)
                : sinEstrenar !== null
                  ? t('validity.notStarted', { count: sinEstrenar, ...palabrasDelPaquete(tiposDe(row.original.itemBalances)).reserva })
                  : t('validity.noExpiry')}
            </span>
          )
        },
      },
      {
        id: 'actions',
        header: tCommon('actions'),
        cell: ({ row }) => {
          const puedeCambiarVencimiento = row.original.status !== 'REFUNDED' && can('creditPacks:update')
          const puedeReembolsar = row.original.status === 'ACTIVE' && can('creditPacks:delete')
          if (!puedeCambiarVencimiento && !puedeReembolsar) return null
          return (
            <div onClick={e => e.stopPropagation()}>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="h-8 w-8 p-0 cursor-pointer">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={5} className="w-52">
                  {puedeCambiarVencimiento && (
                    <DropdownMenuItem onClick={() => setCambiandoVencimiento(row.original)} className="cursor-pointer">
                      <CalendarClock className="h-4 w-4 mr-2" />
                      {t('actions.changeExpiration')}
                    </DropdownMenuItem>
                  )}
                  {!puedeReembolsar ? null : row.original.origen && !can('orders:read') ? (
                    // Sin permiso de ver ventas no hay liga a su venta: el texto va sin enlace.
                    <DropdownMenuItem disabled>
                      <Undo2 className="h-4 w-4 mr-2" />
                      {t('actions.refundFromOrder')}
                    </DropdownMenuItem>
                  ) : row.original.origen ? (
                    // Una compra que viene de un folio se devuelve en su venta («Devolver paquete»): aquí no hay «Reembolsar».
                    <DropdownMenuItem asChild className="cursor-pointer">
                      <Link to={`${fullBasePath}/orders/${row.original.origen.orderId}`}>
                        <Undo2 className="h-4 w-4 mr-2" />
                        {t('actions.refundFromOrder')}
                      </Link>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setRefundingPurchase(row.original)} className="text-red-600 cursor-pointer">
                      <Undo2 className="h-4 w-4 mr-2" />
                      {t('actions.refund')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        },
      },
    ],
    [t, tCommon, formatDate, formatPrice, getStatusBadgeVariant, expandedRows, toggleRow, fullBasePath, can],
  )

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Expandable search */}
        <div className="relative">
          {isSearchOpen ? (
            <div className="flex items-center animate-in fade-in slide-in-from-left-2 duration-200">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                placeholder={tCommon('search')}
                value={searchTerm}
                onChange={e => buscar(e.target.value)}
                className="pl-9 pr-8 h-9 w-64 rounded-full"
                autoFocus
              />
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-0 h-9 w-9 p-0 cursor-pointer"
                onClick={() => { buscar(''); setIsSearchOpen(false) }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <Button variant="outline" size="sm" className="h-9 px-3 rounded-full cursor-pointer" onClick={() => setIsSearchOpen(true)}>
              <Search className="h-4 w-4 mr-2" />
              {tCommon('search')}
              {debouncedSearch && <span className="ml-1 w-1.5 h-1.5 rounded-full bg-primary" />}
            </Button>
          )}
        </div>

        <FilterPill
          label={getFilterDisplayLabel(statusFilter, t('purchases.columns.status'), statusLabels)}
          isActive={statusFilter.length > 0}
          onClear={() => filtrar([])}
        >
          <CheckboxFilterContent
            title={t('purchases.columns.status')}
            options={statusOptions}
            selectedValues={statusFilter}
            onApply={filtrar}
          />
        </FilterPill>

        {(statusFilter.length > 0 || debouncedSearch) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => { filtrar([]); buscar(''); setIsSearchOpen(false) }}
          >
            <X className="h-4 w-4 mr-1" />
            {t('filters.clearAll')}
          </Button>
        )}
      </div>

      {purchasesData?.meta.searchCapped && <p className="text-sm text-muted-foreground">{t('purchases.searchCapped')}</p>}

      <DataTable
        query={listQuery}
        data={purchasesData?.data ?? SIN_COMPRAS}
        columns={columns}
        isLoading={isLoading}
        pagination={pagination}
        setPagination={setPagination}
        tableId="credit-pack-purchases:list"
        rowCount={purchasesData?.meta?.total || 0}
        maxPageSize={100}
        showColumnCustomizer={false}
        renderSubComponent={renderSubComponent}
      />

      {cambiandoVencimiento && (
        <CambiarVencimiento venueId={venueId} purchase={cambiandoVencimiento} onClose={() => setCambiandoVencimiento(null)} />
      )}

      {/* Refund Dialog */}
      {refundingPurchase && (
        <AlertDialog open={!!refundingPurchase} onOpenChange={cerrarReembolso}>
          <AlertDialogContent>
            <NoCerrarMientras guarda={refundMutation.isPending} />
            <AlertDialogHeader>
              <AlertDialogTitle>{t('refund.title')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('refund.description', {
                  pack: refundingPurchase.creditPack.name,
                  customer:
                    [refundingPurchase.customer.firstName, refundingPurchase.customer.lastName].filter(Boolean).join(' ') ||
                    refundingPurchase.customer.email ||
                    refundingPurchase.customer.phone ||
                    '—',
                  amount: formatPrice(refundingPurchase.amountPaid),
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="py-2">
              <Label>{t('refund.reasonLabel')}</Label>
              <Textarea
                value={refundReason}
                onChange={e => setRefundReason(e.target.value)}
                disabled={refundMutation.isPending}
                placeholder={t('refund.reasonPlaceholder')}
                className="mt-1"
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('refund.cancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={e => {
                  e.preventDefault() // se cierra al contestar
                  if (reembolsando.current) return
                  reembolsando.current = true
                  refundMutation.mutate()
                }}
                disabled={refundMutation.isPending || !refundReason}
                className="bg-red-600 hover:bg-red-700"
              >
                {t('refund.confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* Redeem Dialog */}
      {redeemingBalance && (
        <Dialog open={!!redeemingBalance} onOpenChange={() => !enviando && cerrarMovimiento()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('redeem.title')}</DialogTitle>
              <DialogDescription>{redeemingBalance.product.name}</DialogDescription>
            </DialogHeader>
            <div className="py-2">
              {redeemingBalance.unlimited ? (
                // Ilimitado: se registra 1 uso, sin máximo ni restante (D679).
                !saldoViejo && (
                  <p className="text-sm text-muted-foreground">
                    {redeemingPurchase && diasSinEstrenar(redeemingPurchase) !== null
                      ? t('unlimited.notStarted', {
                          count: diasSinEstrenar(redeemingPurchase),
                          ...palabrasDelPaquete(tiposDe(redeemingPurchase.itemBalances)).reserva,
                        })
                      : t('unlimited.expiresOn', { date: formatDate(redeemingPurchase?.expiresAt) })}
                  </p>
                )
              ) : (
                <>
                  <Label>{t('redeem.quantityLabel')}</Label>
                  <Input type="number" min={1} max={redeemingBalance.remainingQuantity} value={redeemQuantity} onChange={e => setRedeemQuantity(parseInt(e.target.value) || 1)} disabled={enviando || enDuda} className="mt-1" />
                  {!saldoViejo && (
                    <p className="text-sm text-muted-foreground mt-1">
                      {t('purchases.remaining', { remaining: redeemingBalance.remainingQuantity, original: redeemingBalance.originalQuantity })}
                    </p>
                  )}
                </>
              )}
              {enDuda && <p role="status" className="text-sm font-medium mt-3">{t('redeem.enDuda')}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={cerrarMovimiento} disabled={enviando}>{t('redeem.cancel')}</Button>
              <Button onClick={() => enviar(visto)} disabled={enviando}>{enviando ? tCommon('common.saving') : t('redeem.confirm')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Adjust Dialog */}
      {adjustingBalance && (
        <Dialog open={!!adjustingBalance} onOpenChange={() => !enviando && cerrarMovimiento()}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('adjust.title')}</DialogTitle>
              <DialogDescription>{adjustingBalance.product.name}</DialogDescription>
            </DialogHeader>
            <div className="py-2 space-y-3">
              <div>
                <Label>{t('adjust.quantityLabel')}</Label>
                {/* Vacío y no 0: con el «-» solo el campo vale '', y regresarlo a 0 borraba el signo («-3» acababa sumando 3). */}
                <Input type="number" value={adjustQuantity ?? ''} onChange={e => setAdjustQuantity(e.target.value === '' ? undefined : parseInt(e.target.value))} disabled={enviando || enDuda} className="mt-1" />
              </div>
              <div>
                <Label>{t('adjust.reasonLabel')}</Label>
                <Textarea value={adjustReason} onChange={e => setAdjustReason(e.target.value)} placeholder={t('adjust.reasonPlaceholder')} disabled={enviando || enDuda} className="mt-1" />
              </div>
              {enDuda && <p role="status" className="text-sm font-medium">{t('adjust.enDuda')}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={cerrarMovimiento} disabled={enviando}>{t('adjust.cancel')}</Button>
              <Button onClick={() => enviar(visto)} disabled={enviando || !adjustReason || !adjustQuantity}>{enviando ? tCommon('common.saving') : t('adjust.confirm')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* «¿Es otro?»: el SERVIDOR no movió nada, porque a esa clienta ya se le movió ese servicio hace poco o ya lo descontó su reserva de hoy. */}
      {repetido && (
        <AlertDialog open onOpenChange={() => contestable.current === repetido && cerrarMovimiento()}>
          {/* El foco va a la ventana, no a un botón: un Enter sostenido sobre «Redimir» no contesta la pregunta (como en compras). */}
          <AlertDialogContent
            onOpenAutoFocus={e => {
              e.preventDefault()
              ;(e.currentTarget as HTMLElement | null)?.focus()
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>{t('repetido.title')}</AlertDialogTitle>
              <AlertDialogDescription>
                {[
                  !repetido.reservations?.only &&
                    t(repetido.quantity < 0 ? 'repetido.descontado' : 'repetido.agregado', {
                      quien: repetido.createdByName ?? t('repetido.alguien'),
                      cantidad: Math.abs(repetido.quantity),
                      producto: repetido.productName ?? (redeemingBalance ?? adjustingBalance)?.product.name,
                      hora: formatTime(repetido.createdAt),
                    }),
                  !!repetido.earlierQuantity &&
                    t(repetido.quantity < 0 ? 'repetido.antesDescontado' : 'repetido.antesAgregado', {
                      count: Math.abs(repetido.earlierQuantity),
                    }),
                  repetido.reservations &&
                    t('repetido.reserva', {
                      count: repetido.reservations.count,
                      cantidad: Math.abs(repetido.reservations.quantity),
                      producto: repetido.reservations.productName ?? (redeemingBalance ?? adjustingBalance)?.product.name,
                      hora: formatTime(repetido.reservations.startsAt),
                    }),
                  repetido.otherPack && t('repetido.otroPaquete'),
                  // Si arriba se nombró otro, se dice de cuál quedan: «Quedan 3» parecería de aquél.
                  repetido.remaining !== null &&
                    (repetido.productName || repetido.reservations?.productName
                      ? t('repetido.quedanDe', {
                          count: repetido.remaining,
                          producto: (redeemingBalance ?? adjustingBalance)?.product.name,
                        })
                      : t('repetido.quedan', { count: repetido.remaining })),
                ]
                  .filter(Boolean)
                  .join(' ')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('repetido.no')}</AlertDialogCancel>
              <Button onClick={() => contestable.current === repetido && siEsOtro(repetido)}>{redeemingBalance ? t('repetido.siRedimir') : t('repetido.siAjustar')}</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}
