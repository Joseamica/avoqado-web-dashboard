import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Info, ListChecks, Package, Pencil, Plus, Trash2 } from 'lucide-react'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import DnDMultipleSelector, { type Option } from '@/components/draggable-multi-select'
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
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import {
  getModifierGroup,
  getProducts,
  updateModifierGroup,
  archiveModifier,
  assignModifierGroupToProduct,
  removeModifierGroupFromProduct,
} from '@/services/menu.service'
import { Currency } from '@/utils/currency'
import { PermissionGate } from '@/components/PermissionGate'
import type { Modifier } from '@/types'
import CreateModifier from '../createModifier'
import EditModifier from '../EditModifier'
import { cambiarVinculos, fallaronDe, nombresDe, VinculosAMedias } from '../vinculosDelGrupo'

interface ModifiersManagerDialogProps {
  venueId: string
  /** Group being managed, or null when closed. */
  modifierGroupId: string | null
  onClose: () => void
}

type SubView = { kind: 'list' } | { kind: 'create' } | { kind: 'edit'; modifier: Modifier }

type GroupFormValues = {
  name: string
  description: string
  required: boolean
  minSelections: number | undefined
  /** `null` = «Sin máximo» (no `undefined`: react-hook-form lo trata como «sin valor» y deja el de antes). */
  maxSelections: number | null | undefined
  /** La misma opción se puede elegir varias veces (encargo a508f4). Sólo cuenta con máximo mayor a 1. */
  allowRepeat: boolean
  products: Option[]
}

/**
 * Single consolidated editor for a modifier group: group settings, the
 * modifiers inside it (edit / delete / add, by id), and the products that use
 * it — no wizard. Reuses the standalone EditModifier and CreateModifier forms
 * (inventory tracking included).
 */
