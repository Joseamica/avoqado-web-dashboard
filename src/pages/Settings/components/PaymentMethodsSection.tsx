import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { CreditCard, AlertCircle, Trash2, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useToast } from '@/hooks/use-toast'
import { useAccess } from '@/hooks/use-access'
import { AddPaymentMethodDialog } from '@/components/AddPaymentMethodDialog'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import api from '@/api'
import getIcon from '@/utils/getIcon'
import { useVenueDateTime } from '@/utils/datetime'

interface PaymentMethod {
  id: string
  card: {
    brand: string
    last4: string
    exp_month: number
    exp_year: number
  }
  isDefault: boolean
  /**
   * Con ésta se cobra el plan: qué día, o `null` si no hay una fecha segura (cobrándose o atrasado). `null` en lugar del objeto = con ésta
   * no se cobra; sin el campo = el SERVIDOR no lo pudo saber, y no se afirma nada (hz:126035cb:D13).
   * `siSeElimina`: con cuál se cobraría entonces (`null` = con ninguna). `seCambiaEnTuPlan`: es la guardada para cuando termine su prueba o
   * su cortesía, y «Predeterminado» no la mueve.
   */
  cobroDelPlan?: { fecha: string | null; siSeElimina: { last4: string | null } | null; seCambiaEnTuPlan: boolean } | null
}

interface PaymentMethodsSectionProps {
  venueId: string
  defaultPaymentMethodLast4?: string // From featuresStatus
  openAddDialog?: boolean // External control for opening add dialog
  onOpenAddDialogChange?: (open: boolean) => void // Callback when dialog state changes
}

