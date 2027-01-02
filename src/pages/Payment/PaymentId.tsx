/**
 * @deprecated The full-page payment detail route (`/payments/:paymentId`) was
 * replaced by the Square-style drawer at `PaymentDrawer.tsx`, which is mounted
 * as a nested child route over the Payments list. This component is still
 * rendered *inside* the drawer, but is no longer wired as a standalone page.
 *
 * Kept intentionally in case we want to re-enable the full-page view later.
 */
import api from '@/api'
import { DateTime } from 'luxon'
import { type ConContactoOculto, DatoOculto, useContacto } from '@/components/ContactoOculto'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useToast } from '@/hooks/use-toast'
import { Currency } from '@/utils/currency'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo, falloDeCarga } from '@/lib/falloDeCarga'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Banknote,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eye,
  ExternalLink,
  FileText,
  Mail,
  Pencil,
  Percent,
  Receipt,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wallet,
  XCircle,
  Star,
  TestTube2,
  Split,
  ShoppingBag,
  TrendingUp,
  ArrowRight,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import getIcon from '@/utils/getIcon'
import { Button } from '@/components/ui/button'
import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PaymentSourceBadge } from '@/components/PaymentSourceBadge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { getOrderTypeConfig } from '@/utils/orderStatus'
import { useNombreDelTipo } from '@/pages/Order/tiposDeVenta'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MapPin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getIntlLocale } from '@/utils/i18n-locale'
import { nombreDeMarca } from '@/lib/nombreDeMarca'
import { CorreoDelTicket } from './components/CorreoDelTicket'
import { etiquetaDeMetodo } from './etiquetaDeMetodo'
import { ReceiptUrls } from '@/constants/receipt'
import { useAccess } from '@/hooks/use-access'
import { useCommissionByPayment } from '@/hooks/useCommissions'
import { useAuth } from '@/context/AuthContext'
import { StaffRole, PaymentMethod, PaymentStatus, PaymentRecordType } from '@/types'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'

// ========== TYPES & INTERFACES ==========
interface SectionState {
  transaction: boolean
  merchant: boolean
  receipts: boolean
  posData: boolean
  processorData: boolean
  cardDetails: boolean
  orderItems: boolean
  verification: boolean
  commission: boolean
}

interface TimelineEvent {
  type: 'created' | 'status_change' | 'receipt' | 'refund' | 'order_created' | 'order_completed' | 'review' | 'settlement'
  timestamp: string
  rawTimestamp?: string // For sorting
  description: string
  email?: string
  oculto?: ConContactoOculto
  icon: React.ComponentType<{ className?: string }>
  iconColor: string
  isPending?: boolean
}

// ========== HELPER FUNCTIONS ==========
const getPaymentStatusConfig = (status: string) => {
  const s = status?.toUpperCase()
  switch (s) {
    case 'PAID':
    case 'COMPLETED':
      return {
        icon: CheckCircle2,
        color: 'text-green-800 dark:text-green-400',
        bg: 'bg-green-100 dark:bg-green-900/30',
        border: 'border-transparent',
      }
    case 'PENDING':
    case 'PROCESSING':
      return {
        icon: Clock,
        color: 'text-yellow-800 dark:text-yellow-400',
        bg: 'bg-yellow-100 dark:bg-yellow-900/30',
        border: 'border-transparent',
      }
    case 'FAILED':
    case 'REFUNDED':
      return {
        icon: XCircle,
        color: 'text-red-800 dark:text-red-400',
        bg: 'bg-red-100 dark:bg-red-900/30',
        border: 'border-transparent',
      }
    default:
      return {
        icon: Clock,
        color: 'text-muted-foreground',
        bg: 'bg-muted',
        border: 'border-border',
      }
  }
}

