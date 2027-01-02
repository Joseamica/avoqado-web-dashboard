/**
 * Slim Square-style body for the payment drawer.
 *
 * Lives next to Payments.tsx as a plain sub-component (not a route).
 * Rendered inside the <Sheet> that Payments.tsx mounts when the URL matches
 * /payments/:paymentId.
 */

import api from '@/api'
import { CardRefundNotices } from './components/CardRefundNotices'
import { CorreoDelTicket } from './components/CorreoDelTicket'
import { EncargoDelCobro } from './components/EncargoDelCobro'
import { ExchangeLinksCard } from './components/ExchangeLinksCard'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo, falloDeCarga } from '@/lib/falloDeCarga'
import { Badge } from '@/components/ui/badge'
import { useContacto } from '@/components/ContactoOculto'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RECEIPT_PATHS } from '@/constants/receipt'
import { accessQueryKey } from '@/hooks/access-query-key'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { aCentavos, Currency } from '@/utils/currency'
import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MoreHorizontal, Send } from 'lucide-react'
import { DateTime } from 'luxon'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { aBancos, diceSuComision } from './aBancos'
import { AddCustomerSheet, Customer, CustomerFormSheet } from './CustomerSheets'
import { casoDelReembolso } from './casoDelReembolso'
import { IssueRefundSheet } from './IssueRefundSheet'
import { RefundCreditNotePanel } from './RefundCreditNotePanel'
import { refundableItemsFromOrder } from './refundAmount'
import { correoValido } from '@/pages/GiftCards/giftCardText'
import { useEstadoDelPaquete } from '@/pages/Order/paqueteDelFolio'
import type { PaymentCardRefund } from '@/services/payment.service'
import { fallo } from './paymentSummary'
import { cadaCuantoReleer, releerElCobro } from './reembolsoALaTarjeta'
import { restanteTotal, saldosPorDevolver } from './refundTip'
import { etiquetaDeMetodo } from './etiquetaDeMetodo'
import { nombreDeMarca } from '@/lib/nombreDeMarca'
import { juntarExtrasRepetidos, nombreConVeces } from '@/lib/juntarExtrasRepetidos'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { conSigno, redondeoDe } from '@/lib/redondeoDeEfectivo'
import { totalesDelPedido } from '@/lib/pedidoDeApp'
import { fechaEnSuIdioma } from '@/utils/i18n-locale'

interface PaymentDrawerContentProps {
  paymentId: string
  onClose: () => void
  venueTimezone: string
}

