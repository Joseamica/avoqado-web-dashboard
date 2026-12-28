import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Flame, Heart, Package, Plus, Sparkles, Star, Tag, Trash2, Trophy, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { LoadingButton } from '@/components/loading-button'
import { MultiSelectCombobox } from '@/components/multi-select-combobox'
import { Spinner } from '@/components/spinner'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import creditPackService from '@/services/creditPack.service'
import { CREDIT_PACK_BADGE_ICONS, type CreateCreditPackRequest, type CreditPackBadgeIcon } from '@/types/creditPack'
import api from '@/api'
import { contenidoDelPaquete, porNombre } from './contenidoDelPaquete'
import { palabrasDelPaquete } from './palabrasDelPaquete'
import { clasesDelRenglon } from './paqueteVendible'

interface ProductOption {
  id: string
  name: string
  price?: number | string | null
  type?: string
}

interface CreditPackFormModalProps {
  open: boolean
  onClose: () => void
  packId?: string
  onSuccess: () => void
}

const BADGE_ICON_COMPONENTS: Record<CreditPackBadgeIcon, LucideIcon> = {
  star: Star,
  tag: Tag,
  flame: Flame,
  heart: Heart,
  sparkles: Sparkles,
  trophy: Trophy,
}
const BADGE_TEXT_MAX = 40
/** El componente del ícono, o nada si el paquete trae uno que este panel todavía no conoce: la vista previa enseña sólo el texto. */
const componenteDeIcono = (icono: string | null): LucideIcon | null =>
  icono && Object.prototype.hasOwnProperty.call(BADGE_ICON_COMPONENTS, icono) ? BADGE_ICON_COMPONENTS[icono as CreditPackBadgeIcon] : null

interface FormValues extends Omit<
  CreateCreditPackRequest,
  'price' | 'maxPerCustomer' | 'validityDays' | 'validityStartsOnFirstClass' | 'items'
> {
  price: number | undefined
  /** Vacío es `null`, no `undefined`, por lo mismo que `maxPerCustomer` (hz:79185340:D6). */
  validityDays: number | null
  validityStartsOnFirstClass: boolean
  /** Vacío es `null`, no `undefined`: con `undefined` el campo regresa al número de antes (hz:bfb358f8:D1). */
  maxPerCustomer: number | null
  active: boolean
  /** hz:cf6cbc51:D5: una cantidad para una o varias clases, en el orden en que se eligieron. */
  items: { productIds: string[]; quantity?: number; unlimited: boolean }[]
}

/** D679: cada renglón manda `unlimited` (el SERVIDOR distingue así al panel nuevo del editor viejo, W4); un Ilimitado no manda
 * cantidad, la pone el SERVIDOR. Por lo mismo manda siempre `alsoProductIds`, aunque sea `[]` (hz:cf6cbc51:D5). */
const renglonesParaGuardar = (items: FormValues['items']) =>
  items.map(({ productIds: [productId, ...alsoProductIds], quantity, unlimited }) =>
    unlimited ? { productId, alsoProductIds, unlimited: true } : { productId, alsoProductIds, quantity, unlimited: false },
  )

// Contador de aperturas de toda la página: una llave nunca se repite, ni al salir de la página y volver.
let aperturasDelFormulario = 0

