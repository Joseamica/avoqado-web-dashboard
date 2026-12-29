import { useEffect, useMemo } from 'react'
import { useFieldArray, useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useUnaALaVez } from '@/pages/Organization/CelularesDePromotores/ayudantes'
import { getRawMaterialPresentations, rawMaterialsApi, type RawMaterial } from '@/services/inventory.service'
import {
  interVenueTransferService,
  type InterVenueTransferDetail,
  type InterVenueTransferMode,
} from '@/services/interVenueTransfer.service'
import { getIntlLocale } from '@/utils/i18n-locale'

import { alElegir, cambioLoElegido, EN_LA_UNIDAD, enLaUnidad, paraSurtir, renglonDelAlta } from './presentacionDelTraslado'

const formSchema = z.object({
  mode: z.enum(['PULL', 'PUSH']),
  counterpartVenueId: z.string().min(1),
  externalReference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
  items: z
    .array(
      z.object({
        sourceRawMaterialId: z.string().min(1),
        destinationRawMaterialId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        /** Vacía = no ha elegido en qué surte; `EN_LA_UNIDAD` = kilos o piezas, a propósito (hz:5e629f81:D4). */
        presentationName: z.string().optional(),
        presentationFactor: z.number().optional(),
        presentationPrice: z.number().nullable().optional(),
        destinationArea: z.string().trim().max(60).optional(),
        notes: z.string().trim().max(1000).optional(),
      }),
    )
    .min(1),
})

type FormValues = z.infer<typeof formSchema>

const RENGLON_VACIO: FormValues['items'][number] = {
  sourceRawMaterialId: '',
  destinationRawMaterialId: '',
  quantity: 1,
  presentationName: '',
  destinationArea: '',
  notes: '',
}

const mismoNombre = (a: string, b: string) => a.trim().toLocaleLowerCase('es-MX') === b.trim().toLocaleLowerCase('es-MX')

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (transfer: InterVenueTransferDetail) => void
}

function responseMaterials(response: unknown): RawMaterial[] {
  const payload = (response as { data?: unknown })?.data
  if (Array.isArray(payload)) return payload as RawMaterial[]
  if (Array.isArray((payload as { data?: unknown })?.data)) return (payload as { data: RawMaterial[] }).data
  return []
}

function errorMessage(error: unknown, fallback: string): string {
  const candidate = error as { response?: { data?: { message?: string } } }
  return candidate.response?.data?.message || fallback
}

