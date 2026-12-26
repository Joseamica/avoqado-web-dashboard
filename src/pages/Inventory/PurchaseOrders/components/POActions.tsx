import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAccess } from '@/hooks/use-access'
import { guardadoSinConfirmar, purchaseOrderService, PurchaseOrderStatus, puedeCerrarLoQueFalta } from '@/services/purchaseOrder.service'
import type { PurchaseOrder } from '@/services/purchaseOrder.service'
import { Button } from '@/components/ui/button'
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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva, useCandado } from '@/lib/llaveDeEnvio'
import { Loader2, MoreHorizontal, Copy, FileText, FileSpreadsheet, Mail, Tag } from 'lucide-react'
import { LabelPrintDialog } from './LabelPrintDialog'
import { CerrarLoQueFaltaDialog } from './CerrarLoQueFaltaDialog'
import { PurchaseOrderWizard } from './PurchaseOrderWizard'
import { PurchaseOrderOpening } from './PurchaseOrderOpening'
import { datosParaDuplicar, puedeEditarRenglones } from '../duplicarOrden'
import { csvDeLaOrden } from '../csvDeLaOrden'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface POActionsProps {
  purchaseOrder: PurchaseOrder
  hasUnsavedChanges?: boolean
  onSave?: () => void
  isSaving?: boolean
  /** Con un envío en duda la orden no se edita ni se cancela hasta repetirlo (hz:a66e7173:D14, Codex r5 #4). */
  bloqueada?: boolean
  /** La orden se está volviendo a pedir: «Editar» espera a tenerla al día (D51, Codex r3 #3). */
  recargando?: boolean
}