export default function CreditPackFormModal({ open, onClose, packId, onSuccess }: CreditPackFormModalProps) {
  const { t, i18n } = useTranslation('creditPacks')
  const { t: tCommon } = useTranslation()
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const isEditing = !!packId

  // Cada apertura lee el paquete con su propia llave: una copia de antes (un guardado propio, «A la venta» desde la lista, otra
  // visita a la página) o una lectura que ya venía en camino nunca se pinta ni se guarda, vaciar un campo no la regresa y no
  // depende del reloj de la computadora (hz:bfb358f8:D1, Codex r4).
  // Abierto desde el inicio, la llave ya nace bien: cambiarla en la primera pintura haría dos lecturas.
  const [apertura, setApertura] = useState(() => (open ? ++aperturasDelFormulario : 0))
  const [estabaAbierto, setEstabaAbierto] = useState(open)
  if (open !== estabaAbierto) {
    setEstabaAbierto(open)
    if (open) setApertura(++aperturasDelFormulario)
  }
  const packQuery = useQuery({
    queryKey: ['credit-pack', venueId, packId, apertura],
    queryFn: () => creditPackService.getCreditPack(venueId, packId!),
    enabled: isEditing && open,
    gcTime: 0,
  })
  const existingPack = packQuery.data
  // Editando, sin el paquete no hay formulario: guardar cambiaría su precio, también en Stripe.
  const lecturaPendiente = isEditing && existingPack === undefined
  // El formulario sólo se enseña (y se guarda) cuando ya tiene lo de ESTA apertura: el paquete leído o, al crear, los
  // valores vacíos. Antes, al abrir otro paquete (o «Crear» después de editar) salía un cuadro con el anterior (Codex r6).
  const fuenteDelFormulario = isEditing ? existingPack : apertura
  const [formularioDe, setFormularioDe] = useState<unknown>()
  const formularioListo = fuenteDelFormulario !== undefined && formularioDe === fuenteDelFormulario

  // Fetch venue products for selector
  const productsQuery = useQuery({
    queryKey: ['products', venueId, 'for-credit-packs'],
    queryFn: async () => {
      const res = await api.get(`/api/v1/dashboard/venues/${venueId}/products?pageSize=200`)
      return res.data?.data || res.data || []
    },
    enabled: !!venueId && open,
  })

  // hz:cf6cbc51:D5: los productos de la sucursal y las clases que el paquete ya trae, aunque no vengan en esa lista: lo elegido
  // siempre se ve y se puede quitar.
  const catalogo = new Map<string, ProductOption>()
  for (const p of [...(productsQuery.data ?? []), ...(existingPack?.items ?? []).flatMap(clasesDelRenglon)]) {
    if (!catalogo.has(p.id)) catalogo.set(p.id, p)
  }
  const claseDe = (id: string): ProductOption => catalogo.get(id) ?? { id, name: '—' }

  const form = useForm<FormValues>({
    defaultValues: {
      name: '',
      description: '',
      price: undefined,
      currency: 'MXN',
      validityDays: null,
      validityStartsOnFirstClass: false,
      maxPerCustomer: null,
      displayOrder: 0,
      items: [{ productIds: [], quantity: 1, unlimited: false }],
      badgeText: '',
      badgeIcon: null,
      active: true,
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  })
  const renglones = form.watch('items')
  // Los renglones tal como se cargaron del paquete: al editar sólo se mandan si la persona tocó alguno (Codex pantallas r1 #5).
  const renglonesCargados = useRef<string | null>(null)
  // El destacado tal como se cargó: sólo se manda si la persona cambió el texto o el ícono.
  const destacadoCargado = useRef<string>(JSON.stringify(['', null]))
  const badgeText = form.watch('badgeText') ?? ''
  const badgeIcon = form.watch('badgeIcon') ?? null
  // Sin texto no hay destacado: los íconos esperan a que se escriba la etiqueta.
  const sinTextoDestacado = !badgeText.trim()
  const IconoDeVistaPrevia = componenteDeIcono(badgeIcon)
  // «Contar desde la primera clase» necesita días: sin ellos el interruptor sale apagado y bloqueado (hz:79185340:D6).
  const diasDeValidez = form.watch('validityDays')
  const sinDiasDeValidez = !(diasDeValidez != null && diasDeValidez > 0)
  // Un renglón que no es clase ni cita (un shake) lo canjea el estudio a mano, y eso también estrena el paquete. Si el producto
  // no está en la lista todavía, no se afirma nada.
  // hz:05efe1a4:D2: el interruptor habla de «clase», de «cita» o de las dos, según lo elegido en todo el paquete.
  const { reserva } = palabrasDelPaquete((renglones ?? []).flatMap(r => r.productIds.map(id => claseDe(id).type)))
  const hayCreditoQueNoEsClase = (renglones ?? []).some(r => r.productIds.some(id => (claseDe(id).type ?? 'CLASS') !== 'CLASS'))
  // hz:cf6cbc51:D5: lo que recibe la clienta, en una frase. Evita guardar seis renglones de 8 (48) queriendo «8 en total»; con un solo
  // renglón de una clase no hace falta.
  const completos = (renglones ?? []).filter(r => r.productIds.length > 0 && (r.unlimited || r.quantity >= 1))
  const contenido =
    (completos.length > 1 || completos.some(r => r.productIds.length > 1)) &&
    contenidoDelPaquete(
      t,
      i18n.language,
      completos.map(r => ({ ...r, nombres: r.productIds.map(id => claseDe(id).name) })),
    )
  const total = completos.length > 1 && !completos.some(r => r.unlimited) && completos.reduce((suma, r) => suma + r.quantity, 0)

  // Reset form when modal opens/closes or pack changes. Antes de pintar, para no enseñar un cuadro vacío entre la carga y el
  // formulario (hz:bfb358f8:D1).
  useLayoutEffect(() => {
    if (!open) return
    if (existingPack) {
      // Un renglón Ilimitado guarda 99,999 por dentro: el formulario no lo enseña ni lo devuelve (D679).
      const items = existingPack.items.map(item => ({
        productIds: [item.productId, ...(item.alsoProductIds ?? [])],
        quantity: item.unlimited ? undefined : item.quantity,
        unlimited: item.unlimited === true,
      }))
      renglonesCargados.current = JSON.stringify(renglonesParaGuardar(items))
      destacadoCargado.current = JSON.stringify([existingPack.badgeText ?? '', existingPack.badgeIcon ?? null])
      form.reset({
        name: existingPack.name,
        description: existingPack.description || '',
        price: existingPack.price,
        currency: existingPack.currency,
        validityDays: existingPack.validityDays || null,
        // Un SERVIDOR viejo no manda el campo: sale apagado. Sin días no puede estar prendido.
        validityStartsOnFirstClass: !!existingPack.validityDays && existingPack.validityStartsOnFirstClass === true,
        maxPerCustomer: existingPack.maxPerCustomer ?? null,
        displayOrder: existingPack.displayOrder,
        items,
        badgeText: existingPack.badgeText ?? '',
        badgeIcon: existingPack.badgeIcon ?? null,
        active: existingPack.active,
      })
      setFormularioDe(existingPack)
    } else if (!isEditing) {
      destacadoCargado.current = JSON.stringify(['', null])
      form.reset({
        name: '',
        description: '',
        price: undefined,
        currency: 'MXN',
        validityDays: null,
        validityStartsOnFirstClass: false,
        maxPerCustomer: null,
        displayOrder: 0,
        items: [{ productIds: [], quantity: 1, unlimited: false }],
        badgeText: '',
        badgeIcon: null,
        active: true,
      })
      setFormularioDe(apertura)
    }
  }, [existingPack, form, open, isEditing, apertura])

  const mutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const {
        active,
        items: renglonesDelFormulario,
        badgeText: textoDestacado,
        badgeIcon: iconoDestacado,
        validityDays: diasDelFormulario,
        validityStartsOnFirstClass: interruptor,
        ...packData
      } = data
      const dias = diasDelFormulario || null
      // Sin días no hay «desde la primera clase» (el SERVIDOR también lo guarda apagado).
      const desdeLaPrimeraClase = dias !== null && interruptor
      const cleaned = {
        ...packData,
        description: packData.description || undefined,
        maxPerCustomer: packData.maxPerCustomer || undefined,
      }
      const items = renglonesParaGuardar(renglonesDelFormulario)
      const texto = (textoDestacado ?? '').trim()
      // Sin texto no hay destacado: el ícono solo no se manda (el SERVIDOR lo rechaza).
      const icono = texto ? (iconoDestacado ?? null) : null
      if (isEditing) {
        // Sin tocar ningún renglón no se mandan: si otra persona cambió los renglones con este formulario abierto, guardar sólo
        // el nombre o el precio no los pisa con los de antes (p. ej. no vuelve a prender un Ilimitado que ella apagó). Un PATCH
        // sin `items` deja los renglones como estén en el SERVIDOR.
        const tocoRenglones = JSON.stringify(items) !== renglonesCargados.current
        // El destacado igual: si cambió el texto o el ícono se mandan LOS DOS juntos (vaciar el texto manda null y null); si no
        // cambió ninguno, no se manda nada y no pisa lo que otra persona haya puesto.
        const tocoDestacado = JSON.stringify([texto, icono]) !== destacadoCargado.current
        return creditPackService.updateCreditPack(venueId, packId!, {
          ...cleaned,
          // Vacía se borra (hz:e8c8a280:D1).
          description: cleaned.description ?? null,
          // Vacíos quitan los días y el máximo: `undefined` no viaja en el PATCH y el SERVIDOR conservaba el de antes (hz:79185340:D6).
          validityDays: dias,
          validityStartsOnFirstClass: desdeLaPrimeraClase,
          // Vacío quita el máximo: `undefined` no viaja en el PATCH y el SERVIDOR conservaba el de antes (hz:bfb358f8:D1).
          maxPerCustomer: cleaned.maxPerCustomer ?? null,
          ...(tocoRenglones ? { items } : {}),
          ...(tocoDestacado ? { badgeText: texto || null, badgeIcon: icono } : {}),
        })
      }
      return creditPackService.createCreditPack(venueId, {
        ...cleaned,
        // Al crear, vacío y apagado no se mandan (el SERVIDOR no acepta null ahí y apagado es lo de siempre).
        ...(dias !== null ? { validityDays: dias } : {}),
        ...(desdeLaPrimeraClase ? { validityStartsOnFirstClass: true } : {}),
        items,
        ...(texto ? { badgeText: texto, ...(icono ? { badgeIcon: icono } : {}) } : {}),
      })
    },
    onSuccess: () => {
      toast({
        title: isEditing ? t('toasts.updateSuccess') : t('toasts.createSuccess'),
      })
      queryClient.invalidateQueries({ queryKey: ['credit-packs', venueId] })
      onSuccess()
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  const onSubmit = (data: FormValues) => {
    mutation.mutate(data)
  }

  return (
    <FullScreenModal
      open={open}
      onClose={onClose}
      // Sin la lectura de esta apertura, el nombre del formulario puede ser el del paquete anterior (Codex r5).
      title={(formularioListo && form.watch('name')) || (isEditing ? t('edit.title') : t('create.title'))}
      contentClassName="bg-muted/30"
      actions={
        <LoadingButton loading={mutation.isPending} disabled={!formularioListo} onClick={form.handleSubmit(onSubmit)} variant="default">
          {mutation.isPending ? tCommon('saving') : t('actions.save')}
        </LoadingButton>
      }
    >
      <NoCerrarMientras guarda={mutation.isPending} />
      {lecturaPendiente && !packQuery.isFetching ? (
        <div className="max-w-2xl mx-auto px-6 py-8">
          <AvisoDeCarga query={packQuery} hayDatos={false} deUnRegistro />
        </div>
      ) : !formularioListo ? (
        // Dentro de la ventana, no la pantalla de carga de toda la app: si el SERVIDOR no contesta, la ✕ sigue a la mano.
        <Spinner size="large" className="mx-auto my-24">
          {tCommon('loading')}
        </Spinner>
      ) : (
        <div className="max-w-2xl mx-auto px-6 py-8">
          <AvisoDeCarga query={packQuery} hayDatos deUnRegistro />
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              {/* Basic Info Card */}
              <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-xl bg-gradient-to-br from-blue-500/20 to-blue-500/5">
                    <Package className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h3 className="font-medium text-sm">{isEditing ? t('edit.title') : t('create.title')}</h3>
                </div>

                <FormField
                  control={form.control}
                  name="name"
                  rules={{ required: { value: true, message: t('form.validation.nameRequired') } }}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('form.fields.name')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('form.placeholders.name')} className="h-12 text-base" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('form.fields.description')}</FormLabel>
                      <FormControl>
                        <Textarea placeholder={t('form.placeholders.description')} className="text-base" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="price"
                    rules={{
                      required: { value: true, message: t('form.validation.priceRequired') },
                      min: { value: 0.01, message: t('form.validation.pricePositive') },
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('form.fields.price')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder={t('form.placeholders.price')}
                            className="h-12 text-base"
                            {...field}
                            value={field.value ?? ''}
                            onChange={e => {
                              const raw = e.target.value
                              // Allow clearing the input. `required` + `min` rules will reject
                              // empty/zero values on submit, so we don't need to backfill here.
                              field.onChange(raw === '' ? (undefined as unknown as number) : parseFloat(raw))
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="currency"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('form.fields.currency')}</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || 'MXN'}>
                          <FormControl>
                            <SelectTrigger className="h-12 text-base">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="MXN">MXN</SelectItem>
                            <SelectItem value="USD">USD</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="validityDays"
                    rules={{
                      validate: (v, values) =>
                        !values.items?.some(item => item.unlimited) || (v != null && v > 0) || t('form.validation.unlimitedNeedsValidity'),
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('form.fields.validityDays')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={0}
                            placeholder={t('form.placeholders.validityDays')}
                            className="h-12 text-base"
                            {...field}
                            value={field.value ?? ''}
                            onChange={e => {
                              const dias = e.target.value ? parseInt(e.target.value) : null
                              field.onChange(dias)
                              // Sin días no hay «desde la primera clase»: se apaga junto con ellos.
                              if (!(dias && dias > 0)) form.setValue('validityStartsOnFirstClass', false)
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="maxPerCustomer"
                    rules={{ validate: v => v == null || v > 0 || t('form.validation.maxPerCustomerPositive') }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('form.fields.maxPerCustomer')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={1}
                            placeholder={t('form.placeholders.maxPerCustomer')}
                            className="h-12 text-base"
                            {...field}
                            value={field.value ?? ''}
                            onChange={e => field.onChange(e.target.value ? parseInt(e.target.value) : null)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="validityStartsOnFirstClass"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-4 rounded-lg border border-input px-3 py-2">
                      <div className="space-y-0.5">
                        <FormLabel>{t('form.fields.validityStartsOnFirstClass', reserva)}</FormLabel>
                        <FormDescription>{t('form.validityStartsOnFirstClassHelp', reserva)}</FormDescription>
                        {hayCreditoQueNoEsClase && (
                          <p className="text-[0.8rem] text-muted-foreground">{t('form.validityStartsOnFirstClassOtherCredit')}</p>
                        )}
                        {sinDiasDeValidez && (
                          <p className="text-[0.8rem] font-medium text-muted-foreground">{t('form.validityStartsOnFirstClassNeedsDays')}</p>
                        )}
                      </div>
                      <FormControl>
                        <Switch
                          data-tour="credit-pack-validity-first-class"
                          checked={field.value === true && !sinDiasDeValidez}
                          onCheckedChange={field.onChange}
                          disabled={sinDiasDeValidez}
                          className="cursor-pointer"
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              {/* Destacar este paquete */}
              <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-gradient-to-br from-amber-500/20 to-amber-500/5">
                    <Star className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <h3 className="font-medium text-sm">{t('form.badgeTitle')}</h3>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="credit-pack-badge-text">{t('form.fields.badgeText')}</Label>
                  <Input
                    id="credit-pack-badge-text"
                    placeholder={t('form.placeholders.badgeText')}
                    maxLength={BADGE_TEXT_MAX}
                    className="h-12 text-base"
                    value={badgeText}
                    onChange={e => form.setValue('badgeText', e.target.value, { shouldDirty: true })}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {CREDIT_PACK_BADGE_ICONS.map(name => {
                      const Icon = BADGE_ICON_COMPONENTS[name]
                      const selected = badgeIcon === name
                      return (
                        <Button
                          key={name}
                          type="button"
                          variant={selected ? 'default' : 'outline'}
                          size="icon"
                          aria-label={t(`form.badgeIcons.${name}`)}
                          aria-pressed={selected}
                          disabled={sinTextoDestacado}
                          aria-disabled={sinTextoDestacado}
                          aria-describedby={sinTextoDestacado ? 'credit-pack-badge-icons-help' : undefined}
                          onClick={() => form.setValue('badgeIcon', selected ? null : name, { shouldDirty: true })}
                        >
                          <Icon className="h-4 w-4" />
                        </Button>
                      )
                    })}
                  </div>
                  {sinTextoDestacado && (
                    <p id="credit-pack-badge-icons-help" className="text-xs text-muted-foreground">
                      {t('form.badgeIconsNeedText')}
                    </p>
                  )}
                </div>

                {badgeText.trim() && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{t('form.badgePreview')}</span>
                    <span
                      data-testid="badge-preview"
                      className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300"
                    >
                      {IconoDeVistaPrevia && <IconoDeVistaPrevia className="h-3.5 w-3.5" />}
                      {badgeText.trim()}
                    </span>
                  </div>
                )}

                <p className="text-xs text-muted-foreground">{t('form.badgeHelp')}</p>
              </div>

              {/* Items Card */}
              <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-gradient-to-br from-purple-500/20 to-purple-500/5">
                      <Package className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    </div>
                    <h3 className="font-medium text-sm">{t('form.fields.items')}</h3>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => append({ productIds: [], quantity: 1, unlimited: false })}
                    className="cursor-pointer"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t('form.fields.addItem')}
                  </Button>
                </div>

                {/* Sin los productos, la lista sólo trae las clases del paquete y parecería completa. Al crear, la lista vacía ya lo dice. */}
                {isEditing && <AvisoDeCarga query={productsQuery} hayDatos />}

                {fields.map((field, index) => {
                  const ilimitado = renglones?.[index]?.unlimited === true
                  const cantidad = renglones?.[index]?.quantity
                  const elegidos = renglones?.[index]?.productIds ?? []
                  const clases = elegidos.map(claseDe).sort((a, b) => porNombre(a.name, b.name))
                  const enOtros = new Set((renglones ?? []).flatMap((r, i) => (i === index ? [] : r.productIds)))
                  const enTotal = clases.every(c => c.type === 'CLASS')
                    ? t(ilimitado ? 'form.sharedUnlimitedClasses' : 'form.sharedTotalClasses', { total: cantidad, n: clases.length })
                    : t(ilimitado ? 'form.sharedUnlimited' : 'form.sharedTotal', { total: cantidad, n: clases.length })
                  return (
                    <div key={field.id} className="space-y-2">
                      {/* Grid with explicit column tracks — guarantees product + quantity sit side-by-side regardless of
                          modal width. Un renglón Ilimitado no tiene cantidad. */}
                      <div
                        className="grid items-start gap-3"
                        style={{
                          gridTemplateColumns: `1fr ${ilimitado ? '' : '96px'} ${fields.length > 1 ? 'auto' : ''}`.trim(),
                        }}
                      >
                        <FormField
                          control={form.control}
                          name={`items.${index}.productIds`}
                          rules={{ required: { value: true, message: t('form.validation.productRequired') } }}
                          render={({ field: f }) => (
                            <FormItem className="min-w-0" data-tour="credit-pack-item-classes">
                              <FormLabel>{t('form.fields.usableFor')}</FormLabel>
                              <FormControl>
                                <MultiSelectCombobox
                                  options={[...catalogo.values()].map(p => {
                                    const enOtro = enOtros.has(p.id) && !elegidos.includes(p.id)
                                    const precio = Number(p.price) > 0 ? `$${Number(p.price).toFixed(2)}` : undefined
                                    return {
                                      value: p.id,
                                      label: p.name,
                                      disabled: enOtro,
                                      description: enOtro ? t('form.inAnotherItem') : precio,
                                    }
                                  })}
                                  selected={clases.map(c => ({ value: c.id, label: c.name }))}
                                  // Se ven por nombre, pero la primera que se eligió sigue siendo la primera (el `productId` del renglón).
                                  onChange={opciones => {
                                    const ids = opciones.map(o => o.value)
                                    f.onChange([...elegidos.filter(id => ids.includes(id)), ...ids.filter(id => !elegidos.includes(id))])
                                  }}
                                  placeholder={t('form.placeholders.usableFor')}
                                  searchPlaceholder={tCommon('search')}
                                  emptyText={tCommon(productsQuery.isError ? 'loadFailure.empty' : 'noResults')}
                                  isLoading={productsQuery.isLoading}
                                  ariaLabel={[t('form.fields.usableFor'), ...clases.map(c => c.name)].join(', ')}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        {!ilimitado && (
                          <FormField
                            control={form.control}
                            name={`items.${index}.quantity`}
                            rules={{
                              validate: (v, values) => {
                                if (values.items?.[index]?.unlimited) return true
                                // Allow clearing — the empty field is rejected here on submit.
                                if (v == null || Number.isNaN(v)) return t('form.validation.quantityRequired')
                                return v >= 1 || t('form.validation.quantityPositive')
                              },
                            }}
                            render={({ field: f }) => (
                              <FormItem>
                                <FormLabel>{t('form.fields.quantity')}</FormLabel>
                                <FormControl>
                                  <Input
                                    type="number"
                                    min={1}
                                    className="h-12 text-base"
                                    {...f}
                                    value={f.value ?? ''}
                                    onChange={e => {
                                      const raw = e.target.value
                                      f.onChange(raw === '' ? undefined : parseInt(raw))
                                    }}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}

                        {fields.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => remove(index)}
                            className="mb-0.5 cursor-pointer self-end"
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        )}
                      </div>

                      {clases.length > 1 && (ilimitado || cantidad >= 1) && <p className="text-xs text-muted-foreground">{enTotal}</p>}

                      <FormField
                        control={form.control}
                        name={`items.${index}.unlimited`}
                        render={({ field: f }) => (
                          <FormItem className="flex items-center justify-between gap-4 rounded-lg border border-input px-3 py-2">
                            <div className="space-y-0.5">
                              <FormLabel>{t('form.fields.unlimited')}</FormLabel>
                              <FormDescription>
                                {t('form.unlimitedHelp', palabrasDelPaquete(clases.map(c => c.type)).reserva)}
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Switch
                                data-tour="credit-pack-item-unlimited"
                                checked={f.value === true}
                                onCheckedChange={f.onChange}
                                className="cursor-pointer"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>
                  )
                })}

                {contenido && (
                  <p className="text-sm font-medium">
                    {total ? t('form.customerGetsSeveral', { contenido, total }) : t('form.customerGets', { contenido }).replace('….', '…')}
                  </p>
                )}
              </div>
            </form>
          </Form>
        </div>
      )}
    </FullScreenModal>
  )
}