export function ModifiersManagerDialog({ venueId, modifierGroupId, onClose }: ModifiersManagerDialogProps) {
  const { t } = useTranslation('menu')
  const { t: tCommon } = useTranslation('common')
  const { t: tv } = useTranslation('variants')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [subView, setSubView] = useState<SubView>({ kind: 'list' })
  const [modifierToDelete, setModifierToDelete] = useState<Modifier | null>(null)

  // Los valores del formulario de edición se arman UNA vez por extra abierto (sólo cambia `subView`), no en cada
  // render. Este diálogo se vuelve a renderizar con cada aviso (`useToast` lo suscribe a todos) y, si el objeto
  // fuera nuevo en cada render, EditModifier reiniciaría el formulario: tras un guardado rechazado borraría lo
  // que la persona tecleó y deshabilitaría «Guardar Cambios».
  const editInitialValues = useMemo(
    () =>
      subView.kind === 'edit'
        ? {
            name: subView.modifier.name,
            price: Number(subView.modifier.price ?? 0),
            sku: subView.modifier.sku ?? null,
            durationMin: (subView.modifier as any).durationMin ?? null,
            maxQuantity: subView.modifier.maxQuantity ?? null,
            active: subView.modifier.active ?? true,
            rawMaterialId: subView.modifier.rawMaterialId ?? null,
            rawMaterial: subView.modifier.rawMaterial ?? null,
            quantityPerUnit: Number(subView.modifier.quantityPerUnit) || null,
            unit: (subView.modifier.unit as string | null) ?? null,
            inventoryMode: subView.modifier.inventoryMode ?? null,
            linkedProductId: subView.modifier.linkedProductId ?? null,
            linkedProduct: subView.modifier.linkedProduct ?? null,
          }
        : null,
    [subView],
  )

  const open = !!modifierGroupId

  const groupQuery = useQuery({
    queryKey: ['modifier-group', modifierGroupId, venueId],
    queryFn: () => getModifierGroup(venueId, modifierGroupId!),
    enabled: open && !!venueId,
  })
  const { data: group } = groupQuery

  const productsQuery = useQuery({
    queryKey: ['products', venueId, 'orderBy:name'],
    queryFn: () => getProducts(venueId, { orderBy: 'name' }),
    enabled: open && !!venueId,
  })
  const { data: allProducts } = productsQuery

  // El formulario se llena de las dos lecturas: sin ellas guardar pisaría el obligatorio, el mínimo y el máximo del grupo.
  const lecturaLista = group !== undefined && allProducts !== undefined

  const form = useForm<GroupFormValues>({
    defaultValues: { name: '', description: '', required: false, minSelections: 0, maxSelections: 1, allowRepeat: false, products: [] },
  })
  const watchRequired = form.watch('required')

  const lleno = useRef<string | null>(null)
  // Los productos que sí cambiaron en un guardado a medias, hasta que llegue la lista nueva: el reintento sólo manda los que faltan.
  const yaQuedaron = useRef<{ agregados: string[]; quitados: string[] } | null>(null)
  useEffect(() => {
    yaQuedaron.current = null
  }, [allProducts, modifierGroupId])

  // Sync form when the group (or its product assignments) load
  useEffect(() => {
    if (!group) lleno.current = null
    if (!group || !allProducts) return
    // Una relectura del mismo grupo no borra lo que se está escribiendo, y espera a que lleguen las dos lecturas (hz:3558a552:D2).
    const esElMismo = lleno.current === group.id
    if (esElMismo && (groupQuery.isFetching || productsQuery.isFetching)) return
    lleno.current = group.id
    const guardado: GroupFormValues = {
      name: group.name ?? '',
      description: group.description ?? '',
      required: group.required ?? false,
      minSelections: typeof group.minSelections === 'number' ? group.minSelections : 0,
      // hz:5fad4f26:D10 (Codex r2 #3): sin máximo guardado, un grupo de varias es «Sin máximo» (vacío), no 1; uno de una sola es 1.
      maxSelections: typeof group.maxSelections === 'number' ? group.maxSelections : group.allowMultiple ? null : 1,
      allowRepeat: group.allowRepeat ?? false,
      // Una variante que ya tiene el grupo (lo heredó de su familia) no se quita desde aquí: el server lo rechaza con 409.
      products: allProducts
        .filter(p => p.modifierGroups?.some(mg => mg.groupId === group.id))
        .map(p => ({ label: p.name, value: p.id, fixed: !!p.productGroupId })),
    }
    form.reset(guardado, esElMismo ? { keepDirty: true, keepDirtyValues: true } : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, allProducts])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['modifier-groups', venueId] })
    queryClient.invalidateQueries({ queryKey: ['modifier-group', modifierGroupId, venueId] })
    queryClient.invalidateQueries({ queryKey: ['products', venueId] })
  }

  /**
   * Lo que «Guardar» va a mandar, decidido AL TOCARLO (hz:5fad4f26:D10, Codex r1 #5): una recarga mientras el grupo está en vuelo
   * reinicia el formulario y ya no se sabría qué productos ligar o quitar. `null` si los límites que se ven no cuadran.
   */
  const planDelGuardado = (values: GroupFormValues) => {
    // hz:5fad4f26:D10: sólo lo que se editó (Codex r2 #3 ya lo hacía con «repetir»): reenviar el mínimo y el máximo que trajo un grupo
    // heredado (mínimo 4, máximo 2) hacía que el esquema del SERVIDOR rechazara hasta un cambio de nombre.
    const editado = form.formState.dirtyFields
    const minimo = values.minSelections ?? 0
    // Vacío = «Sin máximo» (Codex r2 #3): deja elegir varias y no hay límite contra el cual comparar el mínimo.
    const maximo = values.maxSelections
    const dejaVarias = maximo == null || maximo > 1
    // Codex r1 #4: al tocar el mínimo o el máximo, los dos números que se ven tienen que cuadrar; el SERVIDOR ya no baja el mínimo solo.
    if ((editado.minSelections || editado.maxSelections) && maximo != null && minimo > maximo) {
      form.setError('minSelections', { message: t('modifiers.editor.minMayorQueMax', { min: minimo, max: maximo }) })
      return null
    }
    const cambiosDelGrupo = {
      ...(editado.name ? { name: values.name.trim() } : {}),
      ...(editado.description ? { description: values.description.trim() } : {}),
      ...(editado.required ? { required: values.required } : {}),
      ...(editado.minSelections ? { minSelections: minimo } : {}),
      // Con el máximo va el mínimo que se ve; a selección única, «repetir» se apaga (si no, reaparecía al volver a subir el máximo).
      ...(editado.maxSelections
        ? { maxSelections: maximo ?? null, allowMultiple: dejaVarias, minSelections: minimo, ...(dejaVarias ? {} : { allowRepeat: false }) }
        : {}),
      // Repetir sólo vale si deja elegir varias; con máximo 1 se guarda apagado.
      ...(editado.allowRepeat ? { allowRepeat: dejaVarias && values.allowRepeat } : {}),
    }
    const desiredIds = editado.products ? values.products.map(p => p.value) : []
    const currentIds = editado.products
      ? (allProducts ?? [])
          .filter(p => p.modifierGroups?.some(mg => mg.groupId === modifierGroupId) && !yaQuedaron.current?.quitados.includes(p.id))
          .map(p => p.id)
          .concat(yaQuedaron.current?.agregados ?? [])
      : []
    return {
      cambiosDelGrupo,
      agregar: desiredIds.filter(id => !currentIds.includes(id)),
      quitar: currentIds.filter(id => !desiredIds.includes(id)),
    }
  }

  // Un solo envío a la vez desde el clic (Codex r1 #6): el botón se apaga hasta el siguiente render, y dos clics seguidos alcanzaban.
  const enviando = useRef(false)

  const saveGroupMutation = useMutation({
    mutationFn: async (plan: NonNullable<ReturnType<typeof planDelGuardado>>) => {
      if (!modifierGroupId) return
      // Primero el grupo y, sólo si el SERVIDOR lo acepta, los productos: a la vez, un grupo rechazado dejaba el vínculo guardado.
      if (Object.keys(plan.cambiosDelGrupo).length > 0) await updateModifierGroup(venueId, modifierGroupId, plan.cambiosDelGrupo)
      // hz:960ee149:D1: sin `displayOrder`. La posición del producto en esta lista no es la del grupo dentro del producto;
      // el orden de los grupos de cada producto se acomoda en su editor.
      await cambiarVinculos([
        ...plan.agregar.map(productId => ({
          productId,
          correr: () => assignModifierGroupToProduct(venueId, productId, { modifierGroupId }),
        })),
        ...plan.quitar.map(productId => ({ productId, correr: () => removeModifierGroupFromProduct(venueId, productId, modifierGroupId) })),
      ])
    },
    onSuccess: () => {
      toast({ title: t('modifiers.toasts.updated'), description: t('modifiers.toasts.saved') })
      form.reset(form.getValues()) // lo guardado ya no cuenta como editado: lo que se escriba desde aquí, sí
      invalidate()
    },
    onError: (error: any, plan) => {
      if (error instanceof VinculosAMedias) {
        const ok = error.quedaron.length ? ` ${t('modifiers.editor.vinculosQuedaron', { ok: nombresDe(error.quedaron, allProducts) })}` : ''
        toast({
          title: t('modifiers.toasts.updateError'),
          description: `${t('modifiers.editor.vinculosAMedias', { fallaron: fallaronDe(error, allProducts) })}${ok}`,
          variant: 'destructive',
        })
        yaQuedaron.current = {
          agregados: plan.agregar.filter(id => error.quedaron.includes(id)),
          quitados: plan.quitar.filter(id => error.quedaron.includes(id)),
        }
        invalidate()
        return
      }
      toast({
        title: t('modifiers.toasts.updateError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
    },
    onSettled: () => {
      enviando.current = false
    },
  })

  const guardarGrupo = () => {
    if (enviando.current) return
    enviando.current = true
    form.handleSubmit(
      values => {
        const plan = planDelGuardado(values)
        if (plan) saveGroupMutation.mutate(plan)
        else enviando.current = false
      },
      () => {
        enviando.current = false
      },
    )()
  }

  // Quitar de más dejaría el producto imposible de vender: lo decide el SERVIDOR (`minimoDelGrupo.ts`, cuenta también las opciones que se
  // repiten) y su motivo sale en el aviso de error (hz:5fad4f26:D10). Contar filas aquí bloqueaba quitar «Roja» con «Verde» repetible.
  const archiveModifierMutation = useMutation({
    mutationFn: (modifierId: string) => archiveModifier(venueId, modifierGroupId!, modifierId),
    onSuccess: () => {
      toast({ title: t('modifiers.editor.deleted'), description: t('modifiers.editor.deletedDesc') })
      invalidate()
      setModifierToDelete(null)
    },
    onError: (error: any) => {
      toast({
        title: t('modifiers.toasts.deleteError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
    },
  })

  const handleClose = () => {
    setSubView({ kind: 'list' })
    onClose()
  }

  const modifiers = group?.modifiers ?? []

  return (
    <FullScreenModal
      open={open}
      onClose={handleClose}
      title={subView.kind === 'edit' ? t('modifiers.editModifier.title') : (group?.name ?? '')}
      subtitle={subView.kind === 'list' ? t('modifiers.editor.subtitle') : group?.name}
      contentClassName="bg-muted/30"
      actions={
        subView.kind === 'list' ? (
          <PermissionGate permission="menu:update">
            <Button
              type="button"
              data-tour="modifier-editor-save"
              disabled={!lecturaLista || !form.formState.isDirty || saveGroupMutation.isPending}
              onClick={guardarGrupo}
            >
              {saveGroupMutation.isPending ? t('modifiers.toasts.saving') : t('modifiers.forms.save')}
            </Button>
          </PermissionGate>
        ) : null
      }
    >
      <NoCerrarMientras guarda={saveGroupMutation.isPending} sePuedeSalir tambienAlAbrir />
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
        {subView.kind === 'create' && modifierGroupId && (
          <div className="rounded-2xl border border-input bg-card p-6">
            <CreateModifier
              venueId={venueId}
              modifierGroupId={modifierGroupId}
              permiteRepetir={!!group?.allowRepeat}
              onBack={() => setSubView({ kind: 'list' })}
              onSuccess={() => {
                invalidate()
                setSubView({ kind: 'list' })
              }}
            />
          </div>
        )}

        {subView.kind === 'edit' && editInitialValues && modifierGroupId && (
          <div className="rounded-2xl border border-input bg-card p-6">
            <EditModifier
              venueId={venueId}
              modifierId={subView.modifier.id}
              modifierGroupId={modifierGroupId}
              permiteRepetir={!!group?.allowRepeat}
              onBack={() => setSubView({ kind: 'list' })}
              onSuccess={() => {
                invalidate()
                setSubView({ kind: 'list' })
              }}
              initialValues={editInitialValues}
            />
          </div>
        )}

        {subView.kind === 'list' && (
          <>
            <AvisoDeCarga query={falloDeCarga(groupQuery) ? groupQuery : productsQuery} hayDatos={lecturaLista} />
            {groupQuery.isLoading || productsQuery.isLoading ? (
              <div className="py-10 text-center text-sm text-muted-foreground">{t('forms.messages.loading')}</div>
            ) : !lecturaLista ? null : (
              <Form {...form}>
                {/* ── Group settings ─────────────────────────────────── */}
                <section className="space-y-4 rounded-2xl border border-input bg-card p-6" data-tour="modifier-editor-group">
                  <div className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-muted-foreground" />
                    <h3 className="font-semibold">{t('modifiers.editor.groupSection')}</h3>
                  </div>

                  <FormField
                    control={form.control}
                    name="name"
                    rules={{
                      required: { value: true, message: t('modifiers.detail.nameRequired') },
                      validate: value => value.trim() !== '' || t('modifiers.detail.nameRequired'),
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('modifiers.detail.groupName')}</FormLabel>
                        <FormControl>
                          <Input className="h-12 text-base" placeholder={t('modifiers.detail.groupNamePlaceholder')} {...field} />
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
                        <FormLabel>{t('forms.description')}</FormLabel>
                        <FormControl>
                          <Input className="h-12 text-base" placeholder={t('modifiers.detail.descriptionPlaceholder')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="required"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border border-input p-3">
                        <div className="space-y-0.5">
                          <FormLabel>{t('modifiers.createGroup.requiredSelection')}</FormLabel>
                          <p className="text-sm text-muted-foreground">{t('modifiers.createGroup.requiredSelectionDesc')}</p>
                        </div>
                        <FormControl>
                          <Switch
                            checked={!!field.value}
                            onCheckedChange={checked => {
                              field.onChange(checked)
                              if (checked && (form.getValues('minSelections') ?? 0) < 1) {
                                form.setValue('minSelections', 1, { shouldDirty: true })
                              }
                            }}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="minSelections"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('modifiers.createGroup.minSelections')}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min={watchRequired ? 1 : 0}
                              className="h-12 text-base"
                              value={field.value ?? ''}
                              onChange={e => {
                                const raw = e.target.value
                                field.onChange(raw === '' ? undefined : parseInt(raw))
                              }}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="maxSelections"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('modifiers.createGroup.maxSelections')}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min={1}
                              className="h-12 text-base"
                              placeholder={t('modifiers.editor.sinMaximo')}
                              value={field.value ?? ''}
                              onChange={e => {
                                const raw = e.target.value
                                field.onChange(raw === '' ? null : parseInt(raw))
                              }}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="allowRepeat"
                    render={({ field }) => {
                      const maximo = form.watch('maxSelections')
                      const dejaVarias = maximo == null || maximo > 1
                      return (
                        <FormItem
                          className="flex flex-row items-center justify-between rounded-lg border border-input p-3"
                          data-tour="modifier-group-allow-repeat"
                        >
                          <div className="space-y-0.5">
                            <FormLabel>{t('modifiers.repeat.label')}</FormLabel>
                            <p className="text-sm text-muted-foreground">
                              {dejaVarias ? t('modifiers.repeat.desc') : t('modifiers.repeat.needsMax')}
                            </p>
                          </div>
                          <FormControl>
                            <Switch checked={dejaVarias && !!field.value} disabled={!dejaVarias} onCheckedChange={field.onChange} />
                          </FormControl>
                        </FormItem>
                      )
                    }}
                  />
                </section>

                {/* ── Modifiers in this group ────────────────────────── */}
                <section className="space-y-3 rounded-2xl border border-input bg-card p-6" data-tour="modifier-editor-list">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ListChecks className="h-4 w-4 text-muted-foreground" />
                      <h3 className="font-semibold">{t('modifiers.editor.subtitle')}</h3>
                    </div>
                    <PermissionGate permission="menu:create">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-tour="modifier-editor-add"
                        onClick={() => setSubView({ kind: 'create' })}
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        {t('modifiers.editor.addModifier')}
                      </Button>
                    </PermissionGate>
                  </div>

                  {modifiers.length === 0 && (
                    <div className="rounded-xl border border-dashed border-input p-8 text-center text-sm text-muted-foreground">
                      {t('modifiers.editor.empty')}
                    </div>
                  )}

                  {modifiers.map(modifier => (
                    <div
                      key={modifier.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSubView({ kind: 'edit', modifier })}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSubView({ kind: 'edit', modifier })
                        }
                      }}
                      className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-input p-4 transition-colors hover:bg-muted/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{modifier.name}</span>
                          {!modifier.active && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                              {t('modifiers.editor.inactive')}
                            </Badge>
                          )}
                          {group?.allowRepeat && modifier.maxQuantity != null && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                              {t('modifiers.repeat.upTo', { count: modifier.maxQuantity })}
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {Number(modifier.price ?? 0) > 0 ? `+ ${Currency(Number(modifier.price))}` : t('modifiers.editor.free')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1" onClick={e => e.stopPropagation()}>
                        <PermissionGate permission="menu:update">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="cursor-pointer"
                            aria-label={t('modifiers.editModifier.title')}
                            onClick={() => setSubView({ kind: 'edit', modifier })}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </PermissionGate>
                        {/* Archivar es `menu:update` en el SERVIDOR. Uno ya archivado se reactiva desde su detalle. */}
                        {modifier.active && (
                          <PermissionGate permission="menu:update">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="cursor-pointer text-destructive hover:text-destructive"
                              aria-label={t('modifiers.actions.delete')}
                              onClick={() => setModifierToDelete(modifier)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </PermissionGate>
                        )}
                      </div>
                    </div>
                  ))}
                </section>

                {/* ── Products using this group ──────────────────────── */}
                <section className="space-y-3 rounded-2xl border border-input bg-card p-6" data-tour="modifier-editor-products">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-muted-foreground" />
                    <h3 className="font-semibold">{t('modifiers.forms.productsUsingGroup')}</h3>
                  </div>
                  <FormField
                    control={form.control}
                    name="products"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <DnDMultipleSelector
                            placeholder={t('modifiers.forms.selectProducts')}
                            // Los extras de una variante se cambian en su familia: sale deshabilitada con la razón.
                            options={(allProducts ?? []).map(p => ({
                              label: p.productGroupId
                                ? `${p.name} (${tv('variante.extrasDesde', { familia: p.productGroupName ?? '' })})`
                                : p.name,
                              value: p.id,
                              disable: !!p.productGroupId,
                            }))}
                            value={field.value}
                            onChange={field.onChange}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </section>
              </Form>
            )}
          </>
        )}
      </div>

      <AlertDialog open={!!modifierToDelete} onOpenChange={isOpen => !isOpen && setModifierToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('modifiers.editor.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('modifiers.editor.deleteDescription', { name: modifierToDelete?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={archiveModifierMutation.isPending}
              onClick={() => modifierToDelete && archiveModifierMutation.mutate(modifierToDelete.id)}
            >
              {archiveModifierMutation.isPending ? t('modifiers.dialogs.delete.deleting') : t('modifiers.dialogs.delete.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FullScreenModal>
  )
}