export function CreateTransferDialog({ open, onClose, onCreated }: Props) {
  const { t, i18n } = useTranslation('inventory')
  const { getShortLabel } = useUnitTranslation()
  const { venue, venueId } = useCurrentVenue()
  const { allVenues } = useAuth()
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      mode: 'PULL',
      counterpartVenueId: '',
      externalReference: '',
      notes: '',
      items: [RENGLON_VACIO],
    },
  })
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'items' })
  const mode = form.watch('mode') as InterVenueTransferMode
  const counterpartVenueId = form.watch('counterpartVenueId')
  const watchedItems = form.watch('items')

  const counterpartVenues = useMemo(
    // Venue "active" gating: the session venue shape (/auth/status) carries `status`,
    // NOT an `active` boolean — filtering on `candidate.active` silently discarded
    // every sibling venue and the destination dropdown was always empty.
    () =>
      allVenues.filter(
        candidate => candidate.id !== venueId && candidate.organizationId === venue?.organizationId && candidate.status === 'ACTIVE',
      ),
    [allVenues, venue?.organizationId, venueId],
  )
  const sourceVenueId = mode === 'PULL' ? counterpartVenueId : venueId
  const destinationVenueId = mode === 'PULL' ? venueId : counterpartVenueId

  const sourceMaterialsQuery = useQuery({
    queryKey: ['raw-materials', 'transfer-source', sourceVenueId],
    queryFn: async () => responseMaterials(await rawMaterialsApi.getAll(sourceVenueId!, { active: true })),
    enabled: open && !!sourceVenueId,
  })
  const destinationMaterialsQuery = useQuery({
    queryKey: ['raw-materials', 'transfer-destination', destinationVenueId],
    queryFn: async () => responseMaterials(await rawMaterialsApi.getAll(destinationVenueId!, { active: true })),
    enabled: open && !!destinationVenueId,
  })

  // En qué se puede surtir cada insumo elegido: las presentaciones son las de la sucursal de ORIGEN, que sabe cuánto trae su caja.
  const insumosElegidos = [...new Set(watchedItems.map(item => item.sourceRawMaterialId).filter(Boolean))]
  const consultasDePresentaciones = useQueries({
    queries: insumosElegidos.map(id => ({
      queryKey: ['raw-material-presentations', sourceVenueId, id],
      queryFn: () => getRawMaterialPresentations(sourceVenueId!, id),
      enabled: open && !!sourceVenueId,
    })),
  })
  const presentacionesDe = (insumo: string | undefined) => consultasDePresentaciones[insumosElegidos.indexOf(insumo ?? '')]

  const areasQuery = useQuery({
    queryKey: ['inter-venue-transfers', 'destination-areas', venueId, destinationVenueId],
    queryFn: () => interVenueTransferService.destinationAreas(venueId!, destinationVenueId!),
    enabled: open && !!venueId && !!destinationVenueId,
  })
  // Un SERVIDOR sin la ruta contesta 400 o 404: tampoco sabría guardar el área, y mientras no contesta no se ofrece. Cualquier otro fallo
  // sólo quita las sugerencias.
  const sinArea = [400, 404].includes((areasQuery.error as { response?: { status?: number } } | null)?.response?.status ?? 0)

  const pesos = useMemo(
    () => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: venue?.currency || 'MXN' }),
    [i18n.language, venue?.currency],
  )

  useEffect(() => {
    if (!open) return
    form.reset({
      mode: 'PULL',
      counterpartVenueId: '',
      externalReference: '',
      notes: '',
      items: [RENGLON_VACIO],
    })
  }, [form, open])

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => {
      const sourceId = values.mode === 'PULL' ? values.counterpartVenueId : venueId!
      const destinationId = values.mode === 'PULL' ? venueId! : values.counterpartVenueId
      return interVenueTransferService.create(venueId!, {
        mode: values.mode,
        sourceVenueId: sourceId,
        destinationVenueId: destinationId,
        externalReference: values.externalReference || undefined,
        notes: values.notes || undefined,
        items: values.items.map(renglonDelAlta),
      })
    },
    onSuccess: transfer => {
      void queryClient.invalidateQueries({ queryKey: ['inter-venue-transfers'] })
      toast({ description: t('interVenueTransfers.messages.created') })
      onCreated(transfer)
    },
    onError: error => {
      // Cambió cuánto trae la caja mientras se capturaba: se vuelve a leer y el renglón pide elegirla otra vez.
      if ((error as { response?: { data?: { code?: string } } }).response?.data?.code === 'PRESENTATION_CHANGED') {
        void queryClient.invalidateQueries({ queryKey: ['raw-material-presentations', sourceVenueId] })
      }
      toast({
        description: errorMessage(error, t('interVenueTransfers.messages.createError')),
        variant: 'destructive',
      })
    },
  })

  // Dos clics seguidos hacían dos traslados: `disabled` llega un instante tarde (hz:5e629f81:D4, visto en el navegador).
  const unaALaVez = useUnaALaVez()
  const submit = form.handleSubmit(values => {
    let compatible = true
    values.items.forEach((item, index) => {
      const source = sourceMaterialsQuery.data?.find(material => material.id === item.sourceRawMaterialId)
      const destination = destinationMaterialsQuery.data?.find(material => material.id === item.destinationRawMaterialId)
      if (source && destination && source.unit !== destination.unit) {
        form.setError(`items.${index}.destinationRawMaterialId`, {
          message: t('interVenueTransfers.form.unitMismatch'),
        })
        compatible = false
      }
      // «3» ¿cajas o kilos? Con presentaciones, siempre se elige.
      const presentaciones = presentacionesDe(item.sourceRawMaterialId)?.data
      if (!item.presentationName && paraSurtir(presentaciones).length > 0) {
        form.setError(`items.${index}.presentationName`, { message: t('interVenueTransfers.form.presentationRequired') })
        compatible = false
      }
      // El renglón ya lo está diciendo.
      if (cambioLoElegido(item, presentaciones)) compatible = false
    })
    if (compatible) void unaALaVez(() => createMutation.mutateAsync(values))
  })

  const counterpartLabel = mode === 'PULL' ? t('interVenueTransfers.form.sourceVenue') : t('interVenueTransfers.form.destinationVenue')

  return (
    <FullScreenModal
      open={open}
      onClose={onClose}
      title={t('interVenueTransfers.form.title')}
      subtitle={venue?.name}
      actions={
        <Button
          type="submit"
          form="inter-venue-transfer-form"
          disabled={createMutation.isPending || !venueId || consultasDePresentaciones.some(consulta => consulta.isLoading)}
          className="rounded-full"
          data-tour="inter-venue-transfer-submit"
        >
          {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('interVenueTransfers.form.submit')}
        </Button>
      }
    >
      <NoCerrarMientras guarda={createMutation.isPending} />
      <form id="inter-venue-transfer-form" onSubmit={submit} className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <Card data-tour="inter-venue-transfer-route-section">
          <CardHeader>
            <CardTitle>{t('interVenueTransfers.form.routeSection')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2" data-tour="inter-venue-transfer-mode">
              <Label>{t('interVenueTransfers.form.mode')}</Label>
              <Controller
                control={form.control}
                name="mode"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={value => {
                      field.onChange(value)
                      form.setValue('counterpartVenueId', '')
                      replace([RENGLON_VACIO])
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PULL">{t('interVenueTransfers.modes.PULL')}</SelectItem>
                      <SelectItem value="PUSH">{t('interVenueTransfers.modes.PUSH')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-2" data-tour="inter-venue-transfer-counterpart">
              <Label>{counterpartLabel}</Label>
              <Controller
                control={form.control}
                name="counterpartVenueId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={value => {
                      field.onChange(value)
                      replace([RENGLON_VACIO])
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder={t('interVenueTransfers.form.selectVenue')} /></SelectTrigger>
                    <SelectContent>
                      {counterpartVenues.map(candidate => (
                        <SelectItem key={candidate.id} value={candidate.id}>{candidate.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {form.formState.errors.counterpartVenueId && (
                <p className="text-sm text-destructive">{t('interVenueTransfers.form.required')}</p>
              )}
            </div>
            {counterpartVenues.length === 0 && (
              <Alert className="md:col-span-2"><AlertDescription>{t('interVenueTransfers.form.noCounterpart')}</AlertDescription></Alert>
            )}
          </CardContent>
        </Card>

        <Card data-tour="inter-venue-transfer-items-section">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>{t('interVenueTransfers.form.itemsSection')}</CardTitle>
            <Button
              type="button"
              variant="outline"
              onClick={() => append({ ...RENGLON_VACIO, destinationArea: watchedItems[watchedItems.length - 1]?.destinationArea ?? '' })}
              disabled={!counterpartVenueId}
              data-tour="inter-venue-transfer-add-item"
            >
              <Plus className="mr-2 h-4 w-4" />
              {t('interVenueTransfers.form.addItem')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <AvisoDeCarga query={sourceMaterialsQuery} hayDatos={sourceMaterialsQuery.data !== undefined} />
            <AvisoDeCarga query={destinationMaterialsQuery} hayDatos={destinationMaterialsQuery.data !== undefined} />
            {fields.map((field, index) => {
              const selectedSource = sourceMaterialsQuery.data?.find(material => material.id === watchedItems[index]?.sourceRawMaterialId)
              const destinationOptions = selectedSource
                ? destinationMaterialsQuery.data?.filter(material => material.unit === selectedSource.unit)
                : destinationMaterialsQuery.data
              const consulta = presentacionesDe(watchedItems[index]?.sourceRawMaterialId)
              const presentaciones = paraSurtir(consulta?.data)
              const cambio = !!watchedItems[index] && cambioLoElegido(watchedItems[index], consulta?.data)
              const elegida = cambio ? undefined : presentaciones.find(p => p.name === watchedItems[index]?.presentationName)
              const unidad = selectedSource ? getShortLabel(selectedSource.unit) : ''
              const cantidad = Number(watchedItems[index]?.quantity)
              const errores = form.formState.errors.items?.[index]
              return (
                <div key={field.id} className="grid gap-4 rounded-xl border border-border p-4 md:grid-cols-[1fr_1fr_auto]" data-tour={`inter-venue-transfer-item-${index + 1}`}>
                  <div className="space-y-2">
                    <Label>{t('interVenueTransfers.form.sourceMaterial')}</Label>
                    <Controller
                      control={form.control}
                      name={`items.${index}.sourceRawMaterialId`}
                      render={({ field: itemField }) => (
                        <Select
                          value={itemField.value}
                          onValueChange={value => {
                            itemField.onChange(value)
                            form.setValue(`items.${index}.presentationName`, '')
                            // El mismo insumo suele llamarse igual en las dos sucursales: si hay uno solo, se deja puesto.
                            const origen = sourceMaterialsQuery.data?.find(material => material.id === value)
                            const iguales = (destinationMaterialsQuery.data ?? []).filter(
                              material => origen && material.unit === origen.unit && mismoNombre(material.name, origen.name),
                            )
                            form.setValue(`items.${index}.destinationRawMaterialId`, iguales.length === 1 ? iguales[0].id : '')
                          }}
                        >
                          <SelectTrigger><SelectValue placeholder={t('interVenueTransfers.form.selectMaterial')} /></SelectTrigger>
                          <SelectContent>
                            {(sourceMaterialsQuery.data ?? []).map(material => (
                              <SelectItem key={material.id} value={material.id}>{material.name} · {material.sku}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('interVenueTransfers.form.destinationMaterial')}</Label>
                    <Controller
                      control={form.control}
                      name={`items.${index}.destinationRawMaterialId`}
                      render={({ field: itemField }) => (
                        <Select value={itemField.value} onValueChange={itemField.onChange}>
                          <SelectTrigger><SelectValue placeholder={t('interVenueTransfers.form.selectMaterial')} /></SelectTrigger>
                          <SelectContent>
                            {(destinationOptions ?? []).map(material => (
                              <SelectItem key={material.id} value={material.id}>{material.name} · {material.sku}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {form.formState.errors.items?.[index]?.destinationRawMaterialId?.message && (
                      <p className="text-sm text-destructive">{form.formState.errors.items[index]?.destinationRawMaterialId?.message}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="cursor-pointer md:mt-5"
                    onClick={() => remove(index)}
                    disabled={fields.length === 1}
                    aria-label={t('interVenueTransfers.form.removeItem')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                  <div className="grid gap-4 md:col-span-3 md:grid-cols-3">
                    {consulta && <AvisoDeCarga query={consulta} hayDatos={consulta.data !== undefined} />}
                    {(presentaciones.length > 0 || cambio) && (
                      <div className="space-y-2">
                        <Label>{t('interVenueTransfers.form.presentation')}</Label>
                        <Controller
                          control={form.control}
                          name={`items.${index}.presentationName`}
                          render={({ field: itemField }) => (
                            <Select
                              value={cambio ? '' : itemField.value}
                              onValueChange={value => {
                                const vista = alElegir(value, presentaciones)
                                form.setValue(`items.${index}.presentationFactor`, vista.presentationFactor)
                                form.setValue(`items.${index}.presentationPrice`, vista.presentationPrice)
                                itemField.onChange(value)
                                form.clearErrors(`items.${index}.presentationName`)
                              }}
                            >
                              <SelectTrigger data-tour={`inter-venue-transfer-item-${index + 1}-presentation`}>
                                <SelectValue placeholder={t('interVenueTransfers.form.selectPresentation')} />
                              </SelectTrigger>
                              <SelectContent>
                                {presentaciones.map(p => (
                                  <SelectItem key={p.name} value={p.name}>
                                    {p.name} · {Number(p.factorToBase)} {unidad}
                                  </SelectItem>
                                ))}
                                <SelectItem value={EN_LA_UNIDAD}>{t('interVenueTransfers.form.inBaseUnit', { unit: unidad })}</SelectItem>
                              </SelectContent>
                            </Select>
                          )}
                        />
                        {errores?.presentationName && <p className="text-sm text-destructive">{errores.presentationName.message}</p>}
                        {cambio && (
                          <p role="alert" className="text-sm text-destructive">
                            {t('interVenueTransfers.form.presentationChanged', { presentation: watchedItems[index]?.presentationName })}
                          </p>
                        )}
                        {elegida && (
                          <p className="text-xs text-muted-foreground">
                            {elegida.transferPrice == null
                              ? t('interVenueTransfers.form.noPrice')
                              : t('interVenueTransfers.form.pricePer', {
                                  price: pesos.format(Number(elegida.transferPrice)),
                                  presentation: elegida.name,
                                })}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor={`transfer-quantity-${index}`}>
                        {t('interVenueTransfers.form.quantity')}
                        {selectedSource && ` (${elegida?.name ?? unidad})`}
                      </Label>
                      <Input
                        id={`transfer-quantity-${index}`}
                        type="number"
                        min="0.001"
                        step="0.001"
                        {...form.register(`items.${index}.quantity`)}
                      />
                      {elegida && cantidad > 0 && (
                        <p className="text-xs text-muted-foreground">
                          = {enLaUnidad(cantidad, Number(elegida.factorToBase))} {unidad}
                        </p>
                      )}
                    </div>
                    {!sinArea && !areasQuery.isLoading && (
                      <div className="space-y-2">
                        <Label htmlFor={`transfer-area-${index}`}>{t('interVenueTransfers.form.area')}</Label>
                        <Input
                          id={`transfer-area-${index}`}
                          list="inter-venue-transfer-areas"
                          maxLength={60}
                          placeholder={t('interVenueTransfers.form.areaPlaceholder')}
                          data-tour={`inter-venue-transfer-item-${index + 1}-area`}
                          {...form.register(`items.${index}.destinationArea`)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            <datalist id="inter-venue-transfer-areas">
              {(areasQuery.data ?? []).map(area => <option key={area} value={area} />)}
            </datalist>
          </CardContent>
        </Card>

        <Card data-tour="inter-venue-transfer-notes-section">
          <CardHeader><CardTitle>{t('interVenueTransfers.form.detailsSection')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="transfer-external-reference">{t('interVenueTransfers.form.externalReference')}</Label>
              <Input id="transfer-external-reference" {...form.register('externalReference')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-notes">{t('interVenueTransfers.form.notes')}</Label>
              <Textarea id="transfer-notes" {...form.register('notes')} />
            </div>
          </CardContent>
        </Card>
      </form>
    </FullScreenModal>
  )
}
