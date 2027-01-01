import { getMenuCategory, updateMenuCategory, deleteMenuCategory, getMenus, getProducts } from '@/services/menu.service'
import AlertDialogWrapper from '@/components/alert-dialog'
import { LoadingButton } from '@/components/loading-button'
import { MultiSelectCombobox } from '@/components/multi-select-combobox'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import TimePicker from '@/components/time-picker'
import { ExampleCard } from '@/components/example-card'
import { Separator } from '@/components/ui/separator'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Receipt } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Card as CardShadcn, CardContent as CardContentShadcn } from '@/components/ui/card'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { SatKeyPicker } from '@/components/SatKeyPicker'
import { PrintStationField } from '@/components/PrintStationField'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { textoDelServidor } from '@/utils/apiError'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { loSuyo } from '@/lib/soloLoQueCambio'
import { rechazoAlBorrarCategoria } from './rechazoAlBorrar'
import { AreaDeReportesField } from './components/AreaDeReportesField'
import { claveDeNombre } from './areaDeReportes'
import { salesByCategoryKeys } from '@/services/reports/salesByCategory.service'

/** Los ids de una selección (menús o productos), en orden: con qué se decide si el dueño la cambió. */
const idsDe = (lista: Array<{ value?: string; id?: string }> | undefined) =>
  (lista ?? [])
    .map(x => x.value ?? x.id)
    .sort()
    .join('|')

/**
 * hz:5fad4f26:D11: los productos que el dueño quita con la ✕ pasan a esta categoría (el SERVIDOR la crea o la reusa; mismo
 * nombre que `SIN_CATEGORIA` de avoqado-server, sin mayúsculas ni acentos). En su propia ficha la ✕ no aplica.
 */
const esSinCategoria = (nombre: string | undefined) => claveDeNombre(nombre ?? '') === 'sin categoria'

const nombreLimpio = (valor: unknown) => (typeof valor === 'string' ? valor.trim() : '')
const DIAS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']

/** Nombre, días, horario, estación y claves del SAT como viajan; sirve igual con lo que contesta el SERVIDOR que con el formulario. */
const cuerpoDe = (v: any) => ({
  name: nombreLimpio(v.name),
  availableDays: (v.availableDays ?? []).map((d: any) => d.value ?? d).sort((a: string, b: string) => DIAS.indexOf(a) - DIAS.indexOf(b)),
  availableFrom: v.availableFrom?.trim() || null,
  availableUntil: v.availableUntil?.trim() || null,
  printStationId: v.printStationId ?? null,
  defaultSatProductKey: v.defaultSatProductKey || null,
  defaultSatUnitKey: v.defaultSatUnitKey || null,
})
/** Una hora con la otra de alguien más puede quedar al revés. */
const JUNTOS = [['availableFrom', 'availableUntil']]

// Cada categoría abre su propia ficha desde cero (`key`): al ir de una a otra sin guardar (Atrás, otra ficha) la ruta es la misma y
// React conservaba el formulario, así que un área, unos menús o unos productos elegidos y sin guardar pasaban a la siguiente
// categoría como cambios pendientes (auditoría r5).
export default function CategoryId() {
  const { categoryId } = useParams()
  return <FichaDeCategoria key={categoryId} />
}

