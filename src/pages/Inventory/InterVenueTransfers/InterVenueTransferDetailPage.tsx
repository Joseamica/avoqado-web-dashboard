import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Controller, useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, CircleAlert, FileDown, Loader2, PackageCheck, Send, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { esFolioDeOtraOperacion, llaveNueva } from '@/lib/llaveDeEnvio'
import { PermissionGate } from '@/components/PermissionGate'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useUnaALaVez } from '@/pages/Organization/CelularesDePromotores/ayudantes'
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { descargarBlob } from '@/services/exportRuns.service'
import {
  interVenueTransferService,
  type InterVenueTransferDetail,
  type InterVenueTransferItem,
  type InterVenueTransferStatus,
  type InterVenueTransferVarianceReason,
} from '@/services/interVenueTransfer.service'

import { minutosDesde, repetidosDe, type RenglonRepetido } from '../PurchaseOrders/recepcionDelPanel'
import { cantidadCapturada, enLaUnidad, presentacionesDisponibles, presentacionesQueCuadran } from './presentacionDelTraslado'
import { renglonesAMandar } from './renglonesAMandar'
import { receiptAvailable, varianceAvailable } from './saldosDelTraslado'

type DecisionKind = 'reject' | 'cancel'
type OperationKind = 'dispatch' | 'receive' | 'variance'

const decisionSchema = z.object({ reason: z.string().trim().min(3).max(2000) })
type DecisionValues = z.infer<typeof decisionSchema>

const operationSchema = z.object({
  notes: z.string().trim().max(2000).optional(),
  items: z.array(
    z.object({
      itemId: z.string().min(1),
      quantity: z.coerce.number().min(0),
      /** `quantity` son presentaciones («2 cajas») y no la unidad del insumo (hz:5e629f81:D4). */
      enPresentacion: z.boolean().optional(),
      shortfallReason: z.string().trim().max(1000).optional(),
      reason: z.enum(['NOT_DISPATCHED', 'DAMAGED', 'LOST_IN_TRANSIT', 'QUANTITY_ERROR', 'OTHER']).optional(),
    }),
  ).min(1),
})
type OperationValues = z.infer<typeof operationSchema>

/**
 * hz:35560d5d:D1: lo que manda la ventana de despachar, recibir o cerrar diferencia. La llave y la versión nacen al abrirla y no cambian
 * mientras siga abierta: el doble clic, el reintento de `api.ts` y el «Confirmar» otra vez llevan las mismas y, si el primero sí entró,
 * el SERVIDOR devuelve lo ya registrado. Una captura hecha sobre una versión vieja no entra (409 `TRANSFER_CHANGED`).
 */
type EnvioDeLaVentana = { values: OperationValues; llave: string; expectedVersion: number; confirmarRepetida?: boolean }

const varianceReasons: InterVenueTransferVarianceReason[] = ['NOT_DISPATCHED', 'DAMAGED', 'LOST_IN_TRANSIT', 'QUANTITY_ERROR', 'OTHER']

function statusVariant(status: InterVenueTransferStatus): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'REJECTED' || status === 'CANCELLED') return 'destructive'
  if (status === 'COMPLETED' || status === 'COMPLETED_WITH_VARIANCE') return 'default'
  if (status === 'REQUESTED' || status === 'APPROVED') return 'secondary'
  return 'outline'
}

function errorMessage(error: unknown, fallback: string): string {
  const candidate = error as { response?: { data?: { message?: string } } }
  return candidate.response?.data?.message || fallback
}

/** Sin respuesta, 5xx, 408, 429 o el «en curso» del SERVIDOR: no se sabe si entró. Un 4xx es una respuesta clara. */
function codigoDe(error: unknown): unknown {
  const respuesta = (error as { response?: { status?: number; data?: { code?: unknown } } }).response
  return respuesta?.status === 409 ? respuesta.data?.code : undefined
}

function sinRespuestaClara(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number; data?: { error?: unknown } } }).response
  const status = respuesta?.status
  if (status === undefined) return true
  return status >= 500 || status === 408 || status === 429 || respuesta?.data?.error === 'IDEMPOTENCY_IN_FLIGHT'
}