export function PaymentDrawerContent({ paymentId, onClose, venueTimezone }: PaymentDrawerContentProps) {
  const { t, i18n } = useTranslation('payment')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const { venueId, venue, fullBasePath } = useCurrentVenue()
  const { can, isLoading: permisosCargando } = useAccess()
  const queryClient = useQueryClient()

  const [email, setEmail] = useState('')
  const { nombre } = useContacto()
  const [correoMalo, setCorreoMalo] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)

  // Customer flow state
  const [addCustomerOpen, setAddCustomerOpen] = useState(false)
  const [customerFormOpen, setCustomerFormOpen] = useState(false)
  const [customerFormInitial, setCustomerFormInitial] = useState<Customer | null>(null)
  // D34: el SERVIDOR rechazó quitar el cliente en ESTA ficha abierta: el botón no vuelve hasta cerrarla. Al reabrirla manda lo
  // último que leyó el panel (el pago y los permisos se releen al fallar).
  // ponytail: si esa relectura tampoco llegó, al reabrir se ofrece otra vez y el SERVIDOR lo vuelve a rechazar con su mensaje.
  const [rechazoAlQuitar, setRechazoAlQuitar] = useState<string | null>(null)
  // Cada apertura de la ficha es una vuelta nueva: un rechazo que llega tarde de la ficha anterior no se le pega a ésta.
  const vueltaDeLaFicha = useRef(0)
  // Al abrir la ficha se releen el pago y los permisos (si otra caja ya cobró o le cambiaron el permiso, se ve aquí); mientras
  // llegan, ni botón ni razón.
  const permisosReleyendo = useIsFetching({ queryKey: accessQueryKey(venueId) }) > 0
  const abrirFichaDelCliente = (cliente: Customer) => {
    vueltaDeLaFicha.current += 1
    setRechazoAlQuitar(null)
    queryClient.invalidateQueries({ queryKey: accessQueryKey(venueId) })
    queryClient.invalidateQueries({ queryKey: ['payment', paymentId] })
    setCustomerFormInitial(cliente)
    setCustomerFormOpen(true)
  }

  // Refund flow state
  const [refundOpen, setRefundOpen] = useState(false)

  const paymentQuery = useQuery({
    queryKey: ['payment', paymentId],
    queryFn: async () => (await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}`)).data,
    enabled: !!paymentId && !!venueId,
    refetchInterval: q => cadaCuantoReleer(q.state.data?.cardRefund?.refunds),
  })
  const { data: payment, isLoading } = paymentQuery

  const { data: receipts = [] } = useQuery<any[]>({
    queryKey: ['receipts', paymentId],
    queryFn: async () => {
      try {
        const res = await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/receipts`)
        return Array.isArray(res.data) ? res.data : []
      } catch (err: any) {
        if (err.response?.status === 404) return []
        throw err
      }
    },
    enabled: !!paymentId && !!venueId,
  })

  const refundsQuery = useQuery<{ refunds: any[]; devolucionesDelFolio?: string[] }>({
    queryKey: ['refunds', paymentId],
    queryFn: async () => {
      const res = await api.get(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/refunds`, {
        // La primera vez, y al reintentar tras un fallo, se espera más: una lista lenta que sí llega no se tira dos veces.
        timeout: queryClient.getQueryState(['refunds', paymentId])?.status === 'success' ? 30_000 : 60_000,
      })
      return { refunds: res.data?.data ?? [], devolucionesDelFolio: res.data?.devolucionesDelFolio }
    },
    // hz:801a9cf9:D2: mientras se lee, «Emitir reembolso» espera; con la red muda no puede esperar para siempre. Al vencer no se repite
    // sola: el botón se prende con lo ya leído y sale «Reintentar».
    retry: (veces, error) => veces < 3 && (error as { code?: string }).code !== 'ECONNABORTED',
    enabled: !!paymentId && !!venueId,
  })
  const refunds = refundsQuery.data?.refunds ?? []
  // Sin leer los reembolsos, «lo que queda» saldría igual al total: no se ofrece reembolsar.
  const reembolsosSinLeer = refundsQuery.data === undefined

  // hz:866db0a4:D5: con un reembolso en camino a la tarjeta no se ofrece otro. Cuando termina, sus reembolsos y la lista de Pagos cambian.
  const cardRefund: PaymentCardRefund | undefined = payment?.cardRefund
  const reembolsoEnCamino = cadaCuantoReleer(cardRefund?.refunds) !== false
  const ibaEnCamino = useRef(false)
  useEffect(() => {
    if (ibaEnCamino.current && !reembolsoEnCamino && venueId) void releerElCobro(queryClient, venueId, paymentId)
    ibaEnCamino.current = reembolsoEnCamino
  }, [reembolsoEnCamino, queryClient, venueId, paymentId])

  const orderIdForCustomer: string | undefined = payment?.order?.id

  const linkCustomerMutation = useMutation({
    mutationFn: async (customerId: string | null) => {
      if (!orderIdForCustomer) throw new Error('Este pago no está asociado a una venta')
      const res = await api.put(`/api/v1/dashboard/venues/${venueId}/orders/${orderIdForCustomer}`, { customerId })
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payment', paymentId] })
    },
    onError: (err: any) => {
      // Lo que el pago dice (cliente y `customerUnlink`) pudo cambiar: se relee.
      queryClient.invalidateQueries({ queryKey: ['payment', paymentId] })
      toast({
        title: t('customer.linkError', { defaultValue: 'No se pudo asociar al cliente' }),
        description: err?.response?.data?.message || err?.message,
        variant: 'destructive',
      })
    },
  })

  // Doble toque o doble Enter: `isPending` llega tarde y al cliente le llegaban dos correos iguales (hz:828283a6:D5).
  const enviarUnaVez = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const sendReceiptMutation = useMutation({
    mutationFn: async (destino: { recipientEmail: string } | { recipientCustomerId: string }) => {
      const res = await api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/send-receipt`, destino)
      return res.data
    },
    onSuccess: () => {
      toast({
        title: t('detail.toast.receiptSentTitle', { defaultValue: 'Ticket enviado' }),
        description: t('detail.toast.receiptSentDesc', { email, defaultValue: `Enviado a ${email}` }),
      })
      setEmail('')
      setSendOpen(false)
    },
    onError: () => {
      toast({
        title: t('detail.toast.receiptErrorTitle', { defaultValue: 'No se pudo enviar el ticket' }),
        variant: 'destructive',
      })
    },
  })

  // hz:433063d4:D18: en una venta con paquete, «por importe» topa en lo que se puede devolver sin «Devolver paquete» (lo dice el folio).
  // Sin renglón de paquete la ruta no se pregunta (orden vacía = apagado).
  const hayPaquete = (payment?.order?.items ?? []).some((i: any) => i.creditPackId)
  const folioQuery = useEstadoDelPaquete(venueId, hayPaquete ? (payment?.order?.id ?? '') : '')
  const folioDelPaquete = folioQuery.data
  // Mientras el tope del paquete se lee (o si no se pudo), «por importe» no enseña un máximo que no es.
  // Una relectura (tras un aviso) también cuenta como «leyendo», y si falla, «fallo»: nunca el tope viejo. Un 403 (sin orders:read) es «no hay
  // tope conocido»: el máximo de siempre (el servidor lo guarda), sin error.
  const folioSinPermiso = (folioQuery.error as { response?: { status?: number } } | null)?.response?.status === 403
  // El máximo se arma con el folio Y con los saldos del pago y de sus reembolsos: los tres cuentan (sólo en una venta con paquete).
  const lecturas = [paymentQuery, refundsQuery, ...(folioSinPermiso ? [] : [folioQuery])]
  const topeSinLeer: 'cargando' | 'fallo' | undefined = !hayPaquete
    ? undefined
    : lecturas.some(q => q.isFetching)
      ? 'cargando'
      : lecturas.some(q => q.isError)
        ? 'fallo'
        : folioSinPermiso || folioDelPaquete
          ? undefined
          : 'cargando'

  if (!payment && !isLoading && falloDeCarga(paymentQuery)) {
    return (
      <div className="p-6">
        {detalleNoCargo(paymentQuery) ? (
          <AvisoDeCarga query={paymentQuery} hayDatos={false} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('detail.notFound')}</p>
        )}
      </div>
    )
  }

  if (isLoading || !payment) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    )
  }

  const amount = Number(payment.amount) || 0
  const tip = Number(payment.tipAmount) || 0
  const total = amount + tip
  // Redondeo de efectivo (27-nov): fuera de la venta. Se enseña aparte con el efectivo que entró; el reembolso sigue sobre `total`.
  const redondeo = payment.type === 'REFUND' ? 0 : redondeoDe(payment.cashRoundingAmount)
  const alBanco = aCentavos(aBancos(payment)) || 0 // «|| 0» quita el −0, que se pinta «-$0.00»
  const esReembolso = payment.type === 'REFUND'
  const pagoFallido = fallo(payment)
  const comision = aCentavos(alBanco - total) || 0
  // Los textos siguen al signo: si la comisión pasa del cobro ($4 con cuota fija de $4), el dinero va al revés. En $0 manda el tipo.
  const llegaAlBanco = alBanco > 0 || (alBanco === 0 && !esReembolso)
  const comisionDevuelta = comision > 0 || (comision === 0 && esReembolso)
  const methodLabel = formatMethod(payment.method, t, payment.tenderSystemKind)
  const createdAt = DateTime.fromISO(payment.createdAt, { zone: 'utc' }).setZone(venueTimezone)
  const dateShort = fechaEnSuIdioma(createdAt, i18n?.language, "d 'de' LLL. yyyy HH:mm", 'LLL d, yyyy HH:mm')

  const orderItems = payment.order?.items ?? []
  // Order-level cortesía detection: TPV applies 100% discount at order level (not per-item),
  // so OrderItem.total stays at original price — the signal is order.discountAmount > 0 && order.total === 0.
  const orderDiscountAmount = Number(payment.order?.discountAmount) || 0
  const orderTotalAmount = Number(payment.order?.total) || 0
  const isOrderFullyComped = orderDiscountAmount > 0 && orderTotalAmount === 0
  const items: DrawerLineItem[] =
    orderItems.length > 0
      ? orderItems.map((item: any) => {
          const unitPrice = Number(item.unitPrice) || 0
          const lineTotal = Number(item.total) || 0
          return {
            name: item.productName || item.product?.name || t('detail.customAmount', { defaultValue: 'Importe personalizado' }),
            quantity: item.quantity || 1,
            unitPrice,
            total: lineTotal,
            isCustom: !item.productId,
            isCourtesy: isOrderFullyComped || (unitPrice > 0 && lineTotal === 0),
            modifiers: (item.modifiers || []).map((m: any) => ({
              name: m.name ?? m.modifier?.name ?? '-',
              price: Number(m.price ?? m.modifier?.price ?? 0),
            })),
          }
        })
      : pagoFallido
        ? [] // sin productos sólo diría otra vez su importe
        : [
            {
              name: t('detail.customAmount', { defaultValue: 'Importe personalizado' }),
              quantity: 1,
              unitPrice: amount,
              total: amount,
              isCustom: true,
              isCourtesy: false,
              modifiers: [],
            },
          ]

  const staffName = payment.processedBy
    ? `${payment.processedBy.firstName ?? ''} ${payment.processedBy.lastName ?? ''}`.trim()
    : t('detail.noStaff', { defaultValue: 'Empleado sin seguimiento' })

  const deviceName = payment.device?.name ?? t('detail.noDevice', { defaultValue: 'Sin dispositivo' })
  const sourceLabel = t(`sources.${payment.source}`, { defaultValue: payment.source ?? '-' })
  const primaryReceipt = receipts[0]
  const receiptLabel = primaryReceipt?.accessKey?.slice(-4)

  // Merchant account — `displayName` or `externalMerchantId` for cards,
  // `null` for cash / non-card methods (backend never attaches a merchant
  // account to them), so fall back to a dash instead of showing "N/A".
  const merchantAccount = payment.merchantAccount
  const merchantAccountLabel = merchantAccount ? merchantAccount.displayName || merchantAccount.externalMerchantId || '-' : '-'
  const merchantAccountBank = merchantAccount?.bankName || null

  // Method label + card detail suffix (e.g. "Tarjeta de crédito · VISA 4242").
  // Keeps the top metadata row compact while still surfacing the identifying
  // digits an operator needs to match a physical receipt.
  const cardBrand = payment.cardBrand || payment.processorData?.cardBrand || null
  const last4Raw = payment.last4 || payment.processorData?.last4 || payment.processorData?.maskedPan || ''
  const last4Digits = last4Raw ? String(last4Raw).replace(/\D/g, '').slice(-4) : ''
  const methodSuffix = [nombreDeMarca(cardBrand, t), last4Digits].filter(Boolean).join(' ')
  const meses = payment.processorData?.installments
  const methodDisplay = [methodLabel, methodSuffix, meses > 1 && t('receipt.labels.installments', { meses })].filter(Boolean).join(' · ')

  // Refund calculations
  // Los topes cuentan igual que `issueRefund` (sólo COMPLETED; el máximo entre las filas y el acumulado histórico del
  // cobro, en centavos): un FAILED no bloquea el reintento y un acumulado sin filas no ofrece de más.
  const remainingRefundable = restanteTotal(total, refunds, payment.processorData)
  // Venta y propina que quedan por separado, topadas con ese total: alimentan la casilla «Incluir propina» del
  // reembolso por artículos.
  const saldos = saldosPorDevolver(amount, tip, refunds, remainingRefundable)
  const isFullyRefunded = remainingRefundable <= 0 && total > 0

  const linkedCustomer: Customer | null = payment.order?.customer ?? null
  const linkedCustomerName = linkedCustomer ? nombre(linkedCustomer) || '—' : null
  // Sin ver su correo se manda la ficha y el SERVIDOR pone el correo; uno escrito a mano gana (hz:e255fb63:D1).
  const deCorreoOculto = linkedCustomer?.contactoOculto?.correo ? linkedCustomer : null
  const canAttachCustomer = !!orderIdForCustomer
  // D34: «Eliminar de la transacción» sólo con el «sí» del SERVIDOR (`customerUnlink`, la misma regla que su PUT) y el permiso de
  // editar órdenes. Sin el «sí» (venta cobrada o cancelada, o un SERVIDOR que no manda el campo) no se ofrece; va la razón si la hay.
  const customerUnlink: CustomerUnlink | undefined = payment.customerUnlink
  const rechazoVigente = rechazoAlQuitar
  const datosAlDia = !permisosCargando && !permisosReleyendo && !paymentQuery.isFetching
  const puedeQuitarCliente = customerUnlink?.allowed === true && datosAlDia && can('orders:update') && !rechazoVigente
  const motivoParaNoQuitar =
    rechazoVigente ??
    (customerUnlink?.allowed === false
      ? motivoDelServidor(customerUnlink, t)
      : can('orders:update') || !datosAlDia
        ? null
        : t('customer.unlinkBlocked.permission'))

  return (
    <div className="flex flex-col h-full">
      {/* Sticky header: Enviar recibo + 3-dots */}
      <div className="sticky top-0 z-10 flex items-center gap-3 px-6 py-4 bg-background border-b border-border/60">
        <Popover open={sendOpen} onOpenChange={setSendOpen}>
          <PopoverTrigger asChild>
            <Button variant="secondary" className="rounded-full px-6 flex-1 h-10 gap-2" disabled={pagoFallido}>
              <Send className="h-4 w-4" />
              {t('detail.actions.sendReceipt', { defaultValue: 'Enviar ticket' })}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80" align="start">
            <form
              className="space-y-3"
              noValidate
              onSubmit={e => {
                e.preventDefault()
                const suFicha = email.trim() ? null : deCorreoOculto
                if (!suFicha && !correoValido(email)) return setCorreoMalo(true)
                const destino = suFicha ? { recipientCustomerId: suFicha.id } : { recipientEmail: email.trim() }
                // El error ya lo avisa `onError`.
                enviarUnaVez(() => sendReceiptMutation.mutateAsync(destino)).catch(() => undefined)
              }}
            >
              <Label htmlFor="email">{t('detail.fields.email', { defaultValue: 'Correo electrónico' })}</Label>
              <CorreoDelTicket
                id="email"
                placeholder="cliente@ejemplo.com"
                value={email}
                onChange={e => {
                  setEmail(e.target.value)
                  setCorreoMalo(false)
                }}
                malo={correoMalo}
                aSuCorreo={deCorreoOculto && linkedCustomerName}
                readOnly={sendReceiptMutation.isPending}
                autoFocus
              />
              <Button type="submit" className="w-full" disabled={!(email || deCorreoOculto) || sendReceiptMutation.isPending}>
                {sendReceiptMutation.isPending
                  ? tCommon('sending', { defaultValue: 'Enviando...' })
                  : tCommon('send', { defaultValue: 'Enviar' })}
              </Button>
            </form>
          </PopoverContent>
        </Popover>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="icon" className="rounded-full h-10 w-10">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/* Lo mismo que pide la ruta del SERVIDOR (una venta de la máquina de efectivo se devuelve con billetes de la caja): sin ese
                permiso, la ventana se llenaba para acabar en un 403 (hz:866db0a4:D7). */}
            {!payment.workOrder && can(payment.cashMachineRef ? 'payments:refund-to-cash' : 'payments:refund') && (
              <DropdownMenuItem
                disabled={
                  pagoFallido ||
                  reembolsosSinLeer ||
                  isFullyRefunded ||
                  remainingRefundable <= 0 ||
                  reembolsoEnCamino ||
                  // La ventana se queda con los reembolsos que se ven al abrirla: nunca con los de antes de una relectura.
                  refundsQuery.isFetching
                }
                onClick={() => {
                  if (remainingRefundable <= 0) {
                    toast({ title: t('refund.nothingLeft', { defaultValue: 'Este pago ya fue reembolsado por completo' }) })
                    return
                  }
                  setRefundOpen(true)
                }}
              >
                {t('detail.actions.issueRefund', { defaultValue: 'Emitir reembolso' })}
              </DropdownMenuItem>
            )}
            {/* El abono de un encargo se devuelve en su ficha, que pregunta si vuelve a deberse. Quien no la puede abrir lee dónde es. */}
            {payment.workOrder &&
              (can('work-orders:read') ? (
                <DropdownMenuItem asChild>
                  <Link to={`${fullBasePath}/work-orders/${payment.workOrder.id}`}>{t('detail.actions.viewWorkOrder')}</Link>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem disabled>{t('detail.actions.refundInWorkOrder')}</DropdownMenuItem>
              ))}
            {linkedCustomer ? (
              <DropdownMenuItem onClick={() => abrirFichaDelCliente(linkedCustomer)}>
                {t('detail.actions.editCustomer', { defaultValue: 'Editar cliente' })}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onClick={() => {
                  if (!canAttachCustomer) {
                    toast({
                      title: t('customer.noOrder', {
                        defaultValue: 'Este pago no tiene venta asociada — no se puede agregar cliente',
                      }),
                    })
                    return
                  }
                  setAddCustomerOpen(true)
                }}
              >
                {t('detail.actions.addCustomer', { defaultValue: 'Añadir cliente' })}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => toast({ title: tCommon('comingSoon', { defaultValue: 'Próximamente' }) })}>
              {t('detail.actions.attachContract', { defaultValue: 'Adjuntar un contrato' })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
        <AvisoDeCarga query={paymentQuery} hayDatos />
        <AvisoDeCarga query={refundsQuery} hayDatos={!reembolsosSinLeer} />
        {cardRefund && (
          <CardRefundNotices
            venueId={venueId}
            paymentId={paymentId}
            refunds={cardRefund.refunds}
            puedeReembolsar={can('payments:refund')}
            puedeEnEfectivo={can('payments:refund-to-cash')}
            venueTimezone={venueTimezone}
          />
        )}
        {/* Refund cards (one per refund) — stacked above original payment */}
        {refunds.map(r => (
          <RefundCard
            key={r.id}
            refundId={r.id}
            fallido={fallo(r)}
            amount={Math.abs(Number(r.amount) || 0)}
            createdAt={r.createdAt}
            methodLabel={formatMethod(r.method, t, r.tenderSystemKind)}
            reason={(r.processorData as any)?.refundReason as string | undefined}
            grupo={(r.processorData as any)?.refundGroup as GrupoDelReembolso | undefined}
            paymentId={paymentId}
            basePath={fullBasePath}
            venueName={venue?.name ?? '-'}
            sourceLabel={sourceLabel}
            venueTimezone={venueTimezone}
            lang={i18n?.language}
            t={t}
          />
        ))}

        <ExchangeLinksCard orderId={payment.orderId ?? payment.order?.id} links={payment.exchange} />

        {/* Amount + meta card */}
        <div className="rounded-xl border border-border/60 bg-card p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-3xl font-semibold tracking-tight">
              {pagoFallido
                ? t(esReembolso ? 'detail.failed.refund' : 'detail.failed.payment', { amount: Currency(Math.abs(total)) })
                : payment.type === 'REFUND'
                  ? `${Currency(Math.abs(total))} ${t('detail.status.refunded', { defaultValue: 'Reembolsado' }).toLowerCase()}`
                  : // Con redondeo, el encabezado dice lo que entró en efectivo, igual que el renglón «Efectivo» de abajo.
                    `${Currency(total + redondeo)} ${t('detail.paid', { defaultValue: 'pagado' })}`}
            </h2>
            {pagoFallido && <p className="text-sm text-foreground">{t('detail.failed.notCounted')}</p>}
            <p className="text-sm text-muted-foreground">{dateShort}</p>
          </div>

          <div className="space-y-1.5 text-sm text-muted-foreground">
            <EncargoDelCobro de={payment} className="block" />
            <InfoLine
              label={pagoFallido ? t('detail.failed.venue') : t('detail.fields.chargedAt', { defaultValue: 'Cobrado en' })}
              value={venue?.name ?? '-'}
            />
            <InfoLine
              label={t('detail.fields.merchantAccount', { defaultValue: 'Cuenta comercial' })}
              value={merchantAccountBank ? `${merchantAccountLabel} · ${merchantAccountBank}` : merchantAccountLabel}
            />
            <InfoLine label={t('detail.fields.method', { defaultValue: 'Forma de pago' })} value={methodDisplay} />
            <InfoLine label={t('detail.fields.device', { defaultValue: 'Dispositivo' })} value={deviceName} />
            <InfoLine label={t('detail.fields.orderSource', { defaultValue: 'Fuente del pedido' })} value={sourceLabel} />
            <InfoLine label={t('detail.fields.attributedTo', { defaultValue: 'Venta atribuida a' })} value={staffName} />
            {linkedCustomerName && (
              <p>
                <span>{pagoFallido ? t('detail.failed.customer') : t('detail.fields.paidBy', { defaultValue: 'Pagado por' })}: </span>
                <button
                  type="button"
                  onClick={() => linkedCustomer && abrirFichaDelCliente(linkedCustomer)}
                  className="text-foreground underline underline-offset-2 hover:text-primary"
                >
                  {linkedCustomerName}
                </button>
              </p>
            )}
          </div>
          {/* F6 (Codex código r1, P2-2): abierto con el id de una DEVOLUCIÓN (el enlace de un pendiente en Facturas), no hay tarjetas de
              devoluciones de este pago: la nota de crédito de ESTE reembolso va aquí. */}
          {payment.type === 'REFUND' && !pagoFallido && <RefundCreditNotePanel refundId={payment.id} />}
        </div>

        {/* Line items card */}
        <div hidden={items.length === 0} className="rounded-xl bg-muted/30 p-2 space-y-1">
          {items.map((item, idx) => (
            <div key={idx} className="rounded-lg px-3 py-3 flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="secondary" className="font-medium shrink-0">
                    {item.quantity}x
                  </Badge>
                  <span className="font-medium text-foreground truncate">{item.name}</span>
                  {item.isCourtesy && (
                    <Badge variant="outline" className="shrink-0 border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                      {t('detail.items.courtesy', { defaultValue: 'Cortesía' })}
                    </Badge>
                  )}
                </div>
                {item.modifiers.length > 0 && (
                  <div className="mt-2 space-y-1 ml-9">
                    {juntarExtrasRepetidos(item.modifiers).map((m, mi) => (
                      <div key={mi} className="text-xs text-muted-foreground flex items-center gap-1">
                        <span>•</span>
                        <span>{nombreConVeces(m)}</span>
                        {m.price > 0 && <span className="text-foreground font-medium">(+{Currency(m.price)})</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-right whitespace-nowrap">
                {item.quantity > 1 && (
                  <span className="text-xs text-muted-foreground">
                    {Currency(item.unitPrice)} {t('detail.items.each', { defaultValue: 'c/u' })}
                  </span>
                )}
                {item.isCourtesy ? (
                  <div className="flex flex-col items-end">
                    <span className="text-xs text-muted-foreground line-through">{Currency(item.unitPrice * item.quantity)}</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">{Currency(0)}</span>
                  </div>
                ) : (
                  <span className="font-medium text-foreground">{Currency(item.total)}</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Totals card — pure money breakdown. Method and date live in the
         * meta card above so we don't repeat them here. Propina is always
         * visible (even $0.00) so the breakdown doesn't collapse for pagos
         * en efectivo sin propina.
         *
         * Subtotal/Descuento show GROSS + reduction when the linked Order
         * carries a discount; otherwise we fall back to `payment.amount` (the
         * net charged amount) so legacy fast-payments still render cleanly. */}
        {(() => {
          const grossSubtotal = Number(payment.order?.subtotal) || amount
          // hz:fe3173c2:D2: los cargos de un pedido de app (bolsa, envío propio) y su promoción, como en el detalle de la venta.
          const isAppOrder = payment.order ? totalesDelPedido(payment.order).isAppOrder : false
          // Una cortesía encima de un descuento en pesos se guarda sin tope (150 − 160 y total 0): como el recibo del SERVIDOR, no
          // descuenta más que el subtotal. No se topa en pedidos de app (la promoción puede comerse los cargos) ni en pagos manuales
          // (su descuento puede comerse el IVA capturado).
          const descuentoGuardado = Number(payment.order?.discountAmount) || 0
          const orderDiscount =
            isAppOrder || payment.order?.source === 'DASHBOARD_MANUAL'
              ? descuentoGuardado
              : Math.min(descuentoGuardado, Math.max(0, grossSubtotal))
          const showDiscountRow = orderDiscount > 0
          // Los cargos que cobró la app EN ESTE cobro son los que guardó al llegar el pedido (`deliveryFeeAmount`), el mismo dato que el
          // recibo; nunca los de la orden de hoy, que un ajuste o un retiro posteriores cambian (Codex r1 #2, r2 #1, r3 #1). Sólo si con
          // ellos los renglones suman ESTE cobro, sin retiros y nunca en una devolución; si no, como antes.
          const cargosDelCobro = Number(payment.order?.deliveryFeeAmount ?? 0)
          const deliveryFee =
            isAppOrder &&
            payment.type !== 'REFUND' &&
            !(payment.order?.items ?? []).some((i: { removedAt?: string | null }) => i.removedAt) &&
            cargosDelCobro > 0 &&
            Math.abs(grossSubtotal - orderDiscount + cargosDelCobro + tip - total) < 0.005
              ? cargosDelCobro
              : 0
          // hz:14c40593:D6: el cargo por servicio y el IVA cobrado aparte, sólo si con ellos los renglones suman ESTE cobro (puede ser una
          // PARTE de la venta). Con el IVA incluido en el precio ya cuadra sin él y no se pinta. Nunca en pedidos de app ni devoluciones.
          const cargoDeLaVenta = Number(payment.order?.serviceChargeAmount ?? 0)
          const ivaDeLaVenta = Number(payment.order?.taxAmount ?? 0)
          const suma = (extra: number) =>
            !isAppOrder && payment.type !== 'REFUND' && Math.abs(grossSubtotal - orderDiscount + extra + tip - total) < 0.005
          const conCargo = suma(cargoDeLaVenta)
          const conIva = !conCargo && suma(cargoDeLaVenta + ivaDeLaVenta)
          const serviceCharge = conCargo || conIva ? cargoDeLaVenta : 0
          const addedTax = conIva ? ivaDeLaVenta : 0
          const isFullyComped = !isAppOrder && showDiscountRow && Number(payment.order?.total ?? 0) === 0
          // hz:14c40593:D9: en un cobro en partes o en una devolución, el Subtotal y el Descuento son de la venta ENTERA y no suman ESTE
          // cobro: se enseña su importe y la liga a la venta, donde está el desglose completo.
          const soloElImporte =
            !!payment.order &&
            (payment.type === 'REFUND' ||
              // Un centavo no es «parte»: el SERVIDOR da por saldada esa venta.
              Math.abs(grossSubtotal - orderDiscount + deliveryFee + serviceCharge + addedTax + tip - total) >= 0.015)
          const totalDeLaVenta = payment.order ? totalesDelPedido(payment.order).total : 0
          // «Parte de» sólo si de verdad es menos que la venta; si la venta cambió después del cobro, se dice sólo cuánto es.
          const textoDeLaVenta =
            soloElImporte && totalDeLaVenta > 0
              ? t(
                  payment.type === 'REFUND'
                    ? 'detail.refundOfSale'
                    : total < totalDeLaVenta - 0.015
                      ? 'detail.partOfSale'
                      : 'detail.theSale',
                  { total: Currency(totalDeLaVenta) },
                )
              : null
          const ligaDeLaVenta =
            textoDeLaVenta &&
            (orderIdForCustomer && can('orders:read') ? (
              <Link
                to={`${fullBasePath}/orders/${orderIdForCustomer}`}
                className="block underline underline-offset-2 text-foreground hover:text-primary"
              >
                {textoDeLaVenta}
              </Link>
            ) : (
              <p className="text-muted-foreground">{textoDeLaVenta}</p>
            ))
          // Lo que falló no lleva desglose ni ticket, que dirían «Total» y «Total pagado»: su importe ya está arriba.
          if (pagoFallido)
            return ligaDeLaVenta && <div className="rounded-xl border border-border/60 bg-card p-6 text-sm">{ligaDeLaVenta}</div>
          const discountLabel = isAppOrder
            ? t('detail.appPromotion')
            : isFullyComped
              ? t('detail.courtesy', { defaultValue: 'Cortesía' })
              : t('detail.discount', { defaultValue: 'Descuento' })
          return (
            <div className="rounded-xl border border-border/60 bg-card p-6 space-y-3 text-sm">
              {soloElImporte ? (
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{t(payment.type === 'REFUND' ? 'detail.refundedAmount' : 'detail.thisPaymentAmount')}</span>
                  <span>{Currency(amount)}</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>{t('detail.subtotal', { defaultValue: 'Subtotal' })}</span>
                    <span>{Currency(grossSubtotal)}</span>
                  </div>
                  {showDiscountRow && (
                    <div
                      className={`flex items-center justify-between ${
                        isFullyComped ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
                      }`}
                    >
                      <span>{discountLabel}</span>
                      <span>−{Currency(orderDiscount)}</span>
                    </div>
                  )}
                  {deliveryFee > 0 && (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>{t('detail.deliveryFee')}</span>
                      <span>{Currency(deliveryFee)}</span>
                    </div>
                  )}
                  {serviceCharge > 0 && (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>{t('receipt.labels.serviceCharge')}</span>
                      <span>{Currency(serviceCharge)}</span>
                    </div>
                  )}
                  {addedTax > 0 && (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>{t('receipt.labels.addedTax')}</span>
                      <span>{Currency(addedTax)}</span>
                    </div>
                  )}
                </>
              )}
              <div className="flex items-center justify-between text-muted-foreground">
                <span>{t('detail.tip', { defaultValue: 'Propina' })}</span>
                <span>{Currency(tip)}</span>
              </div>
              <div className="flex items-center justify-between font-semibold text-base pt-2 border-t border-border/60">
                <span className="uppercase tracking-wide">{t('detail.total', { defaultValue: 'Total' })}</span>
                <span>{Currency(total)}</span>
              </div>
              {ligaDeLaVenta}
              {redondeo !== 0 && (
                <>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>{t('detail.cashRounding', { defaultValue: 'Redondeo de efectivo' })}</span>
                    <span>{conSigno(redondeo)}</span>
                  </div>
                  <div className="flex items-center justify-between font-medium text-foreground">
                    <span>{t('detail.cashReceived', { defaultValue: 'Efectivo' })}</span>
                    <span>{Currency(total + redondeo)}</span>
                  </div>
                </>
              )}
              {diceSuComision(payment) && (
                <>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>{t(comisionDevuelta ? 'detail.cardFeeReturned' : 'detail.cardFee')}</span>
                    <span>{conSigno(comision)}</span>
                  </div>
                  <div className="flex items-center justify-between font-medium text-foreground">
                    <span>{t(llegaAlBanco ? 'detail.toYourBank' : 'detail.fromYourBank')}</span>
                    <span>{llegaAlBanco ? Currency(alBanco) : conSigno(alBanco)}</span>
                  </div>
                </>
              )}
              {primaryReceipt?.accessKey && receiptLabel && (
                <a
                  href={`${RECEIPT_PATHS.PUBLIC}/${primaryReceipt.accessKey}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block underline underline-offset-2 text-sm text-foreground hover:text-primary pt-2"
                >
                  {t('detail.receiptNumber', { defaultValue: 'Ticket n.º' })} {receiptLabel}
                </a>
              )}
            </div>
          )
        })()}
      </div>

      {/* Sticky footer: Listo */}
      <div className="sticky bottom-0 flex justify-end px-6 py-4 bg-background border-t border-border/60">
        <Button onClick={onClose} className="rounded-full px-8 bg-foreground text-background hover:bg-foreground/90">
          {tCommon('done', { defaultValue: 'Listo' })}
        </Button>
      </div>

      {/* Customer picker */}
      <AddCustomerSheet
        venueId={venueId}
        open={addCustomerOpen}
        onOpenChange={setAddCustomerOpen}
        saving={linkCustomerMutation.isPending}
        // Si falla, `onError` de la mutación ya da el aviso y la hoja se queda abierta.
        onConfirm={selected => linkCustomerMutation.mutate(selected.id, { onSuccess: () => setAddCustomerOpen(false) })}
        onCreateNew={() => {
          setAddCustomerOpen(false)
          setCustomerFormInitial(null)
          setCustomerFormOpen(true)
        }}
      />

      {/* Refund modal */}
      <IssueRefundSheet
        venueId={venueId}
        paymentId={paymentId}
        maxRefundable={remainingRefundable}
        methodLabel={methodLabel}
        caso={casoDelReembolso(payment)}
        cardRefund={cardRefund}
        reembolsosVistos={refunds.map(r => r.id)}
        devolucionesDelFolio={refundsQuery.data?.devolucionesDelFolio}
        paymentTipAmount={tip}
        remainingSaleAmount={saldos.venta}
        remainingTipAmount={saldos.propina}
        venueName={venue?.name}
        orderItems={refundableItemsFromOrder(orderItems, refunds)}
        repartible={
          !payment.hasOtherPayments
            ? undefined
            : payment.source === 'TPV' && ['CREDIT_CARD', 'DEBIT_CARD'].includes(payment.method)
              ? 'si-no-cabe'
              : 'siempre'
        }
        cobrosHref={`${fullBasePath}/payments`}
        open={refundOpen}
        onOpenChange={setRefundOpen}
        onRefunded={() => setRefundOpen(false)}
        // La liga lleva a una venta: sin orders:read no se ofrece (los textos se quedan).
        orderHref={orderIdForCustomer && can('orders:read') ? `${fullBasePath}/orders/${orderIdForCustomer}` : undefined}
        topeSinPaquete={
          !folioSinPermiso && folioDelPaquete?.topeSinPaqueteCents != null ? folioDelPaquete.topeSinPaqueteCents / 100 : undefined
        }
        orderId={orderIdForCustomer}
        topeSinLeer={topeSinLeer}
        onReintentarTope={() => {
          // Se vuelve a leer lo que falló.
          for (const q of lecturas) if (q.isError) void q.refetch()
        }}
      />

      {/* Customer create/edit form */}
      <CustomerFormSheet
        venueId={venueId}
        open={customerFormOpen}
        onOpenChange={setCustomerFormOpen}
        customer={customerFormInitial}
        onSaved={async saved => {
          // Link newly created customer to the order, or refresh the edited one.
          if (!customerFormInitial?.id) {
            await linkCustomerMutation.mutateAsync(saved.id)
          } else {
            queryClient.invalidateQueries({ queryKey: ['payment', paymentId] })
          }
          setCustomerFormOpen(false)
          setCustomerFormInitial(null)
        }}
        onRemoveFromTransaction={
          puedeQuitarCliente
            ? async () => {
                const vuelta = vueltaDeLaFicha.current
                try {
                  await linkCustomerMutation.mutateAsync(null)
                } catch (err: any) {
                  // Lo rechazó el SERVIDOR (se cobró en otra caja, cambió el permiso): el botón se retira con su mensaje mientras
                  // la ficha siga abierta. Con un 403 también se releen los permisos. Un fallo de red o un 5xx no lo retira.
                  const status = err?.response?.status
                  if (status === 403) queryClient.invalidateQueries({ queryKey: accessQueryKey(venueId) })
                  if (status >= 400 && status < 500 && vuelta === vueltaDeLaFicha.current) {
                    setRechazoAlQuitar(
                      err.response.data?.message || t('customer.linkError', { defaultValue: 'No se pudo asociar al cliente' }),
                    )
                  }
                  return
                }
                setCustomerFormOpen(false)
                setCustomerFormInitial(null)
              }
            : undefined
        }
        removeFromTransactionBlockedReason={motivoParaNoQuitar}
      />
    </div>
  )
}

type CustomerUnlink = { allowed: boolean; code?: string; reason?: string }

/** La razón del SERVIDOR, traducida si el panel conoce su código; si no, tal como la manda. */
function motivoDelServidor(u: CustomerUnlink, t: (key: string, opts?: Record<string, unknown>) => string): string | null {
  if (u.code === 'SALE_CUSTOMER_ALREADY_ASSIGNED') return t('customer.unlinkBlocked.paid', { defaultValue: u.reason })
  if (u.code === 'ORDER_CANCELLED_NO_EDIT') return t('customer.unlinkBlocked.cancelled', { defaultValue: u.reason })
  return u.reason ?? null
}

/** Un reembolso repartido entre varios cobros de la cuenta: lo guarda el SERVIDOR en cada parte. */
interface GrupoDelReembolso {
  totalCents: number
  parts: Array<{ paymentId: string; saleCents: number; tipCents: number }>
}

function RefundCard({
  refundId,
  fallido,
  amount,
  createdAt,
  methodLabel,
  reason,
  grupo,
  paymentId,
  basePath,
  venueName,
  sourceLabel,
  venueTimezone,
  lang,
  t,
}: {
  /** Id del `Payment` type=REFUND — la nota de crédito se emite contra él. */
  refundId: string
  /** No se completó: se dice, y no lleva importe devuelto ni nota de crédito. */
  fallido: boolean
  amount: number
  createdAt: string
  methodLabel: string
  reason?: string
  grupo?: GrupoDelReembolso
  paymentId: string
  basePath: string
  venueName: string
  sourceLabel: string
  venueTimezone: string
  lang: string | undefined
  t: (key: string, opts?: any) => string
}) {
  const dt = DateTime.fromISO(createdAt, { zone: 'utc' }).setZone(venueTimezone)
  const dateShort = fechaEnSuIdioma(dt, lang, "d 'de' LLL. yyyy HH:mm", 'LLL d, yyyy HH:mm')

  const reasonLabel = reason
    ? t(`refund.reasons.${reason}`, {
        defaultValue:
          reason === 'RETURNED_GOODS'
            ? 'Productos devueltos'
            : reason === 'ACCIDENTAL_CHARGE'
              ? 'Cargo accidental'
              : reason === 'CANCELLED_ORDER'
                ? 'Pedido cancelado'
                : reason === 'FRAUDULENT_CHARGE'
                  ? 'Cargo fraudulento'
                  : 'Otro',
      })
    : null

  const negative = `-${Currency(amount).replace(/^-/, '')}`

  return (
    <div className="rounded-xl border border-border/60 bg-card p-6 space-y-5">
      <div className="space-y-1">
        <h2 className="text-3xl font-semibold tracking-tight">
          {fallido
            ? t('detail.failed.refund', { amount: Currency(amount) })
            : `${Currency(amount)} ${t('refund.refunded', { defaultValue: 'reembolsado' })}`}
        </h2>
        {fallido && <p className="text-sm text-foreground">{t('detail.failed.notCounted')}</p>}
        <p className="text-sm text-muted-foreground">{dateShort}</p>
        {/* hz:801a9cf9:D2: salió de varios cobros; cada uno trae su parte y su nota de crédito. */}
        {grupo && grupo.parts.length > 1 && (
          <p className="text-sm text-muted-foreground">
            {t('refund.split.partOf', {
              total: Currency(grupo.totalCents / 100),
              defaultValue: 'Es parte de un reembolso de {{total}} de esta cuenta.',
            })}
            {grupo.parts
              .filter(p => p.paymentId !== paymentId)
              .map(p => (
                <Link
                  key={p.paymentId}
                  to={`${basePath}/payments/${p.paymentId}`}
                  className="block underline underline-offset-2 text-foreground hover:text-primary"
                >
                  {t('refund.split.seeOther', {
                    amount: Currency((p.saleCents + p.tipCents) / 100),
                    defaultValue: 'Ver el otro cobro ({{amount}} reembolsados)',
                  })}
                </Link>
              ))}
          </p>
        )}
      </div>

      <div className="space-y-1.5 text-sm text-muted-foreground">
        <p>
          <span>{fallido ? t('detail.failed.venue') : t('detail.fields.issuedAt', { defaultValue: 'Emitido en' })}: </span>
          <span className="text-foreground">{venueName}</span>
        </p>
        <p>
          <span>{t('detail.fields.orderSource', { defaultValue: 'Fuente del pedido' })}: </span>
          <span className="text-foreground">{sourceLabel}</span>
        </p>
      </div>

      {reasonLabel && (
        <div className="pt-1">
          <p className="font-semibold text-foreground">{reasonLabel}</p>
        </div>
      )}

      {!fallido && (
        <div className="space-y-2 text-sm pt-2 border-t border-border/60">
          <div className="flex items-center justify-between font-semibold text-base">
            <span className="uppercase tracking-wide">{t('detail.total', { defaultValue: 'Total' })}</span>
            <span>{negative}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-foreground">{methodLabel}</span>
            <span>{negative}</span>
          </div>
          <p className="text-xs text-muted-foreground">{dateShort}</p>
        </div>
      )}

      {/* Comprobante fiscal de la devolución. La venta original NO se modifica y su
          factura NO se cancela — se emite un CFDI de Egreso relacionado (relación 01, uso G02). */}
      {!fallido && <RefundCreditNotePanel refundId={refundId} />}
    </div>
  )
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <p>
      <span>{label}: </span>
      <span className="text-foreground">{value}</span>
    </p>
  )
}

const formatMethod = etiquetaDeMetodo

interface DrawerLineItem {
  name: string
  quantity: number
  unitPrice: number
  total: number
  isCustom: boolean
  isCourtesy: boolean
  modifiers: Array<{ name: string; price: number }>
}
