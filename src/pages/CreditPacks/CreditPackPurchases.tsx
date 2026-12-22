import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { ChevronDown, ChevronRight, MoreHorizontal, RefreshCcw, Search, Undo2, X } from 'lucide-react'
import { useState, useCallback, useMemo, type ReactNode } from 'react'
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
import { includesNormalized } from '@/lib/utils'

import { describeBalance, diasSinEstrenar, faltasText } from './creditBalanceDisplay'
import { enviarIntento, intentoEnDuda, YaNoPendiente, type IntentoDeCredito } from './intentoDeCredito'
import { PurchaseOrigin } from './PurchaseOrigin'

/** Con `clave`, el que quedó sin confirmar y la ventana está enseñando. */
type Movimiento = Omit<IntentoDeCredito, 'clave'> & { balance: CreditItemBalance; clave?: string }
type Accion = 'redeem' | 'adjust'
const PERMISO = { redeem: 'creditPacks:redeem', adjust: 'creditPacks:update' }
const idDelIntento = (accion: Accion, venueId: string, balance: CreditItemBalance) => `${accion}:${venueId}:${balance.id}`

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
  const [redeemingBalance, setRedeemingBalance] = useState<CreditItemBalance | null>(null)
  // Vencimiento de la compra del saldo que se canjea: un Ilimitado lo enseña en lugar del restante (D679).
  const [redeemingPurchase, setRedeemingPurchase] = useState<CreditPackPurchase | null>(null)
  const [redeemQuantity, setRedeemQuantity] = useState(1)
  const [adjustingBalance, setAdjustingBalance] = useState<CreditItemBalance | null>(null)
  const [adjustQuantity, setAdjustQuantity] = useState(0)
  const [adjustReason, setAdjustReason] = useState('')
  /** Lo que la ventana abierta enseña como sin confirmar. Al tocar el botón sale eso o lo capturado: siempre lo que se está viendo. */
  const [enDuda, setEnDuda] = useState<IntentoDeCredito>()

  const listQuery = useQuery({
    queryKey: ['credit-pack-purchases', venueId, pagination.pageIndex, pagination.pageSize, statusFilter],
    queryFn: () =>
      creditPackService.getPurchases(venueId, {
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        status: statusFilter.length === 1 ? (statusFilter[0] as CreditPurchaseStatus) : undefined,
      }),
  })
  const { data: purchasesData, isLoading } = listQuery

  const purchases = useMemo(() => {
    let result = purchasesData?.data || []
    if (debouncedSearch) {
      result = result.filter((p: CreditPackPurchase) => {
        const name = [p.customer.firstName, p.customer.lastName].filter(Boolean).join(' ')
        return includesNormalized(name, debouncedSearch) || includesNormalized(p.customer.email ?? '', debouncedSearch) || (p.customer.phone ?? '').includes(debouncedSearch)
      })
    }
    return result
  }, [purchasesData?.data, debouncedSearch])

  // Mutations
  const refundMutation = useMutation({
    mutationFn: () => creditPackService.refundPurchase(venueId, refundingPurchase!.id, { reason: refundReason }),
    onSuccess: () => {
      toast({ title: t('toasts.refundSuccess') })
      queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
      setRefundingPurchase(null)
      setRefundReason('')
    },
    onError: (error: any) => {
      toast({ title: tCommon('common.error'), description: error.response?.data?.message || t('toasts.error'), variant: 'destructive' })
    },
  })

  // hz:16b4e757:D3: cada intento viaja con su saldo y su llave. Mientras uno va en camino, su ventana no se cierra ni se edita y no se abre
  // otra (tampoco al volver con Atrás): lo que diga al terminar es de ESE paquete y de ESOS datos. Igual que «Canjear» en el POS.
  const enviando = useIsMutating({ mutationKey: ['mover-credito'] }) > 0
  // Un doble clic llega antes de que el botón se apague: el segundo no se manda (serían dos avisos por un solo canje).
  const yaEnviando = () => queryClient.isMutating({ mutationKey: ['mover-credito'] }) > 0
  // Al salir bien se espera (los botones siguen apagados): con el número de antes, el siguiente canje se rechazaría por el propio.
  const releer = () => queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
  const alFallar = (error: any, accion: Accion, balance: CreditItemBalance) => {
    // En la duda lo dice la ventana, que sigue abierta. El «no tienes permiso» al terminar un intento en duda también se dice.
    const pendiente = intentoEnDuda(idDelIntento(accion, venueId, balance))
    setEnDuda(pendiente)
    if (!pendiente && error instanceof YaNoPendiente) {
      // Lo que enseñaba ya se resolvió en otra pestaña (o venció) y no salió nada. Se cierra: el siguiente toque ahí sería otro movimiento.
      toast({ title: t('toasts.yaNoPendiente') })
      setRedeemingBalance(null)
      setAdjustingBalance(null)
    } else if (!pendiente || error.response?.status === 403) {
      // El 403 llega en inglés («Permission … required»).
      const motivo = error.response?.status === 403 ? tCommon('errors.noPermission') : error.response?.data?.message || t('toasts.error')
      toast({ title: tCommon('common.error'), description: motivo, variant: 'destructive' })
    }
    void releer()
  }
  /** El saldo de la lista ya releída, no el de cuando se abrió la ventana. Si la compra salió del filtro, no está. */
  const enLaLista = (balance: CreditItemBalance) => purchases.flatMap(p => p.itemBalances).find(b => b.id === balance.id)
  /** «3 de 10 restantes»; si la compra salió del filtro, nada. */
  const restantes = (balance: CreditItemBalance) => {
    const hoy = enLaLista(balance)
    return hoy && t('purchases.remaining', { remaining: hoy.remainingQuantity, original: hoy.originalQuantity })
  }
  /** Lo que se está viendo viaja con cada movimiento nuevo: si ya son otros, el SERVIDOR no mueve nada y lo dice. */
  const visto = (balance: CreditItemBalance) => (enLaLista(balance) ?? balance).remainingQuantity

  /**
   * Qué ventana toca: la del botón, o la del OTRO si es suyo lo que quedó sin confirmar de ese saldo. Se termina antes de empezar otro: un
   * canje que sí entró y luego «Ajustar −1» eran dos. Sin ese permiso, no: nadie se queda sin redimir por lo que dejó otra persona.
   */
  const laQueToca = useCallback(
    (tocada: Accion, balance: CreditItemBalance) => {
      const pendiente = (accion: Accion) => intentoEnDuda(idDelIntento(accion, venueId, balance))
      const otra = tocada === 'redeem' ? 'adjust' : 'redeem'
      return !pendiente(tocada) && pendiente(otra) && can(PERMISO[otra]) ? otra : tocada
    },
    [venueId, can],
  )
  const abrir = useCallback(
    (tocada: Accion, balance: CreditItemBalance, purchase: CreditPackPurchase | null) => {
      const accion = laQueToca(tocada, balance)
      setEnDuda(intentoEnDuda(idDelIntento(accion, venueId, balance)))
      setRedeemingBalance(accion === 'redeem' ? balance : null)
      setRedeemingPurchase(purchase)
      setRedeemQuantity(1)
      setAdjustingBalance(accion === 'adjust' ? balance : null)
      setAdjustQuantity(0)
      setAdjustReason('')
    },
    [laQueToca, venueId],
  )
  /** Se mira otra vez al confirmar: la ventana pudo quedarse abierta mientras otra pestaña dejaba el suyo. */
  const confirmar = (accion: Accion, balance: CreditItemBalance, mandar: () => void) => {
    if (yaEnviando()) return
    if (laQueToca(accion, balance) === accion) mandar()
    else abrir(accion, balance, redeemingPurchase)
  }

  const redeemMutation = useMutation({
    mutationKey: ['mover-credito'],
    mutationFn: ({ balance, ...pedido }: Movimiento) =>
      enviarIntento(idDelIntento('redeem', venueId, balance), pedido, intento =>
        creditPackService.redeemItem(venueId, balance.id, { quantity: intento.quantity, expectedRemaining: intento.visto }, intento.clave),
      ),
    onSuccess: () => {
      toast({ title: t('toasts.redeemSuccess') })
      setRedeemingBalance(null)
      return releer()
    },
    onError: (error, { balance }) => alFallar(error, 'redeem', balance),
  })

  const adjustMutation = useMutation({
    mutationKey: ['mover-credito'],
    mutationFn: ({ balance, ...pedido }: Movimiento) =>
      enviarIntento(idDelIntento('adjust', venueId, balance), pedido, intento =>
        creditPackService.adjustBalance(
          venueId,
          balance.id,
          { quantity: intento.quantity, reason: intento.reason, expectedRemaining: intento.visto },
          intento.clave,
        ),
      ),
    onSuccess: () => {
      toast({ title: t('toasts.adjustSuccess') })
      setAdjustingBalance(null)
      return releer()
    },
    onError: (error, { balance }) => alFallar(error, 'adjust', balance),
  })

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
  const { formatDate } = useVenueDateTime()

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
                            ? t('unlimited.notStarted', { count: sinEstrenar })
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
                          <Button size="sm" variant="outline" className="cursor-pointer" disabled={enviando} onClick={() => abrir('redeem', balance, purchase)}>
                            <RefreshCcw className="h-3 w-3 mr-1" />
                            {t('actions.redeem')}
                          </Button>
                        </PermissionGate>
                      )}
                      {/* Un Ilimitado no tiene saldo que ajustar (el SERVIDOR lo rechaza con CREDIT_UNLIMITED_NO_ADJUST). */}
                      {saldo.kind === 'count' && (
                        <PermissionGate permission="creditPacks:update">
                          <Button size="sm" variant="outline" className="cursor-pointer" disabled={enviando} onClick={() => abrir('adjust', balance, purchase)}>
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
    [expandedRows, t, formatDate, abrir, enviando],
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
        cell: ({ row }) => <span>{formatPrice(row.original.amountPaid)}</span>,
      },
      {
        accessorKey: 'status',
        header: t('purchases.columns.status'),
        cell: ({ row }) => (
          <Badge variant={getStatusBadgeVariant(row.original.status)}>
            {t(`status.${row.original.status}`)}
          </Badge>
        ),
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
                  ? t('validity.notStarted', { count: sinEstrenar })
                  : t('validity.noExpiry')}
            </span>
          )
        },
      },
      {
        id: 'actions',
        header: tCommon('actions'),
        cell: ({ row }) => {
          if (row.original.status !== 'ACTIVE') return null
          return (
            <div onClick={e => e.stopPropagation()}>
              <PermissionGate permission="creditPacks:delete">
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-8 w-8 p-0 cursor-pointer">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={5} className="w-48">
                    {row.original.origen && !can('orders:read') ? (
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
              </PermissionGate>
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
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-9 pr-8 h-9 w-64 rounded-full"
                autoFocus
              />
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-0 h-9 w-9 p-0 cursor-pointer"
                onClick={() => { setSearchTerm(''); setIsSearchOpen(false) }}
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
          onClear={() => setStatusFilter([])}
        >
          <CheckboxFilterContent
            title={t('purchases.columns.status')}
            options={statusOptions}
            selectedValues={statusFilter}
            onApply={setStatusFilter}
          />
        </FilterPill>

        {(statusFilter.length > 0 || debouncedSearch) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-9 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => { setStatusFilter([]); setSearchTerm(''); setIsSearchOpen(false) }}
          >
            <X className="h-4 w-4 mr-1" />
            {t('filters.clearAll')}
          </Button>
        )}
      </div>

      <DataTable
        query={listQuery}
        data={purchases}
        columns={columns}
        isLoading={isLoading}
        pagination={pagination}
        setPagination={setPagination}
        tableId="credit-pack-purchases:list"
        rowCount={purchasesData?.meta?.total || 0}
        showColumnCustomizer={false}
        renderSubComponent={renderSubComponent}
      />

      {/* Refund Dialog */}
      {refundingPurchase && (
        <AlertDialog open={!!refundingPurchase} onOpenChange={() => setRefundingPurchase(null)}>
          <AlertDialogContent>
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
              <Textarea value={refundReason} onChange={e => setRefundReason(e.target.value)} placeholder={t('refund.reasonPlaceholder')} className="mt-1" />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('refund.cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => refundMutation.mutate()} disabled={refundMutation.isPending || !refundReason} className="bg-red-600 hover:bg-red-700">
                {t('refund.confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* Redeem Dialog */}
      {redeemingBalance && (
        <Dialog open={!!redeemingBalance} onOpenChange={() => !enviando && setRedeemingBalance(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('redeem.title')}</DialogTitle>
              <DialogDescription>{redeemingBalance.product.name}</DialogDescription>
            </DialogHeader>
            <div className="py-2">
              {/* En la duda no se enseña restante ni vigencia: son los de antes de ese canje, y pudo haber quedado. */}
              {redeemingBalance.unlimited ? (
                // Ilimitado: se registra 1 uso, sin máximo ni restante (D679).
                !enDuda && (
                  <p className="text-sm text-muted-foreground">
                    {redeemingPurchase && diasSinEstrenar(redeemingPurchase) !== null
                      ? t('unlimited.notStarted', { count: diasSinEstrenar(redeemingPurchase) })
                      : t('unlimited.expiresOn', { date: formatDate(redeemingPurchase?.expiresAt) })}
                  </p>
                )
              ) : (
                <>
                  <Label>{t('redeem.quantityLabel')}</Label>
                  <Input type="number" min={1} max={redeemingBalance.remainingQuantity} value={enDuda?.quantity ?? redeemQuantity} onChange={e => setRedeemQuantity(parseInt(e.target.value) || 1)} disabled={enviando || !!enDuda} className="mt-1" />
                  {!enDuda && (
                    <p className="text-sm text-muted-foreground mt-1">
                      {restantes(redeemingBalance)}
                    </p>
                  )}
                </>
              )}
              {enDuda && <p role="status" className="text-sm font-medium mt-3">{t('redeem.enDuda')}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRedeemingBalance(null)} disabled={enviando}>{t('redeem.cancel')}</Button>
              <Button onClick={() => confirmar('redeem', redeemingBalance, () => redeemMutation.mutate({ balance: redeemingBalance, ...(enDuda ?? { quantity: redeemQuantity, reason: '', visto: visto(redeemingBalance) }) }))} disabled={enviando}>{enviando ? tCommon('common.saving') : t('redeem.confirm')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Adjust Dialog */}
      {adjustingBalance && (
        <Dialog open={!!adjustingBalance} onOpenChange={() => !enviando && setAdjustingBalance(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('adjust.title')}</DialogTitle>
              <DialogDescription>{adjustingBalance.product.name}</DialogDescription>
            </DialogHeader>
            <div className="py-2 space-y-3">
              {!enDuda && (
                <p className="text-sm text-muted-foreground">
                  {restantes(adjustingBalance)}
                </p>
              )}
              <div>
                <Label>{t('adjust.quantityLabel')}</Label>
                <Input type="number" value={enDuda?.quantity ?? adjustQuantity} onChange={e => setAdjustQuantity(parseInt(e.target.value) || 0)} disabled={enviando || !!enDuda} className="mt-1" />
              </div>
              <div>
                <Label>{t('adjust.reasonLabel')}</Label>
                <Textarea value={enDuda?.reason ?? adjustReason} onChange={e => setAdjustReason(e.target.value)} placeholder={t('adjust.reasonPlaceholder')} disabled={enviando || !!enDuda} className="mt-1" />
              </div>
              {enDuda && <p role="status" className="text-sm font-medium">{t('adjust.enDuda')}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAdjustingBalance(null)} disabled={enviando}>{t('adjust.cancel')}</Button>
              <Button onClick={() => confirmar('adjust', adjustingBalance, () => adjustMutation.mutate({ balance: adjustingBalance, ...(enDuda ?? { quantity: adjustQuantity, reason: adjustReason, visto: visto(adjustingBalance) }) }))} disabled={enviando || (!enDuda && (!adjustReason || adjustQuantity === 0))}>{enviando ? tCommon('common.saving') : t('adjust.confirm')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