function DecisionDialog({
  kind,
  open,
  pending,
  onClose,
  onSubmit,
}: {
  kind: DecisionKind
  open: boolean
  pending: boolean
  onClose: () => void
  onSubmit: (reason: string) => void
}) {
  const { t } = useTranslation('inventory')
  const form = useForm<DecisionValues>({ resolver: zodResolver(decisionSchema), defaultValues: { reason: '' } })
  useEffect(() => { if (open) form.reset({ reason: '' }) }, [form, open])

  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`interVenueTransfers.actions.${kind}`)}</DialogTitle>
          <DialogDescription>{t(`interVenueTransfers.confirm.${kind}`)}</DialogDescription>
        </DialogHeader>
        <form id="transfer-decision-form" onSubmit={form.handleSubmit(values => onSubmit(values.reason))} className="space-y-2">
          <Label htmlFor="transfer-decision-reason">{t('interVenueTransfers.actions.reason')}</Label>
          <Textarea id="transfer-decision-reason" {...form.register('reason')} data-tour={`inter-venue-transfer-${kind}-reason`} />
          {form.formState.errors.reason && <p className="text-sm text-destructive">{t('interVenueTransfers.form.reasonRequired')}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('interVenueTransfers.actions.back')}</Button>
          <Button type="submit" form="transfer-decision-form" variant="destructive" disabled={pending} data-tour={`inter-venue-transfer-${kind}-confirm`}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('interVenueTransfers.actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function OperationDialog({
  kind,
  transfer,
  open,
  pending,
  onClose,
  onSubmit,
}: {
  kind: OperationKind
  transfer: InterVenueTransferDetail
  open: boolean
  pending: boolean
  onClose: () => void
  onSubmit: (envio: EnvioDeLaVentana) => void
}) {
  const { t } = useTranslation('inventory')
  const { getShortLabel } = useUnitTranslation()
  // hz:35560d5d:D1: la ventana se monta al abrirse. Ahí nacen su llave y la foto del traslado: la versión que viaja y los topes del
  // formulario («Disponible» y el máximo de cada campo). Una lectura que llega después (la de fondo, o la que sigue a una respuesta
  // perdida) no los cambia: así el «Confirmar» otra vez manda exactamente lo mismo y el SERVIDOR lo reconoce (Codex r2 #3).
  const [alAbrir] = useState(() => ({ llave: llaveNueva(), foto: transfer }))
  const foto = alAbrir.foto
  const defaults = useMemo<OperationValues['items']>(() => {
    // Lo que se surtió en cajas se cuenta en cajas; si lo que falta no es un número exacto, en la unidad del insumo.
    const alAbrirse = (item: InterVenueTransferItem, enUnidad: number) => {
      const presentaciones = presentacionesDisponibles(kind, item)
      return { itemId: item.id, quantity: presentaciones ?? enUnidad, enPresentacion: presentaciones !== null }
    }
    if (kind === 'dispatch') {
      return foto.items.map(item => ({ ...alAbrirse(item, Number(item.quantityRequested)), shortfallReason: '' }))
    }
    if (kind === 'receive') {
      return foto.items.filter(item => receiptAvailable(foto, item) > 0).map(item => alAbrirse(item, receiptAvailable(foto, item)))
    }
    const varianceItems: OperationValues['items'] = []
    foto.items.forEach(item => {
      const notDispatched = varianceAvailable(foto, item, 'NOT_DISPATCHED')
      const inTransit = varianceAvailable(foto, item, 'LOST_IN_TRANSIT')
      if (notDispatched > 0) varianceItems.push({ itemId: item.id, quantity: notDispatched, reason: 'NOT_DISPATCHED' })
      else if (inTransit > 0) varianceItems.push({ itemId: item.id, quantity: inTransit, reason: 'LOST_IN_TRANSIT' })
    })
    return varianceItems
  }, [kind, foto])

  const form = useForm<OperationValues>({ resolver: zodResolver(operationSchema), defaultValues: { notes: '', items: defaults } })
  const { fields } = useFieldArray({ control: form.control, name: 'items' })
  const watchedItems = form.watch('items')

  // La ventana nunca se reescribe sola mientras la persona captura: si el traslado cambia, sólo avisa (hz:35560d5d:D3). Si lo cambió
  // otra persona, el SERVIDOR rechaza la captura sin escribir; si fue su propio envío sin respuesta, «Confirmar» otra vez lo reconoce.
  const cambioConLaVentanaAbierta = transfer.version !== foto.version

  const submit = form.handleSubmit(values => {
    let valid = true
    values.items.forEach((value, index) => {
      const item = foto.items.find(candidate => candidate.id === value.itemId)!
      if (kind === 'dispatch' && value.quantity <= 0) {
        form.setError(`items.${index}.quantity`, { message: t('interVenueTransfers.form.greaterThanZero') })
        valid = false
        return
      }
      const pedido = (value.enPresentacion && presentacionesDisponibles(kind, item)) || Number(item.quantityRequested)
      if (kind === 'dispatch' && value.quantity < pedido && !value.shortfallReason?.trim()) {
        form.setError(`items.${index}.shortfallReason`, { message: t('interVenueTransfers.form.shortfallRequired') })
        valid = false
      }
      if (kind === 'variance') {
        const reason = value.reason ?? 'OTHER'
        if (value.quantity > varianceAvailable(foto, item, reason)) {
          form.setError(`items.${index}.quantity`, { message: t('interVenueTransfers.form.exceedsPending') })
          valid = false
        }
      }
    })
    const items = renglonesAMandar(kind, values.items)
    if (valid && items.length === 0) {
      form.setError('root', { message: t('interVenueTransfers.form.nothingToSubmit') })
      valid = false
    }
    if (valid) onSubmit({ values: { ...values, items }, llave: alAbrir.llave, expectedVersion: foto.version })
  })

  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(`interVenueTransfers.actions.${kind}`)}</DialogTitle>
          <DialogDescription>{t(`interVenueTransfers.confirm.${kind}`)}</DialogDescription>
        </DialogHeader>
        <form id="transfer-operation-form" onSubmit={submit} className="space-y-4" data-tour={`inter-venue-transfer-${kind}-form`}>
          {/* Mientras se envía no se edita: «Sí, llegaron otras» manda lo que se envió, y es lo que se ve (Codex r4 #3). */}
          <fieldset disabled={pending} className="space-y-4">
          {fields.map((field, index) => {
            const item = foto.items.find(candidate => candidate.id === field.itemId)!
            const selectedReason = watchedItems[index]?.reason ?? 'OTHER'
            const enUnidad = kind === 'dispatch'
              ? Number(item.quantityRequested)
              : kind === 'receive'
                ? receiptAvailable(foto, item)
                : varianceAvailable(foto, item, selectedReason as InterVenueTransferVarianceReason)
            const presentaciones = presentacionesDisponibles(kind, item)
            const enPresentacion = !!watchedItems[index]?.enPresentacion && presentaciones !== null
            const available = enPresentacion ? presentaciones : enUnidad
            const unidad = getShortLabel(item.unit)
            const cantidad = Number(watchedItems[index]?.quantity ?? 0)
            return (
              <div key={field.id} className="space-y-3 rounded-xl border border-border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{item.sourceRawMaterial.name}</p>
                    <p className="text-sm text-muted-foreground">{item.sourceRawMaterial.sku}</p>
                    {kind === 'dispatch' && item.sourceRawMaterial.storageLocation && (
                      <p className="text-sm text-muted-foreground">{t('interVenueTransfers.detail.storageLocation', { location: item.sourceRawMaterial.storageLocation })}</p>
                    )}
                  </div>
                  <span className="text-sm text-muted-foreground">{t('interVenueTransfers.actions.available', { quantity: `${available} ${enPresentacion ? item.presentationName : unidad}` })}</span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={`${kind}-quantity-${index}`}>{t('interVenueTransfers.form.quantity')}{item.presentationName && ` (${enPresentacion ? item.presentationName : unidad})`}</Label>
                      {presentaciones !== null && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="h-auto cursor-pointer p-0"
                          data-tour={`inter-venue-transfer-${kind}-unit-${index + 1}`}
                          onClick={() => {
                            form.setValue(`items.${index}.enPresentacion`, !enPresentacion)
                            form.setValue(`items.${index}.quantity`, enPresentacion ? enUnidad : presentaciones)
                          }}
                        >
                          {t('interVenueTransfers.form.countIn', { unit: enPresentacion ? unidad : item.presentationName })}
                        </Button>
                      )}
                    </div>
                    <Input id={`${kind}-quantity-${index}`} type="number" min={kind === 'dispatch' ? '0.001' : '0'} max={available} step="0.001" {...form.register(`items.${index}.quantity`)} />
                    {enPresentacion && cantidad > 0 && (
                      <p className="text-xs text-muted-foreground">= {enLaUnidad(cantidad, Number(item.presentationFactor), Number(item.presentationQuantityReceived ?? 0))} {unidad}</p>
                    )}
                    {form.formState.errors.items?.[index]?.quantity && <p className="text-sm text-destructive">{form.formState.errors.items[index]?.quantity?.message}</p>}
                  </div>
                  {kind === 'variance' && (
                    <div className="space-y-2">
                      <Label>{t('interVenueTransfers.actions.varianceReason')}</Label>
                      <Controller
                        control={form.control}
                        name={`items.${index}.reason`}
                        render={({ field: reasonField }) => (
                          // El <fieldset> apagado no basta: Radix abre con pointerdown y Chromium lo manda igual (Codex r5 #2).
                          <Select value={reasonField.value} onValueChange={reasonField.onChange} disabled={pending}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {varianceReasons.map(reason => <SelectItem key={reason} value={reason}>{t(`interVenueTransfers.varianceReasons.${reason}`)}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        )}
                      />
                    </div>
                  )}
                </div>
                {kind === 'dispatch' && cantidad < available && (
                  <div className="space-y-2">
                    <Label htmlFor={`shortfall-${index}`}>{t('interVenueTransfers.form.shortfallReason')}</Label>
                    <Textarea id={`shortfall-${index}`} maxLength={1000} {...form.register(`items.${index}.shortfallReason`)} />
                    {form.formState.errors.items?.[index]?.shortfallReason && <p className="text-sm text-destructive">{form.formState.errors.items[index]?.shortfallReason?.message}</p>}
                  </div>
                )}
              </div>
            )
          })}
          {cambioConLaVentanaAbierta && (
            <Alert data-tour={`inter-venue-transfer-${kind}-changed`}>
              <CircleAlert className="h-4 w-4" />
              <AlertDescription>{t('interVenueTransfers.form.changedWhileOpen')}</AlertDescription>
            </Alert>
          )}
          {kind !== 'dispatch' && <p className="text-sm text-muted-foreground">{t(`interVenueTransfers.form.zeroSkips.${kind}`)}</p>}
          {form.formState.errors.root && <p className="text-sm text-destructive">{form.formState.errors.root.message}</p>}
          {(kind === 'receive' || kind === 'variance') && (
            <div className="space-y-2">
              <Label htmlFor={`${kind}-notes`}>{t('interVenueTransfers.form.notes')}</Label>
              <Textarea id={`${kind}-notes`} maxLength={2000} {...form.register('notes')} />
            </div>
          )}
          </fieldset>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('interVenueTransfers.actions.back')}</Button>
          <Button type="submit" form="transfer-operation-form" disabled={pending || fields.length === 0} data-tour={`inter-venue-transfer-${kind}-confirm`}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('interVenueTransfers.actions.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function InterVenueTransferDetailPage() {
  const { t, i18n } = useTranslation('inventory')
  const { transferId } = useParams<{ transferId: string }>()
  const navigate = useNavigate()
  const { venueId, fullBasePath, venue } = useCurrentVenue()
  const { formatDateTime, formatDate, formatTime } = useVenueDateTime()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<DecisionKind | null>(null)
  const [operation, setOperation] = useState<OperationKind | null>(null)
  // «¿Son otras?» (hz:35560d5d:D1, la misma regla que compras, founder 8-dic «A»): el SERVIDOR vio esa misma cantidad recibida hace
  // minutos. «Volver» sólo cierra la pregunta (la captura sigue en la ventana); «Sí, llegaron otras» manda el mismo envío confirmado.
  const [repetida, setRepetida] = useState<{ renglones: RenglonRepetido[]; envio: EnvioDeLaVentana & { ventana: number } } | null>(null)
  // Cada ventana que se abre lleva su número: la respuesta de un envío sólo toca SU ventana (Codex r3 #3). Si la persona tocó «Volver»
  // con el envío en el aire y abrió otra, la respuesta tardía de la primera sólo relee el traslado; no cierra ni avisa sobre la nueva.
  const ventanaRef = useRef(0)
  const abrirVentana = (kind: OperationKind | null) => {
    ventanaRef.current += 1
    setOperation(kind)
  }
  // Salir de la página (Atrás del navegador) también cierra la ventana: la respuesta pendiente no avisa sobre la de la próxima visita
  // (Codex r4 #4).
  useEffect(() => () => void (ventanaRef.current += 1), [])
  const { formatUnitWithQuantity, getShortLabel } = useUnitTranslation()

  const transferQuery = useQuery({
    queryKey: ['inter-venue-transfer', venueId, transferId],
    queryFn: () => interVenueTransferService.get(venueId!, transferId!),
    enabled: !!venueId && !!transferId,
  })
  const transfer = transferQuery.data

  const actionMutation = useMutation({
    // Sin red no se queda en pausa para mandarse solo después (eso es TanStack con `online`): falla y la ventana sigue abierta.
    networkMode: 'always',
    mutationFn: async (
      action: { kind: 'approve' | DecisionKind; reason?: string } | ({ kind: OperationKind; ventana: number } & EnvioDeLaVentana),
    ) => {
      if (!venueId || !transferId) throw new Error('missing transfer context')
      // Sólo los envíos de la ventana llevan llave: así TypeScript separa las dos formas de la acción.
      if (!('llave' in action)) {
        if (action.kind === 'approve') return interVenueTransferService.approve(venueId, transferId)
        if (action.kind === 'reject') return interVenueTransferService.reject(venueId, transferId, action.reason!)
        return interVenueTransferService.cancel(venueId, transferId, action.reason!)
      }
      const vio = { expectedVersion: action.expectedVersion, confirmarRepetida: action.confirmarRepetida }
      if (action.kind === 'dispatch') {
        return interVenueTransferService.dispatch(venueId, transferId, action.values.items.map(item => ({
          itemId: item.itemId,
          ...cantidadCapturada(item),
          shortfallReason: item.shortfallReason || undefined,
        })), action.llave, vio)
      }
      if (action.kind === 'receive') {
        return interVenueTransferService.receive(venueId, transferId, {
          notes: action.values.notes || undefined,
          items: action.values.items.map(item => ({ itemId: item.itemId, ...cantidadCapturada(item) })),
        }, action.llave, vio)
      }
      return interVenueTransferService.resolveVariance(venueId, transferId, {
        notes: action.values.notes || undefined,
        items: action.values.items.map(item => ({
          itemId: item.itemId,
          quantity: item.quantity,
          reason: item.reason ?? 'OTHER',
        })),
      }, action.llave, vio)
    },
    onSuccess: (_data, action) => {
      void queryClient.invalidateQueries({ queryKey: ['inter-venue-transfer', venueId, transferId] })
      void queryClient.invalidateQueries({ queryKey: ['inter-venue-transfers'] })
      if ('ventana' in action && action.ventana !== ventanaRef.current) return
      setDecision(null)
      setOperation(null)
      setRepetida(null)
      toast({ description: t('interVenueTransfers.messages.actionSuccess') })
    },
    onError: (error, action) => {
      // Lo que sí entró se ve al volver a leer, detrás de la ventana (hz:35560d5d:D1).
      void queryClient.invalidateQueries({ queryKey: ['inter-venue-transfer', venueId, transferId] })
      if ('ventana' in action && action.ventana !== ventanaRef.current) return
      const codigo = codigoDe(error)
      const renglones = action.kind === 'receive' && codigo === 'RECEIVE_LOOKS_REPEATED' ? repetidosDe(error) : null
      if (renglones && action.kind === 'receive') {
        setRepetida({ renglones, envio: action })
        return
      }
      // El traslado cambió (otra recepción, un cierre) o esa llave ya entró con otras cantidades: nada de esta captura se registró.
      // Se cierra la ventana para que se vea cómo quedó y se captura sólo lo que falte. Cualquier otro error la deja abierta con su llave.
      if (codigo === 'TRANSFER_CHANGED' || esFolioDeOtraOperacion(error)) setOperation(null)
      toast({
        description: 'llave' in action && sinRespuestaClara(error)
          ? t('interVenueTransfers.messages.actionUncertain')
          : errorMessage(error, t('interVenueTransfers.messages.actionError')),
        variant: 'destructive',
      })
    },
  })

  // `disabled` llega un instante tarde: dos clics seguidos mandaban dos (hz:5e629f81:D4, visto en el navegador).
  const unaALaVez = useUnaALaVez()
  const mandar = (accion: Parameters<typeof actionMutation.mutateAsync>[0]) => void unaALaVez(() => actionMutation.mutateAsync(accion))

  const remissionMutation = useMutation({
    networkMode: 'always',
    mutationFn: () => interVenueTransferService.remission(venueId!, transferId!),
    onSuccess: pdf => descargarBlob(pdf, `remision-${transfer?.number ?? transferId}.pdf`),
    onError: () => toast({ description: t('interVenueTransfers.messages.remissionError'), variant: 'destructive' }),
  })

  const timeline = useMemo(() => {
    if (!transfer) return []
    return [
      { key: 'requested', date: transfer.requestedAt },
      { key: 'approved', date: transfer.approvedAt },
      { key: 'dispatched', date: transfer.dispatchedAt },
      ...transfer.receipts.map(receipt => ({ key: 'received', date: receipt.receivedAt })),
      ...transfer.varianceResolutions.map(resolution => ({ key: 'variance', date: resolution.resolvedAt })),
      { key: 'completed', date: transfer.completedAt },
      { key: 'rejected', date: transfer.rejectedAt },
      { key: 'cancelled', date: transfer.cancelledAt },
    ].filter((event): event is { key: string; date: string } => !!event.date).sort((left, right) => left.date.localeCompare(right.date))
  }, [transfer])

  const currency = useMemo(
    () => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: venue?.currency || 'MXN' }),
    [i18n.language, venue?.currency],
  )

  if (transferQuery.isLoading) return <div className="flex min-h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
  if (detalleNoCargo(transferQuery)) return <AvisoDeCarga query={transferQuery} hayDatos={false} />
  if (!transfer) return <Alert variant="destructive"><AlertDescription>{t('interVenueTransfers.messages.notFound')}</AlertDescription></Alert>

  const isSource = transfer.sourceVenueId === venueId
  const isDestination = transfer.destinationVenueId === venueId
  const canCancel = transfer.status === 'REQUESTED' || transfer.status === 'APPROVED'
  const canReceive = transfer.items.some(item => receiptAvailable(transfer, item) > 0)
  const canResolveVariance = transfer.items.some(item =>
    varianceAvailable(transfer, item, 'NOT_DISPATCHED') > 0 || varianceAvailable(transfer, item, 'LOST_IN_TRANSIT') > 0,
  )
  const nextResponsible = transfer.status === 'REQUESTED'
    ? transfer.sourceVenue.name
    : transfer.status === 'APPROVED'
      ? transfer.sourceVenue.name
      : transfer.status === 'IN_TRANSIT' || transfer.status === 'PARTIALLY_RECEIVED'
        ? transfer.destinationVenue.name
        : t('interVenueTransfers.detail.closed')

  // Sin un precio en ningún renglón no hay columna de importe. Con algunos sin precio, el total se dice parcial (igual que la remisión).
  const conImporte = transfer.totalAmount != null
  const totalParcial = transfer.items.some(item => item.amount == null)
  const celdaDeCantidad = (item: InterVenueTransferItem, cuantas: string | null | undefined, base: string) => {
    const presentaciones = presentacionesQueCuadran(item, cuantas, base)
    if (presentaciones === null) return item.presentationName && Number(base) > 0 ? `${Number(base)} ${getShortLabel(item.unit)}` : base
    return (
      <>
        <p>{presentaciones} {item.presentationName}</p>
        <p className="text-xs text-muted-foreground">{Number(base)} {getShortLabel(item.unit)}</p>
      </>
    )
  }

  return (
    <FeatureGate feature="INVENTORY_TRACKING">
      <div className="space-y-6" data-tour="inter-venue-transfer-detail">
        <AvisoDeCarga query={transferQuery} hayDatos />
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <Button variant="ghost" size="icon" className="cursor-pointer" onClick={() => navigate(`${fullBasePath}/inventory/inter-venue-transfers`)} aria-label={t('interVenueTransfers.actions.back')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{transfer.number}</h1>
                <Badge variant={statusVariant(transfer.status)}>{t(`interVenueTransfers.statuses.${transfer.status}`)}</Badge>
              </div>
              <p className="mt-1 flex items-center gap-2 text-muted-foreground">
                {transfer.sourceVenue.name}<ArrowRight className="h-4 w-4" />{transfer.destinationVenue.name}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2" data-tour="inter-venue-transfer-actions">
            {transfer.dispatchedAt && transfer.totalAmount !== undefined && (
              <Button variant="outline" onClick={() => remissionMutation.mutate()} disabled={remissionMutation.isPending} data-tour="inter-venue-transfer-remission">
                {remissionMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                {t('interVenueTransfers.actions.remission')}
              </Button>
            )}
            {isSource && transfer.status === 'REQUESTED' && (
              <PermissionGate permission="inventory-transfers:approve">
                <Button onClick={() => mandar({ kind: 'approve' })} disabled={actionMutation.isPending}>
                  <Check className="mr-2 h-4 w-4" />{t('interVenueTransfers.actions.approve')}
                </Button>
                <Button variant="destructive" onClick={() => setDecision('reject')} disabled={actionMutation.isPending}>
                  <X className="mr-2 h-4 w-4" />{t('interVenueTransfers.actions.reject')}
                </Button>
              </PermissionGate>
            )}
            {isSource && transfer.status === 'APPROVED' && (
              <PermissionGate permission="inventory-transfers:dispatch">
                <Button onClick={() => abrirVentana('dispatch')}><Send className="mr-2 h-4 w-4" />{t('interVenueTransfers.actions.dispatch')}</Button>
              </PermissionGate>
            )}
            {isDestination && (transfer.status === 'IN_TRANSIT' || transfer.status === 'PARTIALLY_RECEIVED') && canReceive && (
              <PermissionGate permission="inventory-transfers:receive">
                <Button onClick={() => abrirVentana('receive')}><PackageCheck className="mr-2 h-4 w-4" />{t('interVenueTransfers.actions.receive')}</Button>
              </PermissionGate>
            )}
            {isDestination && (transfer.status === 'IN_TRANSIT' || transfer.status === 'PARTIALLY_RECEIVED') && canResolveVariance && (
              <PermissionGate permission="inventory-transfers:receive">
                <Button variant="outline" onClick={() => abrirVentana('variance')}><CircleAlert className="mr-2 h-4 w-4" />{t('interVenueTransfers.actions.variance')}</Button>
              </PermissionGate>
            )}
            {canCancel && (
              <PermissionGate permission={isSource ? 'inventory-transfers:approve' : 'inventory-transfers:request'}>
                <Button variant="outline" onClick={() => setDecision('cancel')}>{t('interVenueTransfers.actions.cancel')}</Button>
              </PermissionGate>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Card><CardHeader><CardTitle className="text-sm">{t('interVenueTransfers.detail.mode')}</CardTitle></CardHeader><CardContent>{t(`interVenueTransfers.modes.${transfer.mode}`)}</CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">{t('interVenueTransfers.detail.activeVenue')}</CardTitle></CardHeader><CardContent>{venue?.name}</CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">{t('interVenueTransfers.detail.nextResponsible')}</CardTitle></CardHeader><CardContent>{nextResponsible}</CardContent></Card>
        </div>

        <Card>
          <CardHeader><CardTitle>{t('interVenueTransfers.detail.items')}</CardTitle></CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>{t('interVenueTransfers.detail.material')}</TableHead>
                <TableHead>{t('interVenueTransfers.detail.requested')}</TableHead>
                <TableHead>{t('interVenueTransfers.detail.dispatched')}</TableHead>
                <TableHead>{t('interVenueTransfers.detail.received')}</TableHead>
                <TableHead>{t('interVenueTransfers.detail.variance')}</TableHead>
                {conImporte && <TableHead className="text-right">{t('interVenueTransfers.detail.amount')}</TableHead>}
              </TableRow></TableHeader>
              <TableBody>
                {transfer.items.map(item => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="font-medium">{item.sourceRawMaterial.name}</p>
                      <p className="text-xs text-muted-foreground">{item.sourceRawMaterial.sku} → {item.destinationRawMaterial.sku} · {getShortLabel(item.unit)}</p>
                      {item.dispatchShortfallReason && <p className="mt-1 text-xs text-muted-foreground">{item.dispatchShortfallReason}</p>}
                    </TableCell>
                    <TableCell>{celdaDeCantidad(item, item.presentationQuantityRequested, item.quantityRequested)}</TableCell>
                    <TableCell>{celdaDeCantidad(item, item.presentationQuantityDispatched, item.quantityDispatched)}</TableCell>
                    <TableCell>{celdaDeCantidad(item, item.presentationQuantityReceived, item.quantityReceived)}</TableCell>
                    <TableCell>{celdaDeCantidad(item, null, item.quantityVarianceResolved)}</TableCell>
                    {conImporte && (
                      <TableCell className="text-right">
                        {item.amount == null ? t('interVenueTransfers.form.noPrice') : (
                          <>
                            <p>{currency.format(Number(item.amount))}</p>
                            <p className="text-xs text-muted-foreground">
                              {t('interVenueTransfers.form.pricePer', { price: currency.format(Number(item.unitPrice)), presentation: item.presentationName })}
                            </p>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
              {conImporte && (
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5}>{t(totalParcial ? 'interVenueTransfers.detail.partialTotal' : 'interVenueTransfers.detail.total')}</TableCell>
                    <TableCell className="text-right">{currency.format(Number(transfer.totalAmount))}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          </CardContent>
        </Card>

        {transfer.items.some(item => item.allocations.length > 0) && (
          <Card>
            <CardHeader><CardTitle>{t('interVenueTransfers.detail.fifo')}</CardTitle></CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>{t('interVenueTransfers.detail.material')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.sourceBatch')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.destinationBatch')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.dispatched')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.received')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.unitCost')}</TableHead>
                  <TableHead>{t('interVenueTransfers.detail.expiration')}</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {transfer.items.flatMap(item => item.allocations.map(allocation => (
                    <TableRow key={allocation.id}>
                      <TableCell>{item.sourceRawMaterial.name}</TableCell>
                      <TableCell>{allocation.sourceBatch.batchNumber}</TableCell>
                      <TableCell>{allocation.destinationBatch?.batchNumber ?? '—'}</TableCell>
                      <TableCell>{allocation.quantityDispatched}</TableCell>
                      <TableCell>{allocation.quantityReceived}</TableCell>
                      <TableCell>{currency.format(Number(allocation.costPerUnit))}</TableCell>
                      <TableCell>{allocation.expirationDate ? formatDate(allocation.expirationDate) : '—'}</TableCell>
                    </TableRow>
                  ))) }
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>{t('interVenueTransfers.detail.timeline')}</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              {timeline.map((event, index) => (
                <li key={`${event.key}-${event.date}-${index}`} className="flex gap-3">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" />
                  <div><p className="font-medium">{t(`interVenueTransfers.timeline.${event.key}`)}</p><p className="text-sm text-muted-foreground">{formatDateTime(event.date)}</p></div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        {decision && (
          <DecisionDialog
            kind={decision}
            open
            pending={actionMutation.isPending}
            onClose={() => setDecision(null)}
            onSubmit={reason => mandar({ kind: decision, reason })}
          />
        )}
        {operation && (
          <OperationDialog
            kind={operation}
            transfer={transfer}
            open
            pending={actionMutation.isPending}
            onClose={() => abrirVentana(null)}
            onSubmit={envio => mandar({ kind: operation, ...envio, ventana: ventanaRef.current })}
          />
        )}
        <AlertDialog open={!!repetida} onOpenChange={abierta => !abierta && setRepetida(null)}>
          <AlertDialogContent data-tour="inter-venue-transfer-receive-repeated">
            <AlertDialogHeader>
              <AlertDialogTitle>{t('interVenueTransfers.repeated.title')}</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="max-h-[50vh] space-y-2 overflow-y-auto">
                  {(repetida?.renglones ?? []).map(r => (
                    <p key={r.itemId}>
                      {t(r.por ? 'interVenueTransfers.repeated.lineBy' : 'interVenueTransfers.repeated.line', {
                        cantidad: r.cantidad,
                        unidad: formatUnitWithQuantity(r.cantidad, r.unidad, true),
                        item: r.nombre,
                        minutos: minutosDesde(r.recibidoEn),
                        hora: formatTime(r.recibidoEn),
                        por: r.por,
                      })}
                    </p>
                  ))}
                  <p>{t('interVenueTransfers.repeated.hint')}</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('interVenueTransfers.repeated.back')}</AlertDialogCancel>
              <AlertDialogAction
                data-tour="inter-venue-transfer-receive-repeated-confirm"
                onClick={() => {
                  if (!repetida) return
                  const envio = repetida.envio
                  setRepetida(null)
                  mandar({ kind: 'receive', ...envio, confirmarRepetida: true })
                }}
              >
                {t('interVenueTransfers.repeated.confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </FeatureGate>
  )
}