const formatDateLong = (dateString: string | undefined, locale: string, timezone: string = 'America/Mexico_City') => {
  if (!dateString) return '-'
  const dt = DateTime.fromISO(dateString, { zone: 'utc' }).setZone(timezone).setLocale(locale)
  if (!dt.isValid) return '-'
  return dt.toLocaleString({
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatDateShort = (dateString: string | undefined, locale: string, timezone: string = 'America/Mexico_City') => {
  if (!dateString) return '-'
  const dt = DateTime.fromISO(dateString, { zone: 'utc' }).setZone(timezone).setLocale(locale)
  if (!dt.isValid) return '-'
  return dt.toLocaleString({
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatOrderNumber = (orderNumber?: string | null): string => {
  if (!orderNumber) return '-'

  // Handle different prefixes: ORD-, FAST-, etc.
  const prefixMatch = orderNumber.match(/^(ORD-|FAST-|ORDER-)(.+)$/i)
  if (!prefixMatch) {
    // No known prefix - extract last 6 digits if it's numeric
    const digits = orderNumber.replace(/\D/g, '')
    return digits.length > 6 ? digits.slice(-6) : (digits || orderNumber)
  }

  const rawSuffix = prefixMatch[2]
  const digits = rawSuffix.replace(/\D/g, '')
  if (!digits) return orderNumber
  return digits.length > 6 ? digits.slice(-6) : digits
}

const calculateTipPercentage = (tip: number, amount: number): string => {
  if (amount === 0) return '0.0'
  return ((tip / amount) * 100).toFixed(1)
}

const copyToClipboard = (text: string, label: string, toast: any, t: any) => {
  navigator.clipboard.writeText(text)
  toast({
    title: t('common:copied'),
    description: t('detail.copiedToClipboard', { label }),
  })
}

const getPaymentIcon = (payment: any) => {
  const method = payment.method?.toUpperCase()
  const cardBrand = payment.cardBrand

  // Cash payments
  if (method === 'CASH') {
    return (
      <div className="flex items-center justify-center w-9 h-7 rounded-lg bg-muted border border-border shadow-sm">
        <Banknote className="h-4 w-4 text-muted-foreground" />
      </div>
    )
  }

  // Digital wallet payments
  if (method === 'DIGITAL_WALLET') {
    return (
      <div className="flex items-center justify-center w-9 h-7 rounded-lg bg-muted border border-border shadow-sm">
        <Wallet className="h-4 w-4 text-muted-foreground" />
      </div>
    )
  }

  // Card payments - show brand icon if available
  if ((method === 'CREDIT_CARD' || method === 'DEBIT_CARD') && cardBrand) {
    return getIcon(cardBrand)
  }

  // Fallback to generic card icon
  return (
    <div className="flex items-center justify-center w-9 h-7 rounded-lg bg-muted border border-border shadow-sm">
      <CreditCard className="h-4 w-4 text-muted-foreground" />
    </div>
  )
}

// ========== SUB-COMPONENTS ==========
const TimelineEventComponent = ({ event, isLast }: { event: TimelineEvent; isLast: boolean }) => {
  const Icon = event.icon
  return (
    <div className="flex gap-3">
      <div className="flex flex-col items-center">
        <div
          className={`flex h-8 w-8 items-center justify-center rounded-full border ${event.iconColor} bg-background ${
            event.isPending ? 'opacity-50' : ''
          }`}
        >
          <Icon className="h-4 w-4" />
        </div>
        {!isLast && <div className="w-px flex-1 bg-border mt-2" />}
      </div>
      <div className="flex-1 pb-6">
        <p className={`text-sm font-medium ${event.isPending ? 'text-muted-foreground' : 'text-foreground'}`}>{event.description}</p>
        <p className="text-xs text-muted-foreground mt-1">{event.timestamp}</p>
        {event.email && <p className="text-xs text-muted-foreground">to {event.email}</p>}
        {event.oculto && <DatoOculto de={event.oculto} />}
      </div>
    </div>
  )
}

const PaymentTimeline = ({
  payment,
  receipts,
  locale,
  timezone,
  t,
}: {
  payment: any
  receipts: any[]
  locale: string
  timezone: string
  t: any
}) => {
  const events: TimelineEvent[] = []

  // Settlement event (pending or completed)
  if (payment?.transactions?.[0]) {
    const transaction = payment.transactions[0]
    if (transaction.status === 'SETTLED' && transaction.settledAt) {
      events.push({
        type: 'settlement',
        timestamp: formatDateShort(transaction.settledAt, locale, timezone),
        rawTimestamp: transaction.settledAt,
        description: t('detail.settlement.settled'),
        icon: TrendingUp,
        iconColor: 'text-green-600 border-green-200',
      })
    } else {
      // Show estimated settlement
      const estimatedDate = transaction.estimatedSettlementDate
      events.push({
        type: 'settlement',
        timestamp: estimatedDate
          ? `${formatDateShort(estimatedDate, locale, timezone)} (${t('detail.timeline.settlementEstimated')})`
          : t('detail.settlement.pending'),
        rawTimestamp: estimatedDate || new Date().toISOString(),
        description: t('detail.timeline.settlementPending'),
        icon: Clock,
        iconColor: 'text-muted-foreground border-border',
        isPending: true,
      })
    }
  }

  // Review event
  if (payment?.review?.createdAt) {
    events.push({
      type: 'review',
      timestamp: formatDateShort(payment.review.createdAt, locale, timezone),
      rawTimestamp: payment.review.createdAt,
      description: `${t('detail.timeline.reviewReceived')} ⭐ ${payment.review.overallRating}`,
      icon: Star,
      iconColor: 'text-yellow-600 border-yellow-200',
    })
  }

  // Receipt events
  if (receipts && receipts.length > 0) {
    receipts.forEach(receipt => {
      // Receipt viewed
      if (receipt.viewedAt) {
        events.push({
          type: 'receipt',
          timestamp: formatDateShort(receipt.viewedAt, locale, timezone),
          rawTimestamp: receipt.viewedAt,
          description: t('detail.timeline.receiptViewed'),
          email: receipt.recipientEmail,
          oculto: receipt,
          icon: Eye,
          iconColor: 'text-success border-success/20',
        })
      }
      // Receipt sent
      if (receipt.sentAt) {
        events.push({
          type: 'receipt',
          timestamp: formatDateShort(receipt.sentAt, locale, timezone),
          rawTimestamp: receipt.sentAt,
          description: t('detail.timeline.receiptSent'),
          email: receipt.recipientEmail,
          oculto: receipt,
          icon: Mail,
          iconColor: 'text-primary border-primary/20',
        })
      }
    })
  }

  // Payment processed
  events.push({
    type: 'created',
    timestamp: formatDateShort(payment.createdAt, locale, timezone),
    rawTimestamp: payment.createdAt,
    description: t('detail.timeline.paymentProcessed'),
    icon: CreditCard,
    iconColor: 'text-primary border-primary/20',
  })

  // Sort by raw timestamp (most recent first), pending events go at the top
  events.sort((a, b) => {
    if (a.isPending && !b.isPending) return -1
    if (!a.isPending && b.isPending) return 1
    const dateA = a.rawTimestamp ? new Date(a.rawTimestamp).getTime() : 0
    const dateB = b.rawTimestamp ? new Date(b.rawTimestamp).getTime() : 0
    return dateB - dateA
  })

  return (
    <div className="space-y-2">
      {events.slice(0, 7).map((event, index) => (
        <TimelineEventComponent key={index} event={event} isLast={index === Math.min(events.length, 7) - 1} />
      ))}
    </div>
  )
}

const CollapsibleSection = ({
  title,
  subtitle,
  isOpen,
  onToggle,
  children,
  icon: Icon,
}: {
  title: string
  subtitle?: string
  isOpen: boolean
  onToggle: () => void
  children: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
}) => {
  return (
    <Collapsible open={isOpen} onOpenChange={onToggle}>
      <Card className="border-border">
        <CollapsibleTrigger asChild>
          <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {Icon && <Icon className="h-5 w-5 text-muted-foreground" />}
                <div>
                  <CardTitle className="text-lg font-medium">{title}</CardTitle>
                  {subtitle && <CardDescription className="mt-1">{subtitle}</CardDescription>}
                </div>
              </div>
              {isOpen ? (
                <ChevronDown className="h-5 w-5 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-5 w-5 text-muted-foreground" />
              )}
            </div>
          </CardHeader>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="pt-0">{children}</CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

// ========== MAIN COMPONENT ==========
export default function PaymentId() {
  const { paymentId } = useParams<{ paymentId: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [emailDialogOpen, setEmailDialogOpen] = useState(false)
  const [recipientEmail, setRecipientEmail] = useState('')
  const [receiptDetailOpen, setReceiptDetailOpen] = useState(false)
  const [selectedReceiptForDetail, setSelectedReceiptForDetail] = useState<any>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [editedValues, setEditedValues] = useState<{
    amount: number
    tipAmount: number
    method: PaymentMethod
    status: PaymentStatus
  }>({ amount: 0, tipAmount: 0, method: PaymentMethod.CASH, status: PaymentStatus.PAID })
  const [sectionsOpen, setSectionsOpen] = useState<SectionState>({
    transaction: true,
    merchant: false,
    receipts: true,
    posData: false,
    processorData: false,
    cardDetails: false,
    orderItems: false,
    verification: false,
    commission: true,
  })
  const { toast } = useToast()
  const { venueId, venue, fullBasePath } = useCurrentVenue()
  const venueTimezone = venue?.timezone || 'America/Mexico_City'
  const { can } = useAccess()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()

  const canEdit = user?.role === StaffRole.SUPERADMIN

  const { t, i18n } = useTranslation(['payment', 'common'])
  const nombreDelTipo = useNombreDelTipo()
  const paymentQuery = useQuery({
    queryKey: ['payment', paymentId],
    queryFn: async () => {
      const response = await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}`)
      return response.data
    },
    enabled: !!paymentId,
  })
  const { data: payment, refetch } = paymentQuery

  const { data: receipts = [], isLoading: isLoadingReceipts } = useQuery({
    queryKey: ['receipts', paymentId],
    queryFn: async () => {
      try {
        const response = await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/receipts`)
        return Array.isArray(response.data) ? response.data : []
      } catch (error: any) {
        // If receipts endpoint doesn't exist or returns 404, return empty array instead of failing
        if (error.response?.status === 404) {
          return []
        }
        throw error
      }
    },
    enabled: !!paymentId && !!venueId,
    retry: (failureCount, error: any) => {
      // Don't retry 404 errors
      if (error?.response?.status === 404) {
        return false
      }
      return failureCount < 2
    },
  })

  // Fetch commission info for this payment
  const { data: commission, isLoading: _isLoadingCommission } = useCommissionByPayment(paymentId)

  // Sin ver su correo se manda la ficha y el SERVIDOR pone el correo; uno escrito a mano gana (hz:e255fb63:D1).
  const { nombre } = useContacto()
  const cliente = (payment?.order as any)?.customer
  const deCorreoOculto = cliente?.contactoOculto?.correo ? cliente : null

  const from = (location.state as any)?.from || `${fullBasePath}/payments`

  const sendReceiptMutation = useMutation({
    mutationFn: async (destino: { recipientEmail: string } | { recipientCustomerId: string }) => {
      const response = await api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/send-receipt`, destino)
      return response.data
    },
    onSuccess: _data => {
      toast({
        title: t('detail.toast.receiptSentTitle'),
        description: t('detail.toast.receiptSentDesc'),
      })
      setEmailDialogOpen(false)
      refetch()
    },
    onError: _error => {
      toast({
        title: t('common:error'),
        description: t('detail.toast.receiptErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Delete payment mutation
  const deletePaymentMutation = useMutation({
    mutationFn: async () => {
      await api.delete(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}`)
    },
    onSuccess: () => {
      toast({
        title: t('common:superadmin.delete.success'),
        description: t('detail.toast.deletedDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['payments', venueId] })
      navigate(from)
    },
    onError: (error: any) => {
      toast({
        title: t('common:superadmin.delete.error'),
        description: error.response?.data?.message || t('detail.toast.deleteErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Update payment mutation
  const updatePaymentMutation = useMutation({
    mutationFn: async (data: Record<string, any>) => {
      const response = await api.put(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}`, data)
      return response.data
    },
    onSuccess: () => {
      toast({
        title: t('common:superadmin.edit.success'),
        description: t('detail.toast.updatedDesc'),
      })
      setIsEditing(false)
      queryClient.invalidateQueries({ queryKey: ['payment', paymentId] })
      queryClient.invalidateQueries({ queryKey: ['payments', venueId] })
    },
    onError: (error: any) => {
      toast({
        title: t('common:superadmin.edit.error'),
        description: error.response?.data?.message || t('detail.toast.updateErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Initialize edit values when payment loads
  useEffect(() => {
    if (payment) {
      setEditedValues({
        amount: payment.amount || 0,
        tipAmount: payment.tipAmount || 0,
        method: payment.method || PaymentMethod.CASH,
        status: payment.status || PaymentStatus.PAID,
      })
    }
  }, [payment])

  // Edit mode handlers
  const startEditing = () => {
    setIsEditing(true)
  }

  const cancelEditing = () => {
    setIsEditing(false)
    if (payment) {
      setEditedValues({
        amount: payment.amount || 0,
        tipAmount: payment.tipAmount || 0,
        method: payment.method || PaymentMethod.CASH,
        status: payment.status || PaymentStatus.PAID,
      })
    }
  }

  const saveChanges = () => {
    updatePaymentMutation.mutate(editedValues)
  }

  // Set breadcrumb with order number
  useEffect(() => {
    if (payment?.order?.orderNumber && paymentId) {
      setCustomSegment(paymentId, formatOrderNumber(payment.order.orderNumber))
    }
    return () => {
      if (paymentId) {
        clearCustomSegment(paymentId)
      }
    }
  }, [payment?.order?.orderNumber, paymentId, setCustomSegment, clearCustomSegment])

  // Toggle section handler
  const toggleSection = (section: keyof SectionState) => {
    setSectionsOpen(prev => ({ ...prev, [section]: !prev[section] }))
  }

  // Extract configurations early
  const paymentStatusConfig = payment ? getPaymentStatusConfig(payment.status) : null
  const orderTypeConfig = payment?.order?.type ? getOrderTypeConfig(payment.order.type) : null
  const locale = getIntlLocale(i18n.language)
  const StatusIcon = paymentStatusConfig?.icon || Clock

  const formatReceiptDate = (dateString: string) => {
    const dt = DateTime.fromISO(dateString, { zone: 'utc' }).setZone(venueTimezone).setLocale(locale)
    if (!dt.isValid) return '-'
    return dt.toLocaleString({
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const viewReceipt = (receipt: any) => {
    setSelectedReceiptForDetail(receipt)
    setReceiptDetailOpen(true)
  }

  // Sin leer el pago no hay título «N/A» ni base $0.00: el aviso va solo.
  if (payment === undefined) {
    return detalleNoCargo(paymentQuery) ? (
      <div className="max-w-[1400px] mx-auto px-6 py-6">
        <AvisoDeCarga query={paymentQuery} hayDatos={false} />
      </div>
    ) : falloDeCarga(paymentQuery) ? (
      // Un 404 no es un fallo: el pago no existe y reintentar no lo arregla.
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <p className="text-muted-foreground">{t('detail.notFound')}</p>
        <Button variant="outline" onClick={() => navigate(from)}>
          {t('detail.backToList')}
        </Button>
      </div>
    ) : (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <p className="text-muted-foreground">{t('detail.loading')}</p>
      </div>
    )
  }

  // Helper function to get table info with extensive fallback
  const getTableInfo = (paymentData: any) => {
    // Primary path: payment.order.table.number (from updated backend)
    if (paymentData?.order?.table?.number) {
      return paymentData.order.table.number
    }

    // Fallback paths for backward compatibility
    return (
      paymentData?.order?.tableNumber ||
      paymentData?.table?.number ||
      paymentData?.table?.tableNumber ||
      paymentData?.tableNumber ||
      paymentData?.tableId ||
      (paymentData as any)?.bill?.table?.number ||
      (paymentData as any)?.bill?.tableNumber ||
      null
    )
  }

  // Helper function to get shift info
  const _getShiftInfo = (paymentData: any) => {
    // Primary path: payment.shift.id (from updated backend)
    if (paymentData?.shift?.id) {
      return paymentData.shift.id
    }

    // Fallback paths for backward compatibility
    return paymentData?.shiftId || (paymentData as any)?.shift?.turnId || null
  }

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background">
        {/* Header - Matching OrderId style */}
        <div className="border-b border-border bg-background">
          <div className="max-w-[1400px] mx-auto px-6 py-4">
            <AvisoDeCarga query={paymentQuery} hayDatos />
            {/* Title + Actions */}
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-3 flex-wrap">
                  <h1
                    className={`text-3xl font-semibold ${
                      payment?.type === PaymentRecordType.REFUND ? 'text-red-600 dark:text-red-400' : 'text-foreground'
                    }`}
                  >
                    {(() => {
                      const baseAmount = payment?.amount ? Number(payment.amount) : 0
                      const tipAmount = payment?.tipAmount ? Number(payment.tipAmount) : 0
                      const total = baseAmount + tipAmount
                      const isRefund = payment?.type === PaymentRecordType.REFUND
                      if (total === 0 && !isRefund) return 'N/A'
                      return `${isRefund ? '−' : ''}${Currency(Math.abs(total))}`
                    })()}
                  </h1>
                  {/* Refund Badge */}
                  {payment?.type === PaymentRecordType.REFUND && (
                    <Badge
                      variant="outline"
                      className="bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800"
                    >
                      <RotateCcw className="h-3 w-3 mr-1" />
                      {t('types.refund')}
                    </Badge>
                  )}
                  {paymentStatusConfig && (
                    <Badge
                      variant="outline"
                      className={`${paymentStatusConfig.bg} ${paymentStatusConfig.color} ${paymentStatusConfig.border} border`}
                    >
                      <StatusIcon className="h-3 w-3 mr-1" />
                      {t(`statuses.${payment?.status?.toLowerCase()}`)}
                    </Badge>
                  )}
                  {orderTypeConfig && (
                    <Badge variant="outline" className={`${orderTypeConfig.bg} ${orderTypeConfig.color} border-transparent`}>
                      {nombreDelTipo(payment?.order?.type, payment?.order?.orderNumber)}
                    </Badge>
                  )}
                  {/* Source Badge */}
                  {payment?.source && (
                    <PaymentSourceBadge
                      source={payment.source as any}
                      externalSource={payment.externalSource}
                      orderSource={(payment.order as any)?.source}
                      className="bg-muted/50 text-muted-foreground border-border"
                    />
                  )}
                  {/* Test Payment Badge */}
                  {(payment?.source === 'DASHBOARD_TEST' || payment?.posRawData?.paymentType === 'TEST') && (
                    <Badge
                      variant="outline"
                      className="bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-400 border-red-200 dark:border-red-800"
                    >
                      <TestTube2 className="h-3 w-3 mr-1" />
                      {t('detail.badges.testPayment')}
                    </Badge>
                  )}
                  {/* Split Payment Badge */}
                  {payment?.posRawData?.splitType && payment.posRawData.splitType !== 'FULLPAYMENT' && (
                    <Badge
                      variant="outline"
                      className="bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800"
                    >
                      <Split className="h-3 w-3 mr-1" />
                      {t('detail.badges.splitPayment')}
                    </Badge>
                  )}
                  {/* Payment Method - Inline */}
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    {getPaymentIcon(payment)}
                    <span>
                      {payment?.method === 'CREDIT_CARD' || payment?.method === 'DEBIT_CARD'
                        ? payment?.maskedPan || t('methods.card')
                        : payment?.method === 'CASH'
                        ? t('methods.cash')
                        : payment?.method === 'DIGITAL_WALLET'
                        ? t('methods.digitalWallet')
                        : payment?.method ? etiquetaDeMetodo(payment.method, t) : 'N/A'}
                    </span>
                  </span>
                </div>
              </div>

              {/* Actions - Icon-only with tooltips like OrderId */}
              <div className="flex items-center gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copyToClipboard(payment?.id || '', t('detail.actions.paymentIdLabel'), toast, t)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('detail.actions.copyId')}</TooltipContent>
                </Tooltip>

                {can('analytics:export') && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const data = JSON.stringify(payment, null, 2)
                          const blob = new Blob([data], { type: 'application/json' })
                          const url = URL.createObjectURL(blob)
                          const a = document.createElement('a')
                          a.href = url
                          a.download = `payment-${payment?.id}.json`
                          a.click()
                          URL.revokeObjectURL(url)
                        }}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t('detail.actions.export')}</TooltipContent>
                  </Tooltip>
                )}

                {canEdit && (
                  <>
                    {!isEditing ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="sm"
                            className="bg-gradient-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground border-0"
                            onClick={() => startEditing()}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t('common:edit')}</TooltipContent>
                      </Tooltip>
                    ) : (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="bg-gradient-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground border-0"
                          onClick={saveChanges}
                          disabled={updatePaymentMutation.isPending}
                        >
                          {updatePaymentMutation.isPending ? t('common:saving') : t('common:save')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={cancelEditing}>
                          {t('common:cancel')}
                        </Button>
                      </div>
                    )}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t('common:areYouSure')}</AlertDialogTitle>
                          <AlertDialogDescription>{t('detail.deleteWarning')}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
                          <AlertDialogAction onClick={() => deletePaymentMutation.mutate()}>{t('common:delete')}</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </>
                )}
              </div>
            </div>

            {/* Quick stats bar - Matching OrderId style */}
            <div className="flex items-center gap-6 mt-6 pt-4 border-t border-border text-sm flex-wrap">
              <div>
                <span className="text-muted-foreground">{t('detail.stats.base')}: </span>
                <span className={`font-medium ${payment?.type === PaymentRecordType.REFUND ? 'text-red-600 dark:text-red-400' : ''}`}>
                  {payment?.type === PaymentRecordType.REFUND ? '−' : ''}
                  {Currency(Math.abs(payment?.amount || 0))}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">{t('detail.stats.tip')}: </span>
                <span className={`font-medium ${payment?.type === PaymentRecordType.REFUND ? 'text-red-600 dark:text-red-400' : ''}`}>
                  {payment?.type === PaymentRecordType.REFUND ? '−' : ''}
                  {Currency(Math.abs(payment?.tipAmount || 0))}
                </span>
                <span className="text-muted-foreground ml-1">
                  ({calculateTipPercentage(Math.abs(payment?.tipAmount || 0), Math.abs(payment?.amount || 0))}%)
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">{t('detail.stats.method')}: </span>
                <span className="font-medium">
                  {payment?.method === 'CREDIT_CARD' || payment?.method === 'DEBIT_CARD'
                    ? t('methods.card')
                    : payment?.method === 'CASH'
                    ? t('methods.cash')
                    : payment?.method === 'DIGITAL_WALLET'
                    ? t('methods.digitalWallet')
                    : payment?.method ? etiquetaDeMetodo(payment.method, t) : 'N/A'}
                </span>
              </div>
              {getTableInfo(payment) && (
                <div>
                  <span className="text-muted-foreground">{t('detail.stats.table')}: </span>
                  <span className="font-medium">{getTableInfo(payment)}</span>
                </div>
              )}
              {payment?.source && (
                <div>
                  <span className="text-muted-foreground">{t('detail.stats.source')}: </span>
                  <span className="font-medium">{t(`sources.${payment.source}`, { defaultValue: payment.source })}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Content */}
        <div className="max-w-[1400px] mx-auto px-6 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left Column (65%) */}
            <div className="lg:col-span-2 space-y-6">
              {/* Timeline */}
              <Card className="border-border">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Clock className="h-5 w-5 text-muted-foreground" />
                    {t('detail.timeline.title', { defaultValue: 'Actividad reciente' })}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <PaymentTimeline payment={payment} receipts={receipts} locale={locale} timezone={venueTimezone} t={t} />
                </CardContent>
              </Card>

              {/* Transaction Details - Collapsible */}
              <CollapsibleSection
                title={t('detail.sections.transactionInfo')}
                subtitle={t('detail.sections.transactionInfoDesc')}
                isOpen={sectionsOpen.transaction}
                onToggle={() => toggleSection('transaction')}
                icon={FileText}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('detail.fields.dateTime')}</Label>
                    <p className="text-sm mt-1">{payment?.createdAt ? formatDateLong(payment.createdAt, locale, venueTimezone) : '-'}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('detail.fields.orderId')}</Label>
                    <p className="text-sm font-mono mt-1">
                      {payment?.order?.orderNumber ? formatOrderNumber(payment.order.orderNumber) : t('detail.fields.notAvailable')}
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('detail.fields.table')}</Label>
                    <p className="text-sm mt-1">{getTableInfo(payment) || t('detail.fields.noTable')}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('detail.fields.referenceNumber')}</Label>
                    <p className="text-sm font-mono mt-1">{payment?.referenceNumber || t('detail.fields.notAvailable')}</p>
                  </div>
                  {payment?.method !== 'CASH' && payment?.authorizationNumber && (
                    <div>
                      <Label className="text-xs text-muted-foreground">{t('detail.fields.authNumber')}</Label>
                      <p className="text-sm font-mono mt-1">{payment.authorizationNumber}</p>
                    </div>
                  )}
                  {payment?.posRawData?.splitType && (
                    <div>
                      <Label className="text-xs text-muted-foreground">{t('detail.fields.splitType')}</Label>
                      <p className="text-sm mt-1">
                        {t(`detail.splitTypes.${payment.posRawData.splitType}`, { defaultValue: payment.posRawData.splitType })}
                      </p>
                    </div>
                  )}
                </div>
              </CollapsibleSection>

              {/* Card Payment Details - Only for card payments */}
              {(payment?.method === 'CREDIT_CARD' || payment?.method === 'DEBIT_CARD') && (
                <CollapsibleSection
                  title={t('detail.sections.cardDetails')}
                  subtitle={t('detail.sections.cardDetailsDesc')}
                  isOpen={sectionsOpen.cardDetails}
                  onToggle={() => toggleSection('cardDetails')}
                  icon={CreditCard}
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                    {(payment?.cardBrand || payment?.maskedPan) && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.card')}</Label>
                        <div className="flex items-center gap-2 mt-1">
                          {payment?.cardBrand && getIcon(payment.cardBrand)}
                          <span className="text-sm font-mono">
                            {nombreDeMarca(payment?.cardBrand, t)} {payment?.maskedPan ? `•••• ${payment.maskedPan.slice(-4)}` : ''}
                          </span>
                        </div>
                      </div>
                    )}
                    {payment?.authorizationNumber && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.authNumber')}</Label>
                        <p className="text-sm font-mono mt-1">{payment.authorizationNumber}</p>
                      </div>
                    )}
                    {payment?.entryMode && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.entryMode')}</Label>
                        <p className="text-sm mt-1">
                          {payment.entryMode === 'CONTACTLESS'
                            ? t('detail.entryModes.contactless')
                            : payment.entryMode === 'CHIP'
                            ? t('detail.entryModes.chip')
                            : payment.entryMode === 'SWIPE'
                            ? t('detail.entryModes.swipe')
                            : payment.entryMode === 'MANUAL'
                            ? t('detail.entryModes.manual')
                            : payment.entryMode === 'ONLINE'
                            ? t('detail.entryModes.online')
                            : payment.entryMode}
                        </p>
                      </div>
                    )}
                    {payment?.processorName && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.processor')}</Label>
                        <p className="text-sm mt-1">{payment.processorName}</p>
                      </div>
                    )}
                    {payment?.processorData?.bank && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.bankName')}</Label>
                        <p className="text-sm mt-1">{payment.processorData.bank}</p>
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}

              {/* Merchant Account - Collapsible */}
              {payment?.merchantAccount && (
                <CollapsibleSection
                  title={t('detail.sections.merchantAccountInfo')}
                  subtitle={t('detail.sections.merchantAccountDesc', { defaultValue: 'Información de la cuenta comercial' })}
                  isOpen={sectionsOpen.merchant}
                  onToggle={() => toggleSection('merchant')}
                  icon={Building2}
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                    <div>
                      <Label className="text-xs text-muted-foreground">{t('detail.fields.merchantName')}</Label>
                      <p className="text-sm mt-1">{payment.merchantAccount.displayName || payment.merchantAccount.externalMerchantId}</p>
                    </div>
                    {payment.merchantAccount.bankName && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.bankName')}</Label>
                        <p className="text-sm mt-1">{payment.merchantAccount.bankName}</p>
                      </div>
                    )}
                    {payment.merchantAccount.clabeNumber && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.clabeNumber')}</Label>
                        <p className="text-sm font-mono mt-1">{payment.merchantAccount.clabeNumber}</p>
                      </div>
                    )}
                    {payment.merchantAccount.accountHolder && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.accountHolder')}</Label>
                        <p className="text-sm mt-1">{payment.merchantAccount.accountHolder}</p>
                      </div>
                    )}
                    {payment.merchantAccount.blumonSerialNumber && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.blumonSerial')}</Label>
                        <p className="text-sm font-mono mt-1">{payment.merchantAccount.blumonSerialNumber}</p>
                      </div>
                    )}
                    {payment.merchantAccount.provider && (
                      <div>
                        <Label className="text-xs text-muted-foreground">{t('detail.fields.provider')}</Label>
                        <p className="text-sm mt-1">{payment.merchantAccount.provider.name}</p>
                      </div>
                    )}
                  </div>
                </CollapsibleSection>
              )}

              {/* Commission Section - Show if commission exists */}
              {commission && (
                <CollapsibleSection
                  title={t('detail.sections.commission', { defaultValue: 'Comisión' })}
                  subtitle={t('detail.sections.commissionDesc', { defaultValue: 'Comisión generada por este pago' })}
                  isOpen={sectionsOpen.commission}
                  onToggle={() => toggleSection('commission')}
                  icon={Percent}
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                    <div>
                      <Label className="text-xs text-muted-foreground">
                        {t('detail.commission.staffName', { defaultValue: 'Empleado' })}
                      </Label>
                      <p className="text-sm font-medium mt-1">{commission.staffName}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">{t('detail.commission.amount', { defaultValue: 'Comisión' })}</Label>
                      <p className="text-sm font-semibold mt-1 text-green-600 dark:text-green-400">{Currency(commission.netCommission)}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">{t('detail.commission.rate', { defaultValue: 'Tasa' })}</Label>
                      <p className="text-sm mt-1">{(commission.effectiveRate * 100).toFixed(2)}%</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">
                        {t('detail.commission.baseAmount', { defaultValue: 'Base de cálculo' })}
                      </Label>
                      <p className="text-sm mt-1">{Currency(commission.baseAmount)}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">
                        {t('detail.commission.config', { defaultValue: 'Configuración' })}
                      </Label>
                      <p className="text-sm mt-1">{commission.configName}</p>
                    </div>
                    <div className="flex flex-col gap-2 items-start">
                      <Label className="text-xs text-muted-foreground">{t('detail.commission.status', { defaultValue: 'Estado' })}</Label>
                      <Badge
                        variant="outline"
                        className={
                          commission.status === 'PAID'
                            ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 border-green-200 dark:border-green-800 self-start'
                            : commission.status === 'APPROVED'
                            ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-400 border-blue-200 dark:border-blue-800 self-start'
                            : 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800 self-start'
                        }
                      >
                        {t(`detail.commission.statuses.${commission.status}`, { defaultValue: commission.status })}
                      </Badge>
                    </div>
                  </div>
                </CollapsibleSection>
              )}

              {/* Digital Receipts - Collapsible */}
              <CollapsibleSection
                title={t('detail.receipts.title')}
                subtitle={t('detail.receipts.description')}
                isOpen={sectionsOpen.receipts}
                onToggle={() => toggleSection('receipts')}
                icon={Receipt}
              >
                <div>
                  {isLoadingReceipts ? (
                    <div className="flex items-center justify-center py-8">
                      <RefreshCw className="h-6 w-6 animate-spin text-blue-500 mr-2" />
                      <span className="text-muted-foreground">{t('detail.receipts.loading', { defaultValue: 'Cargando tickets...' })}</span>
                    </div>
                  ) : Array.isArray(receipts) && receipts.length > 0 ? (
                    <div className="rounded-xl bg-muted/30 p-2">
                      <div className="space-y-2">
                        {receipts.map((receipt: any) => (
                          <div
                            key={receipt.id}
                            className="flex justify-between items-center rounded-lg px-3 py-3 transition-colors hover:bg-muted/40"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center space-x-3">
                                <Badge variant="secondary" className="font-medium">
                                  {receipt.status}
                                </Badge>
                                <span className="font-medium text-foreground">
                                  {receipt.recipientEmail ||
                                    (receipt.contactoOculto && <DatoOculto de={receipt} />) ||
                                    t('detail.receipts.noRecipient', { defaultValue: 'Sin destinatario' })}
                                </span>
                              </div>
                              <div className="flex items-center space-x-4 text-xs text-muted-foreground">
                                <span className="flex items-center space-x-1">
                                  <Calendar className="h-3 w-3" />
                                  <span>{formatReceiptDate(receipt.createdAt)}</span>
                                </span>
                                <span className="flex items-center space-x-1">
                                  <FileText className="h-3 w-3" />
                                  <span>#{receipt.accessKey?.slice(-4).toUpperCase() || 'N/A'}</span>
                                </span>
                              </div>
                            </div>
                            <div className="flex space-x-2">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => viewReceipt(receipt)}
                                    className="hover:bg-blue-50 dark:hover:bg-blue-950/30"
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('detail.receipts.view', { defaultValue: 'Ver ticket' })}</TooltipContent>
                              </Tooltip>

                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="hover:bg-green-50 dark:hover:bg-green-950/30"
                                    onClick={() => {
                                      const publicUrl = ReceiptUrls.public(receipt.accessKey)
                                      window.open(publicUrl, '_blank')
                                    }}
                                  >
                                    <ExternalLink className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('detail.receipts.openPublic', { defaultValue: 'Abrir enlace público' })}</TooltipContent>
                              </Tooltip>

                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="hover:bg-muted"
                                    onClick={() => copyToClipboard(ReceiptUrls.public(receipt.accessKey), 'Enlace del ticket', toast, t)}
                                  >
                                    <Copy className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('detail.receipts.copyLink', { defaultValue: 'Copiar enlace' })}</TooltipContent>
                              </Tooltip>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <Alert className="border-border">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>
                        {t('detail.receipts.none', { defaultValue: 'No se han enviado tickets digitales para esta transacción.' })}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              </CollapsibleSection>

              {/* Verification Photos Section - Only show if payment has verification */}
              {payment?.saleVerification?.photos && payment.saleVerification.photos.length > 0 && (
                <CollapsibleSection
                  title={t('detail.sections.verification', { defaultValue: 'Verificación de Venta' })}
                  subtitle={t('detail.sections.verificationDesc', {
                    defaultValue: '{{count}} foto(s) capturada(s)',
                    count: payment.saleVerification.photos.length,
                  })}
                  isOpen={sectionsOpen.verification}
                  onToggle={() => toggleSection('verification')}
                  icon={Camera}
                >
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {payment.saleVerification.photos.map((photoUrl: string, index: number) => (
                        <a
                          key={index}
                          href={photoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group relative aspect-square rounded-lg overflow-hidden border border-border hover:border-primary transition-colors"
                        >
                          <img
                            src={photoUrl}
                            alt={t('detail.verification.photoAlt', {
                              defaultValue: 'Foto de verificación {{number}}',
                              number: index + 1,
                            })}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-foreground/0 group-hover:bg-foreground/20 transition-colors flex items-center justify-center">
                            <ExternalLink className="w-5 h-5 text-background opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lg" />
                          </div>
                        </a>
                      ))}
                    </div>
                    {/* Scanned products info if any */}
                    {payment.saleVerification?.scannedProducts &&
                      Array.isArray(payment.saleVerification.scannedProducts) &&
                      payment.saleVerification.scannedProducts.length > 0 && (
                        <div className="p-3 rounded-lg bg-muted/50">
                          <p className="text-xs font-medium text-muted-foreground mb-2">
                            {t('detail.verification.scannedProducts', {
                              defaultValue: 'Productos escaneados',
                            })}
                          </p>
                          <div className="space-y-1">
                            {(payment.saleVerification.scannedProducts as Array<{ barcode: string; productName?: string }>).map(
                              (product, idx) => (
                                <p key={idx} className="text-xs font-mono text-foreground">
                                  {product.productName || product.barcode}
                                </p>
                              ),
                            )}
                          </div>
                        </div>
                      )}
                  </div>
                </CollapsibleSection>
              )}

              {/* Send Receipt Dialog */}
              {can('payments:read') && (
                <Dialog open={emailDialogOpen} onOpenChange={setEmailDialogOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline" className="w-full">
                      <Mail className="w-4 h-4 mr-2" />
                      {t('detail.actions.sendReceipt', { defaultValue: 'Enviar ticket digital' })}
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md">
                    <DialogHeader>
                      <DialogTitle className="flex items-center space-x-2">
                        <Mail className="h-5 w-5 text-primary" />
                        <span>{t('detail.actions.sendReceipt')}</span>
                      </DialogTitle>
                    </DialogHeader>
                    <div className="mt-4 space-y-4">
                      <div className="grid gap-2">
                        <Label htmlFor="email">
                          {t('detail.email.recipientLabel', { defaultValue: 'Correo electrónico del destinatario' })}
                        </Label>
                        <CorreoDelTicket
                          id="email"
                          malo={false}
                          aSuCorreo={deCorreoOculto && nombre(deCorreoOculto)}
                          placeholder={t('detail.email.placeholder', { defaultValue: 'correo@ejemplo.com' })}
                          value={recipientEmail}
                          onChange={e => setRecipientEmail(e.target.value)}
                        />
                      </div>
                      <div className="flex space-x-2">
                        <Button variant="outline" onClick={() => setEmailDialogOpen(false)} className="flex-1">
                          {t('common:cancel')}
                        </Button>
                        <Button
                          disabled={!(recipientEmail || deCorreoOculto) || sendReceiptMutation.isPending}
                          onClick={() =>
                            sendReceiptMutation.mutate(recipientEmail ? { recipientEmail } : { recipientCustomerId: deCorreoOculto.id })
                          }
                          className="flex-1"
                        >
                          {t('detail.email.send')}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>

            {/* Sidebar (35% - sticky) */}
            <div className="lg:sticky lg:top-6 lg:self-start space-y-6">
              {/* Status */}
              <Card className="border-border">
                <CardHeader>
                  <CardTitle className="text-lg font-medium">{t('detail.sidebar.status')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center gap-3">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-full ${paymentStatusConfig?.bg}`}>
                      <StatusIcon className={`h-5 w-5 ${paymentStatusConfig?.color}`} />
                    </div>
                    <div>
                      <p className="font-medium text-foreground">{t(`statuses.${payment?.status?.toLowerCase()}`)}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('detail.sidebar.lastUpdate')}: {formatDateShort(payment?.updatedAt, locale, venueTimezone)}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Customer Review - Only show if review exists */}
              {payment?.review && (
                <Card className="border-border bg-gradient-to-br from-yellow-50/50 to-amber-50/50 dark:from-yellow-900/10 dark:to-amber-900/10">
                  <CardHeader>
                    <CardTitle className="text-lg font-medium flex items-center gap-2">
                      <Star className="h-5 w-5 text-yellow-500 fill-yellow-500" />
                      {t('detail.review.title')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {/* Overall Rating */}
                    <div className="flex items-center gap-2">
                      <div className="flex">
                        {[1, 2, 3, 4, 5].map(star => (
                          <Star
                            key={star}
                            className={`h-5 w-5 ${
                              star <= (payment.review.overallRating || 0) ? 'text-yellow-500 fill-yellow-500' : 'text-muted-foreground'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-lg font-bold">{payment.review.overallRating?.toFixed(1)}</span>
                    </div>

                    {/* Individual Ratings */}
                    {(payment.review.foodRating || payment.review.serviceRating || payment.review.ambienceRating) && (
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        {payment.review.foodRating && (
                          <div className="text-center">
                            <p className="text-muted-foreground">{t('detail.review.food')}</p>
                            <p className="font-medium">{payment.review.foodRating}</p>
                          </div>
                        )}
                        {payment.review.serviceRating && (
                          <div className="text-center">
                            <p className="text-muted-foreground">{t('detail.review.service')}</p>
                            <p className="font-medium">{payment.review.serviceRating}</p>
                          </div>
                        )}
                        {payment.review.ambienceRating && (
                          <div className="text-center">
                            <p className="text-muted-foreground">{t('detail.review.ambience')}</p>
                            <p className="font-medium">{payment.review.ambienceRating}</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Comment */}
                    {payment.review.comment && (
                      <div className="pt-2 border-t border-border">
                        <p className="text-sm italic text-muted-foreground">"{payment.review.comment}"</p>
                      </div>
                    )}

                    <p className="text-xs text-muted-foreground">{formatDateShort(payment.review.createdAt, locale, venueTimezone)}</p>
                  </CardContent>
                </Card>
              )}

              {/* Settlement Status */}
              {payment?.transactions?.[0] && (
                <Card className="border-border">
                  <CardHeader>
                    <CardTitle className="text-lg font-medium flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-muted-foreground" />
                      {t('detail.settlement.title')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('detail.settlement.status')}:</span>
                      <Badge
                        variant="outline"
                        className={
                          payment.transactions[0].status === 'SETTLED'
                            ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 border-transparent'
                            : payment.transactions[0].status === 'PENDING'
                            ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-400 border-transparent'
                            : 'bg-muted text-muted-foreground border-transparent'
                        }
                      >
                        {t(`detail.settlement.${payment.transactions[0].status?.toLowerCase()}`, {
                          defaultValue: payment.transactions[0].status,
                        })}
                      </Badge>
                    </div>
                    {payment.transactions[0].estimatedSettlementDate && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{t('detail.settlement.estimatedDate')}:</span>
                        <span>{formatDateShort(payment.transactions[0].estimatedSettlementDate, locale, venueTimezone)}</span>
                      </div>
                    )}
                    {payment.transactions[0].settledAt && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{t('detail.settlement.actualDate')}:</span>
                        <span>{formatDateShort(payment.transactions[0].settledAt, locale, venueTimezone)}</span>
                      </div>
                    )}
                    {payment.transactions[0].settlementId && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{t('detail.settlement.settlementId')}:</span>
                        <span className="font-mono text-xs">{payment.transactions[0].settlementId.slice(0, 8)}...</span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Financial Summary - Complete breakdown */}
              <Card className={isEditing ? 'border-2 border-amber-400/50' : 'border-border'}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg font-medium">{t('detail.sidebar.financialSummary')}</CardTitle>
                    {isEditing && (
                      <Badge className="bg-gradient-to-r from-amber-400 to-pink-500 text-primary-foreground border-0 text-xs">
                        {t('common:superadmin.edit.editMode', { defaultValue: 'Edit' })}
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {/* Subtotal from order */}
                  {payment?.order?.subtotal !== undefined && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t('detail.summary.subtotal')}</span>
                      <span className="font-medium">{Currency(payment.order.subtotal)}</span>
                    </div>
                  )}
                  {/* Taxes from order */}
                  {payment?.order?.taxAmount !== undefined && payment.order.taxAmount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t('detail.summary.taxes')}</span>
                      <span className="font-medium">{Currency(payment.order.taxAmount)}</span>
                    </div>
                  )}
                  {/* Tip */}
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t('detail.summary.tip')}</span>
                    {isEditing ? (
                      <Input
                        type="number"
                        step="0.01"
                        className="w-28 h-7 text-right text-sm font-medium border-amber-400/50"
                        value={editedValues.tipAmount}
                        onChange={e => setEditedValues(prev => ({ ...prev, tipAmount: parseFloat(e.target.value) || 0 }))}
                      />
                    ) : (
                      <span className="font-medium">
                        {Currency(payment?.tipAmount || 0)}
                        {payment?.amount > 0 && (
                          <span className="text-xs text-muted-foreground ml-1">
                            ({calculateTipPercentage(payment?.tipAmount || 0, payment?.amount || 0)}%)
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  <Separator />
                  {/* Total Charged */}
                  <div className="flex justify-between pt-2">
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground">{t('detail.summary.totalCharged')}</span>
                      {payment?.type === PaymentRecordType.REFUND && (
                        <span className="text-xs text-red-500 dark:text-red-400 flex items-center gap-1 mt-0.5">
                          <RotateCcw className="h-3 w-3" />
                          {t('types.refund')}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-bold text-lg ${
                        payment?.type === PaymentRecordType.REFUND ? 'text-red-600 dark:text-red-400' : 'text-foreground'
                      }`}
                    >
                      {(() => {
                        const baseAmount = isEditing ? editedValues.amount : payment?.amount ? Number(payment.amount) : 0
                        const tipAmount = isEditing ? editedValues.tipAmount : payment?.tipAmount ? Number(payment.tipAmount) : 0
                        const total = baseAmount + tipAmount
                        const isRefund = payment?.type === PaymentRecordType.REFUND
                        return `${isRefund ? '−' : ''}${Currency(Math.abs(total))}`
                      })()}
                    </span>
                  </div>
                  {/* Transaction Fee - if available */}
                  {payment?.transactions?.[0]?.feeAmount !== undefined && payment.transactions[0].feeAmount > 0 && (
                    <>
                      <div className="flex justify-between text-sm text-muted-foreground">
                        <span>{t('detail.summary.transactionFee')}</span>
                        <span>-{Currency(Math.abs(payment.transactions[0].feeAmount))}</span>
                      </div>
                      <Separator />
                      <div className="flex justify-between pt-2">
                        <span
                          className={`font-medium ${
                            payment?.type === PaymentRecordType.REFUND
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-green-600 dark:text-green-400'
                          }`}
                        >
                          {t('detail.summary.netAmount')}
                        </span>
                        <span
                          className={`font-bold ${
                            payment?.type === PaymentRecordType.REFUND
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-green-600 dark:text-green-400'
                          }`}
                        >
                          {payment?.type === PaymentRecordType.REFUND ? '−' : ''}
                          {Currency(Math.abs(payment.transactions[0].netAmount || 0))}
                        </span>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Info Card - Enhanced */}
              <Card className="border-border">
                <CardHeader>
                  <CardTitle className="text-lg font-medium flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-muted-foreground" />
                    {t('detail.sidebar.info')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {getTableInfo(payment) && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('detail.sidebar.table')}:</span>
                      <span>{getTableInfo(payment)}</span>
                    </div>
                  )}
                  {/* Processed By */}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('detail.sidebar.waiter')}:</span>
                    <span>{payment?.processedBy ? `${payment.processedBy.firstName} ${payment.processedBy.lastName}` : 'N/A'}</span>
                  </div>
                  {/* Served By - if different from processedBy */}
                  {payment?.order?.servedBy && payment.order.servedBy.id !== payment?.processedBy?.id && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('detail.sidebar.servedBy')}:</span>
                      <span>{`${payment.order.servedBy.firstName} ${payment.order.servedBy.lastName}`}</span>
                    </div>
                  )}
                  {/* Source */}
                  {payment?.source && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t('detail.sidebar.source')}:</span>
                      <span>{t(`sources.${payment.source}`, { defaultValue: payment.source })}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('detail.sidebar.receipts')}:</span>
                    <span>{receipts?.length || 0}</span>
                  </div>
                  {payment?.order?.orderNumber && payment?.order?.id && venue?.slug && (
                    <>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">{t('detail.sidebar.order')}:</span>
                        <Link
                          to={`${fullBasePath}/orders/${payment.order.id}`}
                          className="font-mono text-xs text-primary hover:underline flex items-center gap-1 transition-colors"
                        >
                          {formatOrderNumber(payment.order.orderNumber)}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                      <div className="pt-3 mt-1 border-t border-border/50">
                        <Link to={`${fullBasePath}/orders/${payment.order.id}`}>
                          <Button variant="outline" size="sm" className="w-full gap-2">
                            <ShoppingBag className="h-4 w-4" />
                            {t('detail.sidebar.viewOrder', { defaultValue: 'Ver Orden' })}
                            <ArrowRight className="h-3 w-3 ml-auto" />
                          </Button>
                        </Link>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Edit Controls (when editing) */}
              {isEditing && (
                <Card className="border-amber-400/50 bg-gradient-to-r from-amber-500/5 to-pink-500/5">
                  <CardHeader>
                    <CardTitle className="text-lg font-medium bg-gradient-to-r from-amber-500 to-pink-500 bg-clip-text text-transparent">
                      {t('detail.sidebar.editMode', { defaultValue: 'Edit Mode' })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">{t('detail.overview.method')}</Label>
                      <Select
                        value={editedValues.method}
                        onValueChange={(value: PaymentMethod) => setEditedValues(prev => ({ ...prev, method: value }))}
                      >
                        <SelectTrigger className="h-9 border-amber-400/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={PaymentMethod.CASH}>{t('methods.cash')}</SelectItem>
                          <SelectItem value={PaymentMethod.CREDIT_CARD}>{t('methods.creditCard')}</SelectItem>
                          <SelectItem value={PaymentMethod.DEBIT_CARD}>{t('methods.debitCard')}</SelectItem>
                          <SelectItem value={PaymentMethod.DIGITAL_WALLET}>{t('methods.digitalWallet')}</SelectItem>
                          <SelectItem value={PaymentMethod.BANK_TRANSFER}>{t('methods.bankTransfer')}</SelectItem>
                          <SelectItem value={PaymentMethod.OTHER}>{t('methods.other')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">{t('columns.status')}</Label>
                      <Select
                        value={editedValues.status}
                        onValueChange={(value: PaymentStatus) => setEditedValues(prev => ({ ...prev, status: value }))}
                      >
                        <SelectTrigger className="h-9 border-amber-400/50">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={PaymentStatus.PENDING}>{t('statuses.pending')}</SelectItem>
                          <SelectItem value={PaymentStatus.PARTIAL}>{t('statuses.partial')}</SelectItem>
                          <SelectItem value={PaymentStatus.PAID}>{t('statuses.paid')}</SelectItem>
                          <SelectItem value={PaymentStatus.REFUNDED}>{t('statuses.refunded')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-border mt-12">
          <div className="max-w-[1400px] mx-auto px-6 py-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('detail.footer.paymentId', { id: payment?.id })}</span>
              <span>
                {t('detail.footer.generated', {
                  date: DateTime.now().setZone(venueTimezone).setLocale(locale).toLocaleString(DateTime.DATETIME_MED),
                })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Receipt Details Dialog */}
      <Dialog open={receiptDetailOpen} onOpenChange={setReceiptDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center space-x-2">
              <Receipt className="h-5 w-5 text-primary" />
              <span>{t('detail.receiptsDialog.title')}</span>
            </DialogTitle>
          </DialogHeader>
          {selectedReceiptForDetail && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-sm font-medium text-muted-foreground">{t('detail.receiptsDialog.receiptNumber')}</Label>
                  <p className="font-mono text-sm p-2 bg-muted rounded">
                    #{selectedReceiptForDetail.accessKey?.slice(-4).toUpperCase() || 'N/A'}
                  </p>
                </div>
                <div>
                  <Label className="text-sm font-medium text-muted-foreground">{t('detail.receiptsDialog.status')}</Label>
                  <div className="p-2">
                    <Badge variant="secondary">{selectedReceiptForDetail.status}</Badge>
                  </div>
                </div>
                <div>
                  <Label className="text-sm font-medium text-muted-foreground">{t('detail.receiptsDialog.recipient')}</Label>
                  <p className="text-sm p-2 bg-muted rounded">
                    {selectedReceiptForDetail.recipientEmail ||
                      (selectedReceiptForDetail.contactoOculto && <DatoOculto de={selectedReceiptForDetail} />) ||
                      t('detail.receipts.noRecipient')}
                  </p>
                </div>
                <div>
                  <Label className="text-sm font-medium text-muted-foreground">{t('detail.receiptsDialog.createdDate')}</Label>
                  <p className="text-sm p-2 bg-muted rounded">{formatReceiptDate(selectedReceiptForDetail.createdAt)}</p>
                </div>
              </div>

              <div className="border-t pt-4">
                <Label className="text-sm font-medium text-muted-foreground">{t('detail.receiptsDialog.publicLink')}</Label>
                <div className="flex space-x-2 mt-2">
                  <input
                    readOnly
                    value={ReceiptUrls.public(selectedReceiptForDetail.accessKey)}
                    className="flex-1 p-2 text-xs font-mono bg-muted rounded border"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      copyToClipboard(
                        ReceiptUrls.public(selectedReceiptForDetail.accessKey),
                        t('detail.receiptsDialog.receiptLink'),
                        toast,
                        t,
                      )
                    }
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="flex space-x-2 pt-4">
                <Button variant="outline" onClick={() => setReceiptDetailOpen(false)} className="flex-1">
                  {t('common:close')}
                </Button>
                <Button
                  onClick={() => {
                    const publicUrl = ReceiptUrls.public(selectedReceiptForDetail.accessKey)
                    window.open(publicUrl, '_blank')
                  }}
                  className="flex-1"
                >
                  <ExternalLink className="w-4 h-4 mr-2" />
                  {t('detail.receiptsDialog.viewFull')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  )
}