export function PaymentMethodsSection({
  venueId,
  defaultPaymentMethodLast4,
  openAddDialog,
  onOpenAddDialogChange,
}: PaymentMethodsSectionProps) {
  const { t } = useTranslation('billing')
  const { toast } = useToast()
  const { formatDate } = useVenueDateTime()
  const queryClient = useQueryClient()
  // Mismo nombre que las rutas de la tarjeta en el SERVIDOR: agregar, reemplazar, «Predeterminada» y «Eliminar» (hz:54570a1c:D4).
  const { can, role } = useAccess()
  const puedeAdministrar = can('billing:payment-methods:manage')
  // Mientras carga el acceso (o si no cargó) `can` dice que no: el botón espera apagado, pero el aviso no le dice al dueño que lo pida.
  const avisoSinPermiso = role !== null && !puedeAdministrar
  const [internalShowAddDialog, setInternalShowAddDialog] = useState(false)
  const [deletingPaymentMethodId, setDeletingPaymentMethodId] = useState<string | null>(null)
  // El de la tarjeta cuya ventana se abrió. No se limpia al cerrarla: mientras se desvanece, la ventana no cambia de texto.
  const [cobroDelPlan, setCobroDelPlan] = useState<PaymentMethod['cobroDelPlan']>(null)
  const [removingPaymentMethodId, setRemovingPaymentMethodId] = useState<string | null>(null)

  // Use external control if provided, otherwise use internal state
  const showAddPaymentDialog = openAddDialog !== undefined ? openAddDialog : internalShowAddDialog
  const setShowAddPaymentDialog = (open: boolean) => {
    if (onOpenAddDialogChange) {
      onOpenAddDialogChange(open)
    } else {
      setInternalShowAddDialog(open)
    }
  }

  // Sabido que no tiene el permiso (p. ej. se lo quitaron con una ventana abierta), se olvida la ventana: si se lo devuelven,
  // «Agregar» o la confirmación de «Eliminar» no reaparecen solas sobre la tarjeta de antes (hz:54570a1c:D4, Codex r4).
  useEffect(() => {
    if (!avisoSinPermiso) return
    setDeletingPaymentMethodId(null)
    if (onOpenAddDialogChange) onOpenAddDialogChange(false)
    else setInternalShowAddDialog(false)
  }, [avisoSinPermiso, onOpenAddDialogChange])

  // Fetch payment methods
  const paymentMethodsQuery = useQuery<PaymentMethod[]>({
    queryKey: ['paymentMethods', venueId],
    queryFn: async () => {
      const response = await api.get(`/api/v1/dashboard/venues/${venueId}/payment-methods`)
      return response.data.data
    },
    enabled: !!venueId,
  })
  const { data: paymentMethods, isLoading: loadingPaymentMethods } = paymentMethodsQuery

  // Remove payment method mutation
  const removePaymentMethodMutation = useMutation({
    mutationFn: (paymentMethodId: string) => api.delete(`/api/v1/dashboard/venues/${venueId}/payment-methods/${paymentMethodId}`),
    onSuccess: () => {
      toast({
        title: t('paymentMethods.toasts.removeSuccess'),
        variant: 'default',
      })
      queryClient.invalidateQueries({ queryKey: ['paymentMethods', venueId] })
      queryClient.invalidateQueries({ queryKey: ['venueFeatures', venueId] })
      setDeletingPaymentMethodId(null)
      setRemovingPaymentMethodId(null)
    },
    onError: (error: any) => {
      toast({
        title: t('paymentMethods.toasts.removeError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
      setRemovingPaymentMethodId(null)
    },
  })

  // Un segundo toque puede llegar antes de que el botón se pinte apagado.
  const cambiandoLaPredeterminada = useRef(false)
  // Set default payment method mutation
  const setDefaultPaymentMethodMutation = useMutation({
    mutationFn: (paymentMethodId: string) =>
      api.put(`/api/v1/dashboard/venues/${venueId}/payment-methods/set-default`, { paymentMethodId }),
    onSuccess: () => {
      toast({
        title: t('paymentMethods.toasts.setDefaultSuccess'),
        variant: 'default',
      })
      queryClient.invalidateQueries({ queryKey: ['paymentMethods', venueId] })
      queryClient.invalidateQueries({ queryKey: ['venueFeatures', venueId] })
    },
    onError: (error: any) => {
      toast({
        title: t('paymentMethods.toasts.setDefaultError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
    },
    onSettled: () => {
      cambiandoLaPredeterminada.current = false
    },
  })

  // Handle payment method success
  const handlePaymentMethodSuccess = () => {
    queryClient.invalidateQueries({ queryKey: ['paymentMethods', venueId] })
    queryClient.invalidateQueries({ queryKey: ['venueFeatures', venueId] })
  }

  // Get card brand display name
  const getCardBrand = (brand: string) => {
    const brandMap: Record<string, string> = {
      visa: 'Visa',
      mastercard: 'Mastercard',
      amex: 'American Express',
      discover: 'Discover',
      diners: 'Diners Club',
      jcb: 'JCB',
      unionpay: 'UnionPay',
    }
    return brandMap[brand.toLowerCase()] || brand.charAt(0).toUpperCase() + brand.slice(1)
  }

  // El plan se cobra con una que se puede cambiar aquí: a la predeterminada, si es otra, no le sale «Establecer…», y sí «Usar ésta para mi plan».
  const planConOtra = !!paymentMethods?.some(m => m.cobroDelPlan && !m.cobroDelPlan.seCambiaEnTuPlan)
  // Si la elimina no queda con qué cobrar su plan: la ventana ofrece otra salida en lugar de «Cancelar».
  const sinConQueCobrar = !!cobroDelPlan && !cobroDelPlan.siSeElimina

  const textoAlEliminar = () => {
    if (!cobroDelPlan) return t('paymentMethods.deleteDialog.description')
    const { fecha, siSeElimina } = cobroDelPlan
    if (!siSeElimina)
      return fecha
        ? t('paymentMethods.deleteDialog.plan.withDate', { date: formatDate(fecha) })
        : t('paymentMethods.deleteDialog.plan.withoutDate')
    return fecha
      ? t('paymentMethods.deleteDialog.plan.otherWithDate', { date: formatDate(fecha), last4: siSeElimina.last4 })
      : t('paymentMethods.deleteDialog.plan.otherWithoutDate', { last4: siSeElimina.last4 })
  }

  // Handle delete confirmation
  const handleDeleteConfirm = () => {
    if (deletingPaymentMethodId) {
      setRemovingPaymentMethodId(deletingPaymentMethodId)
      removePaymentMethodMutation.mutate(deletingPaymentMethodId)
    }
  }

  return (
    <>
      <Card data-payment-methods-section>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5" />
              <CardTitle>{t('paymentMethods.title')}</CardTitle>
            </div>
            <Button variant="outline" size="sm" disabled={!puedeAdministrar} onClick={() => setShowAddPaymentDialog(true)}>
              <CreditCard className="h-4 w-4 mr-2" />
              {t('paymentMethods.addButton')}
            </Button>
          </div>
          <CardDescription>{t('paymentMethods.subtitle')}</CardDescription>
          {avisoSinPermiso && <p className="text-sm text-muted-foreground">{t('paymentMethods.needManage')}</p>}
        </CardHeader>
        {/* `@container`: las columnas van según el ancho de la sección, no el de la ventana (con los dos menús abiertos, una laptop da poco). */}
        <CardContent className="@container">
          <AvisoDeCarga query={paymentMethodsQuery} hayDatos={paymentMethods !== undefined} />
          {loadingPaymentMethods ? (
            <p className="text-muted-foreground">{t('loading')}</p>
          ) : paymentMethods === undefined ? null : !paymentMethods.length ? (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                <p className="font-medium">{t('paymentMethods.noPaymentMethods')}</p>
                <p className="text-sm text-muted-foreground mt-1">{t('paymentMethods.addFirst')}</p>
              </AlertDescription>
            </Alert>
          ) : (
            <div className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
              {paymentMethods.map(method => {
                const isDefault = defaultPaymentMethodLast4 === method.card.last4 || method.isDefault
                const isRemoving = removingPaymentMethodId === method.id
                const usarEsta = !isDefault
                  ? t('paymentMethods.setDefaultButton')
                  : planConOtra && method.cobroDelPlan === null
                    ? t('paymentMethods.payPlanButton')
                    : null

                return (
                  <Card key={method.id} className={isDefault ? 'border-primary' : ''}>
                    <CardContent className="p-4 space-y-3">
                      {/* Card brand */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {getIcon(method.card.brand)}
                          <div>
                            <p className="text-sm font-medium">{getCardBrand(method.card.brand)}</p>
                            <p className="text-xs text-muted-foreground">{t('paymentMethods.cardEnding', { last4: method.card.last4 })}</p>
                          </div>
                        </div>
                        {isDefault && (
                          <span className="text-[10px] font-medium text-primary border border-primary/30 rounded px-1.5 py-0.5">
                            {t('paymentMethods.defaultBadge')}
                          </span>
                        )}
                      </div>

                      {method.cobroDelPlan && (
                        <p className="w-fit text-[10px] font-medium text-primary border border-primary/30 rounded px-1.5 py-0.5">
                          {t('paymentMethods.planBadge')}
                        </p>
                      )}

                      {/* Expiration */}
                      <p className="text-xs text-muted-foreground">
                        {t('paymentMethods.expiresOn', {
                          month: String(method.card.exp_month).padStart(2, '0'),
                          year: method.card.exp_year,
                        })}
                      </p>

                      {/* Actions */}
                      {puedeAdministrar && (
                        <div className="flex gap-2">
                          {usarEsta && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-auto min-h-8 flex-1 whitespace-normal py-1"
                              onClick={() => {
                                if (cambiandoLaPredeterminada.current) return
                                cambiandoLaPredeterminada.current = true
                                setDefaultPaymentMethodMutation.mutate(method.id)
                              }}
                              disabled={setDefaultPaymentMethodMutation.isPending}
                            >
                              <Check className="h-3 w-3 mr-1" />
                              {usarEsta}
                            </Button>
                          )}
                          <Button
                            variant="destructive"
                            size="sm"
                            className={usarEsta ? 'w-9 px-0' : 'flex-1'}
                            onClick={() => {
                              setCobroDelPlan(method.cobroDelPlan)
                              setDeletingPaymentMethodId(method.id)
                            }}
                            disabled={isRemoving}
                            aria-label={t('paymentMethods.removeButton')}
                          >
                            {isRemoving ? (
                              <span className="text-xs">{t('paymentMethods.removing')}</span>
                            ) : (
                              <>
                                <Trash2 className="h-3 w-3" />
                                {!usarEsta && <span className="ml-1 text-xs">{t('paymentMethods.removeButton')}</span>}
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete confirmation dialog */}
      {/* Sin el permiso (p. ej. se lo quitaron con la ventana abierta) la ventana se cierra; el SERVIDOR igual lo rechaza. */}
      <AlertDialog open={!!deletingPaymentMethodId && puedeAdministrar} onOpenChange={() => setDeletingPaymentMethodId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('paymentMethods.deleteDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>{textoAlEliminar()}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {sinConQueCobrar && cobroDelPlan.seCambiaEnTuPlan ? (
              <AlertDialogCancel asChild>
                <Link to="../subscriptions" relative="path">
                  {t('paymentMethods.deleteDialog.plan.changeInPlan')}
                </Link>
              </AlertDialogCancel>
            ) : (
              // «Elegir otra» no cambia nada sola: regresa a la lista, donde está «Predeterminado»; si es la única, abre «Agregar».
              <AlertDialogCancel onClick={() => sinConQueCobrar && paymentMethods?.length === 1 && setShowAddPaymentDialog(true)}>
                {sinConQueCobrar ? t('paymentMethods.deleteDialog.plan.chooseOther') : t('common:cancel')}
              </AlertDialogCancel>
            )}
            <AlertDialogAction onClick={handleDeleteConfirm} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {sinConQueCobrar ? t('paymentMethods.deleteDialog.plan.confirm') : t('paymentMethods.deleteDialog.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add Payment Method Dialog */}
      <AddPaymentMethodDialog
        open={showAddPaymentDialog && puedeAdministrar}
        onOpenChange={setShowAddPaymentDialog}
        onSuccess={handlePaymentMethodSuccess}
        venueId={venueId}
      />
    </>
  )
}