function FichaDeCategoria() {
  const { t } = useTranslation('menu')
  const { t: tCfdi } = useTranslation('cfdi')
  const { t: tv } = useTranslation('variants')
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')
  const { categoryId } = useParams()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const { venueId } = useCurrentVenue()
  // Sin permiso se ve apagado, como en Productos (hz:e8fc64b1:D12). Sin saber su puesto (no ha llegado o falló) no: decide el SERVIDOR.
  const { can, role } = useAccess()
  const soloVer = !!role && !can('menu:update')
  const queryClient = useQueryClient()
  const location = useLocation()
  const { toast } = useToast()
  const navigate = useNavigate()

  const getDayLabel = (day: string) => {
    const dayLabels: Record<string, string> = {
      MON: t('forms.daysOfWeek.monday'),
      TUE: t('forms.daysOfWeek.tuesday'),
      WED: t('forms.daysOfWeek.wednesday'),
      THU: t('forms.daysOfWeek.thursday'),
      FRI: t('forms.daysOfWeek.friday'),
      SAT: t('forms.daysOfWeek.saturday'),
      SUN: t('forms.daysOfWeek.sunday'),
    }
    return dayLabels[day] || day
  }

  const { data, isLoading } = useQuery({
    queryKey: ['category', categoryId],
    queryFn: () => getMenuCategory(venueId!, categoryId!),
  })

  const { data: menus, isLoading: isMenusLoading } = useQuery({
    queryKey: ['menus', venueId],
    queryFn: () => getMenus(venueId!),
    enabled: !!venueId,
  })

  const { data: products, isLoading: isProductsLoading } = useQuery({
    queryKey: ['products', venueId, 'orderBy:name'],
    queryFn: () => getProducts(venueId!, { orderBy: 'name' }),
    enabled: !!venueId,
  })
  // Una variante cambia de categoría desde su familia (el server rechaza moverla con 409): no se agrega ni se quita desde aquí.
  const idsDeVariantes = useMemo(() => new Set((products ?? []).filter(p => p.productGroupId).map(p => p.id)), [products])
  const from = (location.state as any)?.from || '/'

  // Área de reportes (hz:5fad4f26:D1): lo último que dijo el SERVIDOR. La ficha sólo manda el área si el dueño la cambió respecto
  // de esto: una ficha abierta desde antes no le borra a otro gerente el área que puso mientras tanto.
  const areaGuardada = useRef<string | null>(null)
  // Lo mismo con sus menús y sus productos (auditoría r2): antes la ficha los reenviaba en CADA guardado, y guardar sólo el área
  // con una ficha abierta desde antes regresaba la categoría a un menú del que otro gerente la había quitado, o un producto que
  // ya había movido. Se guardan los ids que tiene el servidor; viajan sólo si el dueño los cambió.
  const menusGuardados = useRef<string | null>(null)
  const productosGuardados = useRef<string | null>(null)
  // Y con el nombre, los días, el horario, la estación y las claves del SAT (hz:8095744c:D15).
  const guardado = useRef<Record<string, unknown> | null>(null)
  // Lo que se mandó y no se supo si entró: sigue viajando aunque se regrese a como estaba.
  const enDuda = useRef(new Set<string>())

  const saveCategory = useMutation({
    mutationFn: async (formValues: Record<string, any>) => {
      return await updateMenuCategory(venueId!, categoryId!, formValues)
    },
    onSuccess: (guardada, enviado) => {
      // Lo que este guardado sí mandó ya es lo que tiene el servidor.
      Object.keys(enviado).forEach(campo => enDuda.current.delete(campo))
      guardado.current = { ...guardado.current, ...enviado }
      if ('avoqadoMenus' in enviado) menusGuardados.current = idsDe(enviado.avoqadoMenus)
      // De los productos sólo viajan los agregados y los quitados: el servidor tiene los de antes con ese cambio.
      if ('avoqadoProducts' in enviado || 'removedProductIds' in enviado) {
        const ids = new Set((productosGuardados.current ?? '').split('|').filter(Boolean))
        for (const id of enviado.removedProductIds ?? []) ids.delete(id)
        for (const p of enviado.avoqadoProducts ?? []) ids.add(p.value)
        productosGuardados.current = idsDe([...ids].map(value => ({ value })))
      }
      toast({
        title: t('categoryDetail.toasts.saved'),
        description: t('categories.toasts.saved'),
      })
      // El área como quedó guardada (pudo reusar una equivalente: «panaderia» → «Panadería») sale de la RESPUESTA del guardado.
      if (guardada && 'reportArea' in guardada) {
        areaGuardada.current = guardada.reportArea ?? null
        form.setValue('reportArea', areaGuardada.current)
      }
      // «Ventas por categoría» agrupa por área y guarda su respuesta 5 minutos: se vuelve a pedir (también su descarga).
      queryClient.invalidateQueries({ queryKey: salesByCategoryKeys.all })
      queryClient.invalidateQueries({ queryKey: ['category', categoryId] }) // Refetch product data
      // El nombre pudo cambiar: las listas que lo enseñan (Categorías, la ficha del menú, los selectores) se vuelven a pedir.
      for (const lista of ['categories', 'menu-categories', 'menuCategories']) {
        queryClient.invalidateQueries({ queryKey: [lista, venueId] })
      }
    },
    onError: (error: any, enviado) => {
      if (esRespuestaDudosa(error)) {
        Object.keys(enviado).forEach(campo => enDuda.current.add(campo))
        queryClient.invalidateQueries({ queryKey: ['category', categoryId] }) // que la ficha diga si entró
      }
      toast({
        title: t('forms.messages.saveError'),
        description: textoDelServidor(error) ?? t('forms.messages.saveErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  const toggleActive = useMutation({
    mutationFn: async (active: boolean) => {
      return await updateMenuCategory(venueId!, categoryId!, { active })
    },
    onSuccess: (_, newActiveState) => {
      toast({
        title: newActiveState ? t('categoryDetail.toasts.activated') : t('categoryDetail.toasts.paused'),
        description: newActiveState ? t('categoryDetail.toasts.activatedDesc') : t('categoryDetail.toasts.pausedDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['category', categoryId] })
      form.setValue('active', newActiveState) // Update form state
    },
    onError: (error: unknown, enviado) => {
      form.setValue('active', !enviado) // el botón ya enseñaba lo enviado: vuelve a lo de antes del toque
      toast({
        title: t('categoryDetail.toasts.statusError'),
        description: textoDelServidor(error) ?? t('categoryDetail.toasts.statusErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Un solo envío por confirmación: con doble clic salían dos DELETE y dos avisos (prueba del banco, encargo 08cc59).
  const borrando = useRef(false)
  const deleteCategory = useMutation({
    mutationFn: async () => {
      await deleteMenuCategory(venueId!, categoryId!)
    },
    onSuccess: () => {
      toast({
        title: t('categoryDetail.toasts.deleted'),
        description: t('categoryDetail.toasts.deletedDesc'),
      })
      navigate(from)
    },
    // Encargo 08cc59: sin esto, un rechazo del servidor (productos o subcategorías) cerraba la ventana sin decir nada.
    onError: (error: unknown) => {
      toast({
        title: t('categoryDetail.deleteBlocked.title'),
        description: rechazoAlBorrarCategoria(error, data?.name ?? '', t),
        variant: 'destructive',
      })
    },
  })

  const form = useForm({})

  // La miga de pan enseña el nombre de la categoría, no su id interno.
  useEffect(() => {
    if (categoryId && data?.name) setCustomSegment(categoryId, data.name)
    return () => {
      if (categoryId) clearCustomSegment(categoryId)
    }
  }, [categoryId, clearCustomSegment, data?.name, setCustomSegment])

  // Initialize form with server data when it loads
  useEffect(() => {
    if (data) {
      form.setValue('active', data.active ?? true)
      // Lo que esta persona cambió se queda, salvo que el servidor ya diga eso mismo; lo demás enseña lo de hoy.
      const hoy: Record<string, unknown> = cuerpoDe(data)
      const antes = guardado.current
      const nada = new Set<string>()
      const suyo = antes ? loSuyo(hoy, loSuyo(antes, cuerpoDe(form.getValues()), enDuda.current, JUNTOS), nada, JUNTOS) : {}
      const cambiaron = antes ? loSuyo(antes, hoy, nada, JUNTOS) : {}
      for (const campo of Object.keys(hoy)) {
        if (campo in suyo) continue
        if (campo in cambiaron) enDuda.current.delete(campo) // la lectura ya trae lo que se mandó
        form.setValue(
          campo,
          campo === 'availableDays'
            ? (hoy.availableDays as string[]).map(day => ({ label: day, value: day, disabled: false })) // su texto se pone al pintar
            : ((data as any)[campo] ?? (campo.startsWith('available') ? '' : null)),
        )
      }
      guardado.current = hoy
      // Área de reportes (hz:5fad4f26:D1): la del servidor, que es contra la que se decide si el dueño la cambió. Si el dueño ya
      // eligió otra y aún no guarda, se conserva al volver a leer la ficha: basta que otro gerente cree un área en otra categoría
      // para que la ficha llegue distinta (`reportAreas`), y antes eso regresaba el campo a lo guardado (auditoría r4). Como con
      // los menús: si el servidor ya dice lo mismo que eligió, deja de ser un cambio pendiente.
      const areaDeHoy = data.reportArea ?? null
      const areaEnLaFicha = form.getValues('reportArea') as string | null | undefined // sin valor: la primera lectura
      const areaPendiente = areaEnLaFicha !== undefined && areaEnLaFicha !== areaGuardada.current && areaEnLaFicha !== areaDeHoy
      if (areaGuardada.current !== areaDeHoy) enDuda.current.delete('reportArea')
      areaGuardada.current = areaDeHoy
      if (!areaPendiente) form.setValue('reportArea', areaDeHoy)
      // Menús y productos: mientras el dueño no los toque, la ficha sigue al servidor (si otro gerente los cambió y la ficha se
      // vuelve a leer, enseña lo de hoy y no lo reenvía). Si ya los cambió aquí, se respeta lo que eligió… salvo que el servidor
      // ya diga ESO MISMO (otro gerente hizo el mismo cambio): entonces dejó de ser un cambio pendiente, la referencia se pone al
      // día y la ficha vuelve a seguir al servidor. Si no, el siguiente guardado reenviaba esa selección vieja y deshacía lo que
      // el otro gerente hubiera cambiado después (auditoría r3).
      const deHoy = {
        avoqadoMenus: data.menus?.map(m => ({ label: m.menu.name, value: m.menu.id, disabled: false })) || [],
        avoqadoProducts: data.products?.map(product => ({ label: product.name, value: product.id, disabled: false })) || [],
      }
      for (const [campo, guardados] of [
        ['avoqadoMenus', menusGuardados],
        ['avoqadoProducts', productosGuardados],
      ] as const) {
        const enLaFicha = form.getValues(campo) // sin valor: el campo aún no se pinta y nacerá con lo de hoy
        const idsDeHoy = idsDe(deHoy[campo])
        const cambioPendiente =
          enLaFicha !== undefined && guardados.current !== null && idsDe(enLaFicha) !== guardados.current && idsDe(enLaFicha) !== idsDeHoy
        if (cambioPendiente) continue
        if (guardados.current !== idsDeHoy) enDuda.current.delete(campo)
        guardados.current = idsDeHoy
        if (enLaFicha !== undefined) form.setValue(campo, deHoy[campo])
      }
    }
  }, [data, form])

  // Las reglas del alta (3 a 30) valen para un nombre NUEVO. El que ya está guardado pasa como esté: una categoría importada
  // con nombre corto o largo no debe impedir guardar el resto de su ficha.
  const validarNombre = (valor: unknown) => {
    const nombre = nombreLimpio(valor)
    if (!nombre) return t('forms.validation.nameRequired')
    if (nombre === (data?.name ?? '').trim()) return true
    if (nombre.length < 3) return t('forms.validation.nameMinLength')
    if (nombre.length > 30) return t('forms.validation.nameMaxLength')
    return true
  }

  function onSubmit({
    reportArea: areaElegida = null,
    avoqadoMenus: menusElegidos,
    avoqadoProducts: productosElegidos,
    ...formValues
  }: any) {
    // Del formato del selector al del servidor.
    const elegidos = (lista: any[] | undefined) =>
      lista?.map((x: any) => ({ value: x.value || x.id, label: x.label || x.name, disabled: x.disabled || false })) || []
    const menus = elegidos(menusElegidos)
    const productos = elegidos(productosElegidos)
    // De los productos viajan SÓLO los que el dueño agregó y los que quitó con la ✕ (el servidor los pasa a «Sin categoría»). Los que
    // quedan no: reenviarlos regresaba a esta categoría lo que otra persona sacó con la ficha abierta desde antes (auditoría r1), y
    // lo que otra persona agregó mientras tanto no está en ninguna de las dos listas y no se toca.
    const guardados = (productosGuardados.current ?? '').split('|').filter(Boolean)
    const quedan = new Set(productos.map(p => p.value))
    const quitados = guardados.filter(id => !quedan.has(id))
    const agregados = productos.filter(p => !guardados.includes(p.value))
    const enPantalla = cuerpoDe(formValues)
    // Todo viaja SÓLO si el dueño lo cambió respecto de lo que tiene el servidor: lo que no viaja, el servidor no lo toca. «Activa» no va aquí:
    // su botón se guarda solo.
    const cambios = {
      ...loSuyo(guardado.current ?? {}, enPantalla, enDuda.current, JUNTOS),
      ...(enDuda.current.has('avoqadoMenus') || idsDe(menus) !== menusGuardados.current ? { avoqadoMenus: menus } : {}),
      ...(agregados.length > 0 ? { avoqadoProducts: agregados } : {}),
      ...(quitados.length > 0 ? { removedProductIds: quitados } : {}),
      // Área de reportes: null = quitarla. Con texto, el servidor reusa la equivalente que ya exista.
      ...(enDuda.current.has('reportArea') || areaElegida !== areaGuardada.current ? { reportArea: areaElegida } : {}),
    }

    // Validate time range - availableFrom should be before availableUntil
    if (enPantalla.availableFrom && enPantalla.availableUntil) {
      const fromTime = enPantalla.availableFrom.split(':').map(Number)
      const untilTime = enPantalla.availableUntil.split(':').map(Number)

      const fromMinutes = fromTime[0] * 60 + fromTime[1]
      const untilMinutes = untilTime[0] * 60 + untilTime[1]

      if (fromMinutes >= untilMinutes) {
        toast({
          title: t('forms.messages.invalidSchedule'),
          description: t('forms.messages.invalidScheduleDesc'),
          variant: 'destructive',
        })
        return // Don't submit if time range is invalid
      }
    }

    saveCategory.mutate(cambios)
  }

  if (isLoading || isMenusLoading || isProductsLoading) {
    return (
      <div className="p-4">
        <div className="flex flex-row justify-between">
          <div className="space-x-4 flex-row-center">
            <Link to={from}>
              <ArrowLeft />
            </Link>
            <Skeleton className="h-6 w-32" />
          </div>
          <div className="space-x-3 flex-row-center">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
        <Separator marginBottom="4" marginTop="2" />
        <div className="space-y-6">
          <div>
            <Skeleton className="h-4 w-64 mb-2" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div>
            <Skeleton className="h-4 w-56 mb-2" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Skeleton className="h-4 w-32 mb-2" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div>
              <Skeleton className="h-4 w-32 mb-2" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
          <div>
            <Skeleton className="h-4 w-36 mb-2" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      </div>
    )
  }

  const sinCategoria = esSinCategoria(data?.name)
  const enElServidor = new Set((data?.products ?? []).map(p => p.id))
  // No se quitan aquí: las variantes y, en «Sin categoría», los que ya tiene (no hay a dónde mandarlos; uno recién agregado sí).
  const noSeQuita = (id: string) => idsDeVariantes.has(id) || (sinCategoria && enElServidor.has(id))

  return (
    <div className="px-4 pb-4">
      {/* Pegado debajo de las pestañas del menú (h-14), como en la página del producto (hz:0f92f3e4:D4). */}
      <div className="md:sticky top-14 z-10 -mx-4 flex flex-wrap justify-between gap-2 border-b border-border bg-background px-4 pt-4 pb-2">
        <div className="space-x-4 flex-row-center">
          <Link to={from}>
            <ArrowLeft />
          </Link>
          <span>{data.name}</span>
        </div>
        <div className="space-x-3 flex-row-center ">
          <Button
            variant={form.watch('active') ? 'default' : 'secondary'}
            size="sm"
            disabled={soloVer || toggleActive.isPending}
            onClick={() => {
              const currentActive = form.getValues('active')
              const newActiveState = !currentActive
              form.setValue('active', newActiveState) // Optimistic update
              toggleActive.mutate(newActiveState)
            }}
          >
            {toggleActive.isPending ? '...' : form.watch('active') ? t('forms.labels.active') : t('forms.labels.inactive')}
          </Button>
          {(!role || can('menu:delete')) && (
            <AlertDialogWrapper
              triggerTitle={t('categoryDetail.buttons.delete')}
              title={t('categoryDetail.dialogs.deleteTitle')}
              // description="Al eliminar el producto, no podrás recuperarlo."
              message={t('categoryDetail.dialogs.deleteMessage')}
              rightButtonLabel={t('categoryDetail.buttons.delete')}
              rightButtonVariant="default"
              onRightButtonClick={() => {
                if (borrando.current) return
                borrando.current = true
                deleteCategory.mutate(undefined, {
                  onSettled: () => {
                    borrando.current = false
                  },
                })
              }}
            />
          )}
          {!soloVer && (
            <LoadingButton
              disabled={!form.formState.isDirty || saveCategory.isPending}
              loading={saveCategory.isPending}
              onClick={form.handleSubmit(onSubmit)}
              variant="default"
            >
              {saveCategory.isPending ? t('categoryDetail.buttons.saving') : t('categoryDetail.buttons.save')}
            </LoadingButton>
          )}
        </div>
      </div>
      <div className="mt-8">
        {soloVer && (
          <p role="note" className="mb-6 rounded-xl border border-input bg-muted p-4 text-sm">
            {t('soloVer')}
          </p>
        )}
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <fieldset disabled={soloVer} className="min-w-0 space-y-6 [&:disabled_button]:pointer-events-none">
              {/* Print station default — self-hides (incl. its own card) when the venue has no active stations */}
              <PrintStationField
                venueId={venueId}
                namespace="menu"
                value={form.watch('printStationId') as string | null}
                onChange={val => form.setValue('printStationId', val, { shouldDirty: true })}
              />

              {/* Datos fiscales (CFDI) — only for venues with the CFDI feature */}
              {hasCfdi && (
                <CardShadcn className="border-border/60" data-tour="category-sat-keys">
                  <CardContentShadcn className="space-y-4 pt-6">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-primary/10">
                        <Receipt className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold">{tCfdi('satKeys.sectionTitle')}</p>
                        <p className="text-xs text-muted-foreground">{tCfdi('satKeys.categorySectionDescription')}</p>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-sm font-medium">{tCfdi('satKeys.defaultProductKey')}</Label>
                        <SatKeyPicker
                          disabled={soloVer}
                          type="product"
                          venueId={venueId}
                          value={(form.watch('defaultSatProductKey') as string | null) ?? null}
                          onChange={key => form.setValue('defaultSatProductKey', key, { shouldDirty: true })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-sm font-medium">{tCfdi('satKeys.defaultUnitKey')}</Label>
                        <SatKeyPicker
                          disabled={soloVer}
                          type="unit"
                          venueId={venueId}
                          value={(form.watch('defaultSatUnitKey') as string | null) ?? null}
                          onChange={key => form.setValue('defaultSatUnitKey', key, { shouldDirty: true })}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">{tCfdi('satKeys.inheritHint')}</p>
                  </CardContentShadcn>
                </CardShadcn>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-6">
                <CardShadcn className="border-border/60">
                  <CardContentShadcn className="space-y-6 pt-6">
                    <FormField
                      control={form.control}
                      name="name"
                      defaultValue={data.name ?? ''}
                      rules={{ validate: validarNombre }}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('forms.name')}</FormLabel>
                          <FormControl>
                            <Input
                              placeholder={t('forms.labels.enterName')}
                              className="max-w-96"
                              autoComplete="off"
                              {...field}
                              value={field.value ?? ''}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="avoqadoMenus"
                      defaultValue={
                        data.menus?.map(m => ({
                          label: m.menu.name,
                          value: m.menu.id,
                          disabled: false,
                        })) || []
                      }
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('forms.labels.menusForCategory')}</FormLabel>
                          <FormControl>
                            <MultiSelectCombobox
                              disabled={soloVer}
                              options={(menus ?? []).map((menu: any) => ({
                                label: menu.name,
                                value: menu.id,
                              }))}
                              selected={(field.value || []).map((m: any) => ({ label: m.label, value: m.value }))}
                              onChange={value => field.onChange(value)}
                              placeholder={t('forms.labels.selectMenus')}
                              emptyText={t('forms.labels.noMoreMenus')}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="avoqadoProducts"
                      defaultValue={
                        data.products?.map(product => ({
                          label: product.name,
                          value: product.id,
                          disabled: false,
                        })) || []
                      }
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('forms.labels.addProductsToCategory')}</FormLabel>
                          <FormControl>
                            <MultiSelectCombobox
                              disabled={soloVer}
                              options={(products ?? []).map(product => ({
                                label: product.productGroupId
                                  ? `${product.name} (${tv('variante.seCambiaDesde', { familia: product.productGroupName ?? '' })})`
                                  : product.name,
                                value: product.id,
                                disabled: noSeQuita(product.id),
                              }))}
                              selected={(field.value || []).map((p: any) => ({
                                label: p.label,
                                value: p.value,
                                disabled: noSeQuita(p.value),
                              }))}
                              onChange={value => field.onChange(value)}
                              placeholder={t('forms.labels.selectProducts')}
                              emptyText={t('forms.labels.noMoreProducts')}
                            />
                          </FormControl>
                          <FormDescription>
                            {sinCategoria
                              ? t('categoryDetail.products.cannotRemoveFromUncategorized')
                              : data.active === false
                                ? t('categoryDetail.products.removedFromPaused')
                                : t('categoryDetail.products.removedGoToUncategorized')}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 gap-4">
                      <FormField
                        control={form.control}
                        name="availableFrom"
                        defaultValue={data.availableFrom || ''}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('forms.availableFrom')}</FormLabel>
                            <FormControl>
                              <TimePicker
                                value={field.value}
                                onChange={field.onChange}
                                placeholder={t('categoryDetail.placeholders.selectStartTime')}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="availableUntil"
                        defaultValue={data.availableUntil || ''}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('forms.availableUntil')}</FormLabel>
                            <FormControl>
                              <TimePicker
                                value={field.value}
                                onChange={field.onChange}
                                placeholder={t('categoryDetail.placeholders.selectEndTime')}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    {/* Time range validation message */}
                    {(() => {
                      const fromValue = form.watch('availableFrom')
                      const untilValue = form.watch('availableUntil')

                      if (fromValue && untilValue) {
                        const fromTime = fromValue.split(':').map(Number)
                        const untilTime = untilValue.split(':').map(Number)
                        const fromMinutes = fromTime[0] * 60 + fromTime[1]
                        const untilMinutes = untilTime[0] * 60 + untilTime[1]

                        if (fromMinutes >= untilMinutes) {
                          return (
                            <div className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md p-2">
                              ⚠️ {t('forms.messages.invalidScheduleDesc')}
                            </div>
                          )
                        }
                      }
                      return null
                    })()}

                    <FormField
                      control={form.control}
                      name="availableDays"
                      defaultValue={
                        data.availableDays?.map(day => ({
                          label: getDayLabel(day),
                          value: day,
                          disabled: false,
                        })) || []
                      }
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('categoryDetail.labels.availableDays')}</FormLabel>
                          <FormControl>
                            <MultiSelectCombobox
                              disabled={soloVer}
                              options={[
                                { label: t('forms.daysOfWeek.monday'), value: 'MON' },
                                { label: t('forms.daysOfWeek.tuesday'), value: 'TUE' },
                                { label: t('forms.daysOfWeek.wednesday'), value: 'WED' },
                                { label: t('forms.daysOfWeek.thursday'), value: 'THU' },
                                { label: t('forms.daysOfWeek.friday'), value: 'FRI' },
                                { label: t('forms.daysOfWeek.saturday'), value: 'SAT' },
                                { label: t('forms.daysOfWeek.sunday'), value: 'SUN' },
                              ]}
                              selected={(field.value || []).map((d: any) => ({ label: getDayLabel(d.value), value: d.value }))}
                              onChange={value => field.onChange(value)}
                              placeholder={t('categoryDetail.placeholders.selectDays')}
                              emptyText={t('categoryDetail.placeholders.noMoreDays')}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </CardContentShadcn>
                </CardShadcn>

                <ExampleCard title={t('modifiers.createGroup.examples.previewTitle')}>
                  <div className="space-y-3">
                    <p className="text-sm font-semibold">{data.name}</p>
                    <div className="space-y-1">
                      <p className="text-xs font-medium">{t('categoryDetail.sections.availability')}</p>
                      {form.watch('availableFrom') && form.watch('availableUntil') && (
                        <p className="text-xs text-muted-foreground">
                          {form.watch('availableFrom')} - {form.watch('availableUntil')}
                        </p>
                      )}
                      {form.watch('availableDays') && form.watch('availableDays').length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {form.watch('availableDays').map((day: any) => (
                            <span key={day.value} className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                              {getDayLabel(day.value)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </ExampleCard>
              </div>

              {/* Reportes — el área de la categoría (opcional, sólo para reportes). No está en el alta: sólo en la ficha. */}
              <AreaDeReportesField
                venueId={venueId}
                areasDelNegocio={data?.reportAreas}
                value={form.watch('reportArea') as string | null}
                onChange={area => form.setValue('reportArea', area, { shouldDirty: true })}
              />
            </fieldset>
          </form>
        </Form>
      </div>
    </div>
  )
}