export function POActions({
  purchaseOrder,
  hasUnsavedChanges = false,
  onSave,
  isSaving = false,
  bloqueada = false,
  recargando = false,
}: POActionsProps) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const navigate = useNavigate()
  const { venueId, fullBasePath } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const candadoDeCancelar = useCandado()
  const candadoDeEstado = useCandado()
  // D56: no se ofrece lo que el SERVIDOR va a rechazar por permiso.
  const { can } = useAccess()
  const puedeEditar = can('inventory:update')

  // Dialog states
  const [generandoPdf, setGenerandoPdf] = useState(false)
  const [showCancelDialog, setShowCancelDialog] = useState(false)
  const [showCerrarDialog, setShowCerrarDialog] = useState(false)
  const [showRejectDialog, setShowRejectDialog] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showUndoReceiveDialog, setShowUndoReceiveDialog] = useState(false)
  const [labelDialogOpen, setLabelDialogOpen] = useState(false)
  const [editOrderId, setEditOrderId] = useState<string>()
  const [duplicateOrderId, setDuplicateOrderId] = useState<string>()
  const [cancelReason, setCancelReason] = useState('')
  const [rejectReason, setRejectReason] = useState('')

  // Approve mutation
  const approveMutation = useMutation({
    mutationFn: () => purchaseOrderService.approvePurchaseOrder(venueId!, purchaseOrder.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      queryClient.invalidateQueries({ queryKey: ['purchase-order-invoices', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['supplier-invoice-inbox', venueId] })
      toast({ description: t('actions.approveSuccess') })
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.approveError'),
        variant: 'destructive',
      })
    },
  })

  // hz:77bc0e80:D45: con estos dos cambios el SERVIDOR le manda el correo al proveedor. Va con la versión que se ve (si alguien la cambió,
  // 409) y nunca se queda en pausa sin red para salir después.
  const releerLaOrden = () => {
    void queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
    return queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
  }
  const cambiarEstado = async (status: PurchaseOrderStatus) => {
    await purchaseOrderService.updatePurchaseOrder(venueId!, purchaseOrder.id, {
      status,
      version: purchaseOrder.updatedAt,
      operationId: llaveNueva(),
    })
    // Sigue «en curso» hasta que la pantalla trae la orden: con la red lenta no queda el botón activo otra vez.
    await releerLaOrden()
  }
  // Si se perdió la respuesta, el cambio pudo quedar: al releer, la ficha dice la verdad. Sin internet no salió nada, y releer sólo
  // fallaría y dejaría los botones apagados.
  const noCambio = (texto: string) => (error: any) => {
    const sinInternet = error.code === 'ERR_INTERNET_DISCONNECTED'
    if (!sinInternet) void releerLaOrden()
    toast({
      description: sinInternet
        ? t('common:errors.offline')
        : guardadoSinConfirmar(error)
          ? t('actions.statusUnconfirmed')
          : error.response.data?.message || t(texto),
      variant: 'destructive',
    })
  }

  // El SERVIDOR no le manda el correo a un proveedor sin correo o dado de baja: ahí el aviso no puede decir que le llegó.
  const leLlegaCorreo = !!purchaseOrder.supplier?.email?.trim() && purchaseOrder.supplier.active !== false
  // Send mutation (APPROVED → SENT)
  const sendMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: () => cambiarEstado(PurchaseOrderStatus.SENT),
    onSuccess: () => toast({ description: t(leLlegaCorreo ? 'actions.sendSuccess' : 'actions.sendWithoutEmail') }),
    onError: noCambio('actions.sendError'),
  })

  // Confirm mutation (DRAFT → CONFIRMED, el mismo «Crear Orden» del asistente; SENT → CONFIRMED)
  const confirmMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (_aviso: 'messages.createSuccess' | 'actions.confirmSuccess') => cambiarEstado(PurchaseOrderStatus.CONFIRMED),
    onSuccess: (_orden, aviso) => toast({ description: t(aviso) }),
    onError: noCambio('actions.confirmError'),
  })
  // `isPending` llega tarde para un doble clic del mismo instante.
  const enviar = () => void candadoDeEstado(() => sendMutation.mutateAsync()).catch(() => undefined)
  const confirmar = (aviso: 'messages.createSuccess' | 'actions.confirmSuccess') =>
    void candadoDeEstado(() => confirmMutation.mutateAsync(aviso)).catch(() => undefined)

  // Ship mutation (CONFIRMED → SHIPPED)
  const shipMutation = useMutation({
    mutationFn: () =>
      purchaseOrderService.updatePurchaseOrder(venueId!, purchaseOrder.id, {
        status: PurchaseOrderStatus.SHIPPED,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      toast({ description: t('actions.shipSuccess') })
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.shipError'),
        variant: 'destructive',
      })
    },
  })

  // Undo Receive mutation (RECEIVED/PARTIAL → SHIPPED)
  const undoReceiveMutation = useMutation({
    mutationFn: () =>
      purchaseOrderService.updatePurchaseOrder(venueId!, purchaseOrder.id, {
        status: PurchaseOrderStatus.SHIPPED,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      queryClient.invalidateQueries({ queryKey: ['rawMaterials', venueId] })
      toast({ description: t('actions.undoReceiveSuccess') })
      setShowUndoReceiveDialog(false)
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.undoReceiveError'),
        variant: 'destructive',
      })
    },
  })

  // Cancel mutation
  const cancelMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (reason: string) => {
      const result = await purchaseOrderService.cancelPurchaseOrder(venueId!, purchaseOrder.id, reason)
      // Sigue «en curso» hasta que la pantalla trae la orden cancelada: con la red lenta no queda «Cancelar» activo otra vez.
      await queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      return result
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      toast({ description: t('actions.cancelSuccess') })
      setShowCancelDialog(false)
      setCancelReason('')
    },
    onError: (error: any) => {
      toast({
        description:
          error.response?.data?.message || t(error.code === 'ERR_INTERNET_DISCONNECTED' ? 'common:errors.offline' : 'actions.cancelError'),
        variant: 'destructive',
      })
    },
  })

  // Reject mutation (PENDING_APPROVAL → REJECTED)
  //
  // Antes esto llamaba a `cancelPurchaseOrder`: el botón decía "Rechazar" y cancelaba.
  // Por eso `rejectedBy`, `rejectedAt` y `rejectionReason` estaban vacíos en TODAS las
  // órdenes de la base — el motivo que el gerente escribía se perdía.
  //
  // La diferencia importa para quien captura: una orden cancelada está muerta y hay que
  // rehacerla desde cero; una rechazada se corrige y se reenvía.
  const rejectMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (reason: string) => purchaseOrderService.rejectPurchaseOrder(venueId!, purchaseOrder.id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      toast({ description: t('actions.rejectSuccess') })
      setShowRejectDialog(false)
      setRejectReason('')
    },
    onError: (error: any) => {
      toast({
        description:
          error.response?.data?.message || t(error.code === 'ERR_INTERNET_DISCONNECTED' ? 'common:errors.offline' : 'actions.rejectError'),
        variant: 'destructive',
      })
    },
  })

  // Delete mutation (only for DRAFT)
  const deleteMutation = useMutation({
    mutationFn: () => purchaseOrderService.deletePurchaseOrder(venueId!, purchaseOrder.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      toast({ description: t('actions.deleteSuccess') })
      navigate(`${fullBasePath}/inventory/purchase-orders`)
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.deleteError'),
        variant: 'destructive',
      })
    },
  })

  // Submit for approval (DRAFT o REJECTED → PENDING_APPROVAL)
  //
  // Usa la ruta dedicada, no el PUT genérico con `status`: esa vía escribe el estado a
  // pelo, se salta la validación de transición y no deja rastro de quién lo movió.
  // Además acepta órdenes RECHAZADAS, que es lo que permite corregir y reenviar.
  const submitApprovalMutation = useMutation({
    mutationFn: () => purchaseOrderService.submitForApproval(venueId!, purchaseOrder.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrder.id] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      toast({ description: t('actions.submitApprovalSuccess') })
    },
    onError: (error: any) => {
      toast({
        description: error.response?.data?.message || t('actions.submitApprovalError'),
        variant: 'destructive',
      })
    },
  })

  const handleEdit = () => {
    if (!recargando && venueId) setEditOrderId(purchaseOrder.id)
  }

  // «Duplicar» lee la orden otra vez (no usa la que ya está en pantalla, que puede ir vieja) y abre el asistente aquí mismo.
  const handleDuplicate = () => {
    if (venueId) setDuplicateOrderId(purchaseOrder.id)
  }

  // Save as PDF - generate PDF from backend
  const handleSaveAsPDF = async () => {
    // hz:7b93121d:D8: el menú se cierra al tocar y el PDF tarda; sin aviso, con red lenta parecía que no pasó nada (y se tocaba otra vez).
    if (generandoPdf) return
    setGenerandoPdf(true)
    const aviso = toast({ description: t('actions.generatingPDF') })
    try {
      const blob = await purchaseOrderService.generatePDF(venueId!, purchaseOrder.id)

      // Create download link
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `orden-compra-${purchaseOrder.orderNumber}.pdf`
      link.click()
      URL.revokeObjectURL(url)

      aviso.dismiss()
      toast({ description: t('actions.pdfDownloaded') })
    } catch (_error) {
      aviso.dismiss()
      toast({
        description: t('actions.pdfError'),
        variant: 'destructive',
      })
    } finally {
      setGenerandoPdf(false)
    }
  }

  // Save as CSV - generate and download
  const handleSaveAsCSV = () => {
    const csvContent = csvDeLaOrden(purchaseOrder, purchaseOrder.items, t('closeRemaining.closedColumn'))

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `PO-${purchaseOrder.orderNumber}-${new Date().toISOString().split('T')[0]}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast({ description: t('actions.csvDownloaded', { defaultValue: 'CSV descargado' }) })
  }

  // Send email - open mailto
  const handleSendEmail = () => {
    const subject = encodeURIComponent(`Purchase Order ${purchaseOrder.orderNumber}`)
    const body = encodeURIComponent(
      `Purchase Order Details:\n\n` +
        `Order Number: ${purchaseOrder.orderNumber}\n` +
        `Supplier: ${purchaseOrder.supplier.name}\n` +
        `Total: ${purchaseOrder.total}\n` +
        `Status: ${purchaseOrder.status}\n\n` +
        `View full details at: ${window.location.href}`,
    )
    window.location.href = `mailto:?subject=${subject}&body=${body}`
  }

  // Print labels - open dialog
  const handlePrintLabels = () => {
    setLabelDialogOpen(true)
  }

  const handleCancelConfirm = () => {
    if (!cancelReason.trim()) {
      toast({
        description: t('actions.cancelReasonRequired'),
        variant: 'destructive',
      })
      return
    }
    // `isPending` llega tarde para un doble clic del mismo instante: el candado deja salir una sola cancelación.
    void candadoDeCancelar(() => cancelMutation.mutateAsync(cancelReason)).catch(() => undefined)
  }

  const handleRejectConfirm = () => {
    if (!rejectReason.trim()) {
      toast({
        description: t('actions.rejectReasonRequired'),
        variant: 'destructive',
      })
      return
    }
    rejectMutation.mutate(rejectReason)
  }

  // Mientras se guarda lo recibido tampoco se cambia el estado de la orden (hz:b269897f:D2).
  const isLoading =
    bloqueada ||
    isSaving ||
    approveMutation.isPending ||
    sendMutation.isPending ||
    confirmMutation.isPending ||
    shipMutation.isPending ||
    undoReceiveMutation.isPending ||
    cancelMutation.isPending ||
    rejectMutation.isPending ||
    deleteMutation.isPending ||
    submitApprovalMutation.isPending ||
    generandoPdf

  // More Actions Dropdown (shared across all status except RECEIVED/CANCELLED)
  const MoreActionsDropdown = () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" disabled={isLoading}>
          {generandoPdf ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-label={t('actions.generatingPDF')} />
          ) : (
            <MoreHorizontal className="h-4 w-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={handleDuplicate} disabled={isLoading}>
          <Copy className="mr-2 h-4 w-4" />
          {t('actions.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleSaveAsPDF} disabled={isLoading}>
          <FileText className="mr-2 h-4 w-4" />
          {t('actions.saveAsPDF')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleSaveAsCSV} disabled={isLoading}>
          <FileSpreadsheet className="mr-2 h-4 w-4" />
          {t('actions.saveAsCSV')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleSendEmail} disabled={isLoading}>
          <Mail className="mr-2 h-4 w-4" />
          {t('actions.sendEmail')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handlePrintLabels} disabled={isLoading}>
          <Tag className="mr-2 h-4 w-4" />
          {t('actions.printLabels')}
        </DropdownMenuItem>
        {/* Only show delete/cancel for non-final statuses */}
        {purchaseOrder.status !== PurchaseOrderStatus.RECEIVED &&
          purchaseOrder.status !== PurchaseOrderStatus.CANCELLED &&
          can(purchaseOrder.status === PurchaseOrderStatus.DRAFT ? 'inventory:delete' : 'inventory:update') && (
            <>
              <DropdownMenuSeparator />
              {purchaseOrder.status === PurchaseOrderStatus.DRAFT ? (
                <DropdownMenuItem onClick={() => setShowDeleteDialog(true)} disabled={isLoading} className="text-destructive">
                  {t('actions.delete')}
                </DropdownMenuItem>
              ) : puedeCerrarLoQueFalta(purchaseOrder) ? (
                // hz:5e629f81:D1 · Con mercancía ya recibida no se cancela (el SERVIDOR lo niega): se cierra lo que falta. Con una
                // recepción capturada sin guardar, primero «Guardar»: la ventana cerraría lo que sí llegó (Codex r3 #3).
                <DropdownMenuItem
                  onClick={() => setShowCerrarDialog(true)}
                  disabled={isLoading || hasUnsavedChanges}
                  data-tour="po-close-remaining"
                  className="flex-col items-start"
                >
                  {t('actions.closeRemaining')}
                  {hasUnsavedChanges && <span className="text-xs text-muted-foreground">{t('actions.closeRemainingSaveFirst')}</span>}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => setShowCancelDialog(true)} disabled={isLoading} className="text-destructive">
                  {t('actions.cancelOrder')}
                </DropdownMenuItem>
              )}
            </>
          )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  // «Guardar» manda lo apartado con «Recibir». Va en todo estado donde el SERVIDOR acepta recibir desde el panel (receive-delivery:
  // borrador, aprobada, enviada, confirmada, en camino, parcial); en «Enviada» y «Aprobada» faltaba (hz:b269897f:D2).
  const guardarButton = puedeEditar && onSave && (
    <Button onClick={onSave} disabled={!hasUnsavedChanges || isLoading} size="lg" variant={hasUnsavedChanges ? 'default' : 'outline'}>
      {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {t('actions.save')}
    </Button>
  )

  // Render actions based on status
  let actionButtons: React.ReactNode = null

  switch (purchaseOrder.status) {
    case PurchaseOrderStatus.DRAFT:
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          {puedeEditar && (
            <Button variant="outline" onClick={handleEdit} disabled={isLoading || recargando}>
              {t('actions.edit')}
            </Button>
          )}
          {puedeEditar && (
            // Con algo capturado sin guardar, primero «Guardar»: el correo no lo llevaría.
            <Button onClick={() => confirmar('messages.createSuccess')} disabled={isLoading || recargando || hasUnsavedChanges}>
              {confirmMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('wizard.submit')}
            </Button>
          )}
          {puedeEditar && hasUnsavedChanges && (
            <span className="text-xs text-muted-foreground">{t('actions.closeRemainingSaveFirst')}</span>
          )}
          {guardarButton}
          <MoreActionsDropdown />
        </div>
      )
      break

    case PurchaseOrderStatus.PENDING_APPROVAL:
      actionButtons = (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {puedeEditar && (
              <Button onClick={() => approveMutation.mutate()} disabled={isLoading}>
                {approveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('actions.approve')}
              </Button>
            )}
            {puedeEditar && (
              <Button variant="destructive" onClick={() => setShowRejectDialog(true)} disabled={isLoading}>
                {t('actions.reject')}
              </Button>
            )}
            <MoreActionsDropdown />
          </div>

          {/* Reject Dialog */}
          <AlertDialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('actions.rejectTitle')}</AlertDialogTitle>
                <AlertDialogDescription>{t('actions.rejectDescription')}</AlertDialogDescription>
              </AlertDialogHeader>
              <div className="py-4">
                <Label htmlFor="reject-reason">{t('actions.rejectReason')}</Label>
                <Textarea
                  id="reject-reason"
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder={t('actions.rejectReasonPlaceholder')}
                  className="mt-2"
                  rows={3}
                />
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
                <Button variant="destructive" onClick={handleRejectConfirm} disabled={rejectMutation.isPending}>
                  {rejectMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('actions.reject')}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )
      break

    case PurchaseOrderStatus.APPROVED:
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          {/* La compra hecha desde un CFDI (folio `XML-…`) ya la surtió el proveedor: no sale correo, y «Enviada» impedía recibirla
              desde su factura. */}
          {puedeEditar && !purchaseOrder.orderNumber?.startsWith('XML-') && (
            <Button onClick={enviar} disabled={isLoading}>
              {sendMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('actions.sendToSupplier')}
            </Button>
          )}
          {puedeEditar && (
            <Button variant="outline" onClick={() => setShowCancelDialog(true)} disabled={isLoading}>
              {t('actions.cancel')}
            </Button>
          )}
          {guardarButton}
          <MoreActionsDropdown />
        </div>
      )
      break

    case PurchaseOrderStatus.SENT:
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          {puedeEditar && (
            <Button onClick={() => confirmar('actions.confirmSuccess')} disabled={isLoading}>
              {confirmMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('actions.markConfirmed')}
            </Button>
          )}
          {puedeEditar && (
            <Button variant="outline" onClick={() => setShowCancelDialog(true)} disabled={isLoading}>
              {t('actions.cancel')}
            </Button>
          )}
          {guardarButton}
          <MoreActionsDropdown />
        </div>
      )
      break

    case PurchaseOrderStatus.CONFIRMED:
    case PurchaseOrderStatus.SHIPPED:
    case PurchaseOrderStatus.PARTIAL:
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          {guardarButton}
          <MoreActionsDropdown />
        </div>
      )
      break

    case PurchaseOrderStatus.RECEIVED:
    case PurchaseOrderStatus.CANCELLED:
      // Final statuses - only allow viewing/duplicating (via dropdown)
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          <MoreActionsDropdown />
        </div>
      )
      break

    // Una orden RECHAZADA no es el final del camino: quien la capturó la corrige y la
    // vuelve a mandar. Sin esta rama caía al `default` y se quedaba VARADA, sin una
    // sola acción disponible — el gerente rechazaba y el comprador tenía que rehacer
    // la orden desde cero, que es la razón por la que la gente deja de usar la
    // autorización y compra por fuera del sistema.
    case PurchaseOrderStatus.REJECTED:
      actionButtons = (
        <div className="flex flex-wrap items-center gap-2">
          {puedeEditar && (
            <Button variant="outline" onClick={handleEdit} disabled={isLoading || recargando}>
              {t('actions.edit')}
            </Button>
          )}
          {puedeEditar && (
            <Button onClick={() => submitApprovalMutation.mutate()} disabled={isLoading}>
              {submitApprovalMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('actions.resubmit')}
            </Button>
          )}
          <MoreActionsDropdown />
        </div>
      )
      break

    default:
      actionButtons = null
      break
  }

  return (
    <>
      {/* Render action buttons based on status */}
      {actionButtons}

      {/* Cancel Dialog */}
      <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('actions.cancelTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('actions.cancelDescription')}
              {purchaseOrder.autoGenerated && purchaseOrder.approvedAt && (
                <>
                  <span className="mt-2 block">{t('autoReview.cancelNotifySupplier')}</span>
                  <span className="mt-2 block">{t('autoReview.cancelKeepsCap')}</span>
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Label htmlFor="cancel-reason">{t('actions.cancelReason')}</Label>
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder={t('actions.cancelReasonPlaceholder')}
              className="mt-2"
              rows={3}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <Button variant="destructive" onClick={handleCancelConfirm} disabled={cancelMutation.isPending}>
              {cancelMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('actions.cancelOrder')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Undo Receive Dialog */}
      <AlertDialog open={showUndoReceiveDialog} onOpenChange={setShowUndoReceiveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('actions.undoReceive')}</AlertDialogTitle>
            <AlertDialogDescription>{t('actions.undoReceiveDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => undoReceiveMutation.mutate()}>
              {undoReceiveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('actions.undo')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation Dialog (for DRAFT status via dropdown) */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('delete.confirm.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('delete.confirm.description', { orderNumber: purchaseOrder.orderNumber })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('delete.confirm.action')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {venueId && showCerrarDialog && (
        <CerrarLoQueFaltaDialog venueId={venueId} order={purchaseOrder} onClose={() => setShowCerrarDialog(false)} />
      )}

      <LabelPrintDialog purchaseOrder={purchaseOrder} venueId={venueId!} open={labelDialogOpen} onOpenChange={setLabelDialogOpen} />

      {/* Edit Purchase Order Wizard */}
      {venueId && editOrderId === purchaseOrder.id && (
        <PurchaseOrderOpening
          target={{ venueId, orderId: editOrderId }}
          title={t('edit')}
          onClose={() => setEditOrderId(undefined)}
          canEdit={puedeEditarRenglones}
        >
          {(order, operationId) => (
            <PurchaseOrderWizard
              open
              operationId={operationId}
              onClose={() => setEditOrderId(undefined)}
              purchaseOrder={order}
              mode="edit"
            />
          )}
        </PurchaseOrderOpening>
      )}

      {/* Duplicar: abre para cualquier estado, con la orden recién leída */}
      {venueId && duplicateOrderId === purchaseOrder.id && (
        <PurchaseOrderOpening
          target={{ venueId, orderId: duplicateOrderId }}
          title={t('actions.duplicate')}
          onClose={() => setDuplicateOrderId(undefined)}
          canEdit={() => true}
        >
          {(order, operationId) => (
            <PurchaseOrderWizard
              open
              operationId={operationId}
              onClose={() => setDuplicateOrderId(undefined)}
              duplicateFrom={datosParaDuplicar(order)}
              mode="create"
              // Si no, el usuario se queda viendo la orden original y sus siguientes toques («Enviar», «Recibir»…) caen en ella, no en la copia.
              onCreated={id => navigate(`${fullBasePath}/inventory/purchase-orders/${id}`)}
            />
          )}
        </PurchaseOrderOpening>
      )}
    </>
  )
}
