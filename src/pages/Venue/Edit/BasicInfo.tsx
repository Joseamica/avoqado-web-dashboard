import api from '@/api'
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { SuspendedPlanNote } from '@/components/billing/SuspendedPlanNote'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { ToastAction } from '@/components/ui/toast'
import { AddressAutocomplete, type PlaceDetails } from '@/components/address-autocomplete'
import { useToast } from '@/hooks/use-toast'
import { useAccess } from '@/hooks/use-access'
import { isDemoVenueStatus } from '@/types/superadmin'
import { zodResolver } from '@hookform/resolvers/zod'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { consultaDeLaSucursal, PLAZO_DE_LA_SUCURSAL_MS } from '@/lib/consultaDeLaSucursal'
import { detalleNoCargo, falloDeCarga } from '@/lib/falloDeCarga'
import { ArrowLeft, AlertCircle, FileText, Loader2, Clock } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import countryList from 'react-select-country-list'
import { z } from 'zod'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from 'react-i18next'
import { TimezoneCombobox } from '@/components/timezone-combobox'
import { useVenueEditActions } from '../VenueEditLayout'
import { BusinessType } from '@/types'
import type { FieldErrors } from 'react-hook-form'
import { CashReconciliationSetting } from './components/CashReconciliationSetting'
import { CashRoundingSetting } from './components/CashRoundingSetting'
import { ExchangesSetting, StoreCreditSetting } from './components/ExchangesSetting'
import { ManagerPinOverrideSetting } from './components/ManagerPinOverrideSetting'
import { CorteQueCuadraSetting } from './components/CorteQueCuadraSetting'
import { DiscountReasonsSetting } from './components/DiscountReasonsSetting'

const LEGACY_BUSINESS_TYPE_MAP: Record<string, BusinessType> = {
  HOTEL_RESTAURANT: BusinessType.HOTEL,
  FITNESS_STUDIO: BusinessType.FITNESS,
}

const BUSINESS_TYPE_VALUES = new Set(Object.values(BusinessType))

function coerceBusinessType(value: unknown): BusinessType {
  if (typeof value !== 'string') return BusinessType.RESTAURANT
  const normalized = value.trim()
  if (!normalized) return BusinessType.RESTAURANT
  if (normalized in LEGACY_BUSINESS_TYPE_MAP) {
    return LEGACY_BUSINESS_TYPE_MAP[normalized]
  }
  if (BUSINESS_TYPE_VALUES.has(normalized as BusinessType)) {
    return normalized as BusinessType
  }
  return BusinessType.RESTAURANT
}

function coerceNullableNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

// hz:a3cf9914:D31 (Codex r3 #4): los datos sólo son obligatorios para quien puede llenarlos. Un ADMIN sin «Editar datos de la sucursal»
// que cambia la zona horaria no se queda trabado por un código postal vacío en un campo apagado (no se manda: no cambió).
// Codex r5 #4: dirección, ciudad, estado y código postal son opcionales, como en el alta de la sucursal (onboarding.schema.ts): una
// sucursal que nació sin ellos se puede renombrar sin inventarlos. Facturación revisa el código postal en su propia lista.
// Codex r7 #2: el nombre que ya estaba guardado pasa aunque sea corto (el alta acepta dos letras); la regla sólo frena uno nuevo.
/** hz:a3cf9914:D31: los datos de la sucursal («Editar datos de la sucursal»); lo demás del guardado pide venues:manage. */
const CAMPOS_DE_DATOS = new Set<string>(['name', 'address', 'city', 'state', 'country', 'zipCode', 'latitude', 'longitude'])

const basicInfoFormSchema = (t: (key: string) => string, puedeEditarDatos = true, nombreGuardado = '') =>
  z.object({
    // Required fields
    name: puedeEditarDatos
      ? z.string().refine(v => v.length >= 3 || (nombreGuardado !== '' && v === nombreGuardado), { message: t('edit.validation.nameMin') })
      : z.string(),
    address: z.string(),
    city: z.string(),
    state: z.string(),
    country: puedeEditarDatos
      ? z
          .string()
          .min(1, { message: t('edit.validation.country') })
          .default('MX')
      : z.string().default('MX'),
    zipCode: z.string(),

    // Optional fields
    type: z.preprocess(value => coerceBusinessType(value), z.nativeEnum(BusinessType)).default(BusinessType.RESTAURANT),
    operationalRole: z.enum(['STORE', 'CEDIS', 'HYBRID']).default('STORE'),
    salesEnabled: z.boolean().default(true),
    timezone: z.string().default('America/Mexico_City'),
    currency: z.string().default('MXN'),
    latitude: z.preprocess(coerceNullableNumber, z.number().nullable().optional()),
    longitude: z.preprocess(coerceNullableNumber, z.number().nullable().optional()),
    enableShifts: z.boolean().default(true).optional(),
    requireClockInPhoto: z.boolean().default(false).optional(),
    // Propiedad de mesa (PRO): solo el mesero dueño modifica/cierra sus mesas.
    enforceTableOwnership: z.boolean().default(false).optional(),
    // Auto Clock-Out settings
    autoClockOutEnabled: z.boolean().default(false).optional(),
    autoClockOutTime: z.string().nullable().optional(),
    maxShiftDurationEnabled: z.boolean().default(false).optional(),
    maxShiftDurationHours: z.number().min(1).max(24).default(12).optional(),
    // Asistencia (fase 2). Independiente de enableShifts: caja y reloj son rieles distintos.
    attendanceEnabled: z.boolean().default(true).optional(),
    attendanceGraceMinutes: z.number().min(0).max(120).default(10).optional(),
    attendanceLateAlertEnabled: z.boolean().default(false).optional(),
    // Turnos rotativos (fase 1 "como Sesame"). Apagado de fábrica; sólo cuenta si está prendido.
    rotatingShiftsEnabled: z.boolean().default(false).optional(),
  })

type BasicInfoFormValues = z.infer<ReturnType<typeof basicInfoFormSchema>>

/** ¿Lo que viajó es lo que el SERVIDOR tiene? Si no viajó nada, no hay qué confirmar. Las coordenadas se leen como texto, con 8 decimales. */
const quedoGuardado = (enviado: Record<string, unknown>, leida: Record<string, unknown>) => {
  const campos = Object.entries(enviado)
  const igual = (valor: unknown, leido: unknown) =>
    typeof valor === 'number' ? Number(leido).toFixed(8) === valor.toFixed(8) : String(leido ?? '') === String(valor ?? '')
  return campos.length > 0 && campos.every(([campo, valor]) => igual(valor, leida[campo]))
}

/** El aviso va arriba y la persona puede estar hasta abajo: sin esto vería los campos apagados sin saber por qué. */
const ponerALaVista = (aviso: HTMLDivElement | null) => aviso?.scrollIntoView?.({ block: 'center' })

function BasicInfoSkeleton() {
  return (
    <div className="container mx-auto pt-6 pb-20 px-3 md:px-4 grow overflow-auto">
      <div className="max-w-2xl">
        <Skeleton className="h-7 w-48 mb-2" />
        <Skeleton className="h-0.5 w-full mb-6" />

        <div className="space-y-4">
          {[...Array(9)].map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function BasicInfo() {
  const { t } = useTranslation(['venue', 'common'])
  const { venueId, venueSlug: _venueSlug, fullBasePath } = useCurrentVenue()
  const { can, role } = useAccess()
  const canEdit = can('venues:update') // ajustes que guardan en /settings (turnos, mesas, caja…)
  // hz:a3cf9914:D31 (Codex r6 #2): quien entra sólo con «Editar datos de la sucursal» no lee la configuración (la ficha no la trae):
  // el bloque de ajustes de operación no se pinta, en vez de enseñarlo apagado con valores que no son los suyos.
  const veAjustes = canEdit || can('venues:read')
  // hz:f32fb920:D6: borrar, suspender y los ajustes de la sucursal (giro, papel, ventas, zona horaria) piden venues:manage, como su ruta.
  const canManage = can('venues:manage')
  // hz:a3cf9914:D31 (hz:b82ca1b7:D3): los DATOS (nombre y dirección) piden «Editar datos de la sucursal»; el SERVIDOR revisa lo que cambia.
  const canDatos = can('venues:edit-info')
  const canSave = canDatos || canManage
  // «Documentación» (KYC) sigue siendo de ADMIN o DUEÑO, como su ruta: el aviso de rechazo con «Reenviar Documentos» sólo para ellos
  // (Codex r2 #7: un GERENTE con la casilla lo veía y el botón lo mandaba a «acceso denegado»).
  const veDocumentacion = role === 'ADMIN' || role === 'OWNER' || role === 'SUPERADMIN'
  const { setActions } = useVenueEditActions()
  const { activeVenue } = useAuth()

  const countries = useMemo(() => {
    const list = countryList().getData()
    return list.map((country: any) => ({
      value: country.value,
      label: `${country.label} (${country.value})`,
    }))
  }, [])

  const { toast } = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [showSuspendDialog, setShowSuspendDialog] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')
  const [showActiveShiftBlockedDialog, setShowActiveShiftBlockedDialog] = useState(false)
  const [activeShiftStaffName, setActiveShiftStaffName] = useState<string | null>(null)

  const venueQuery = useQuery(consultaDeLaSucursal(venueId))
  const { data: leida, isLoading } = venueQuery
  // hz:025bca09:D3: sólo se edita sobre lo que el SERVIDOR contestó DESPUÉS del último «Guardar». Al terminar, `saveVenue` tira la copia que
  // había (`resetQueries`) y la ficha se queda a la vista, apagada, hasta la lectura nueva; si no llega, el aviso de siempre va arriba con
  // «Reintentar». Antes seguía sobre la copia vieja: regresar un dato no viajaba y decía «actualizada», y la relectura borraba lo que se iba
  // escribiendo. Square cierra la ficha al guardar.
  const aLaVista = useRef(leida)
  if (leida) aLaVista.current = leida
  const venue = leida ?? aLaVista.current
  const claveDeGuardar = ['guardar-sucursal', venueId]
  const guardandoFicha = useIsMutating({ mutationKey: claveDeGuardar }) > 0 // también si se salió a otra pestaña y se volvió
  const bloqueada = guardandoFicha || !leida
  /** Un «Guardar» que no se sabe si quedó: lo contesta la primera lectura que llegue. */
  const porConfirmar = useRef<((leida: Record<string, unknown>) => void) | null>(null)
  const [buscandoDireccion, setBuscandoDireccion] = useState(false)

  const form = useForm<BasicInfoFormValues>({
    resolver: zodResolver(basicInfoFormSchema(t, canDatos, venue?.name ?? '')),
    defaultValues: {
      name: '',
      address: '',
      city: '',
      state: '',
      country: 'MX',
      zipCode: '',
      type: BusinessType.RESTAURANT,
      operationalRole: 'STORE',
      salesEnabled: true,
      timezone: 'America/Mexico_City',
      currency: 'MXN',
      latitude: null,
      longitude: null,
      enableShifts: true,
      requireClockInPhoto: false,
      autoClockOutEnabled: false,
      autoClockOutTime: null,
      maxShiftDurationEnabled: false,
      maxShiftDurationHours: 12,
      attendanceEnabled: true,
      rotatingShiftsEnabled: false,
      attendanceGraceMinutes: 10,
      attendanceLateAlertEnabled: false,
    },
  })

  // hz:80ad6cb1:D1 (Codex r7 #5): una relectura reinicia el formulario sólo si cambió algo DE ÉL. «Corte que cuadra» vive fuera y se
  // guarda solo: releer la sucursal borraba el nombre o la dirección escritos sin guardar. «Guardar» lo vacía: después de guardar se
  // reinicia siempre, aunque el SERVIDOR conteste lo mismo que había.
  const enElFormulario = useRef<string | null>(null)
  useEffect(() => {
    if (!leida) return
    const venue = leida
    const valores = {
      name: venue.name || '',
      address: venue.address || '',
      city: venue.city || '',
      state: venue.state || '',
      country: venue.country || 'MX',
      zipCode: venue.zipCode || '',
      type: coerceBusinessType(venue.type),
      operationalRole: venue.operationalRole || 'STORE',
      salesEnabled: venue.salesEnabled ?? true,
      timezone: venue.timezone || 'America/Mexico_City',
      currency: venue.currency || 'MXN',
      latitude: venue.latitude ?? null,
      longitude: venue.longitude ?? null,
      enableShifts: venue.settings?.enableShifts ?? true,
      requireClockInPhoto: venue.settings?.requireClockInPhoto ?? false,
      enforceTableOwnership: venue.settings?.enforceTableOwnership ?? false,
      autoClockOutEnabled: venue.settings?.autoClockOutEnabled ?? false,
      attendanceEnabled: venue.settings?.attendanceEnabled ?? true,
      attendanceGraceMinutes: venue.settings?.attendanceGraceMinutes ?? 10,
      attendanceLateAlertEnabled: venue.settings?.attendanceLateAlertEnabled ?? false,
      rotatingShiftsEnabled: venue.settings?.rotatingShiftsEnabled ?? false,
      autoClockOutTime: venue.settings?.autoClockOutTime ?? null,
      maxShiftDurationEnabled: venue.settings?.maxShiftDurationEnabled ?? false,
      maxShiftDurationHours: venue.settings?.maxShiftDurationHours ?? 12,
    }
    const lectura = JSON.stringify(valores)
    if (lectura !== enElFormulario.current) {
      enElFormulario.current = lectura
      form.reset(valores)
    }
    const confirmar = porConfirmar.current
    porConfirmar.current = null
    confirmar?.(venue)
  }, [leida, form])

  // hz:f32fb920:D5: el botón «Guardar» se apaga con el estado de la mutación, que llega un render después del toque; dos clics en
  // el mismo instante mandaban dos PUT iguales. Este candado se cierra en el mismo toque (la validación del formulario es asíncrona).
  const guardando = useRef(false)
  const saveVenue = useMutation({
    mutationKey: claveDeGuardar,
    networkMode: 'always', // sin red falla; no se queda en espera para mandarse al volver
    mutationFn: async (data: BasicInfoFormValues) => {
      const papelCambio = data.operationalRole !== (venue?.operationalRole || 'STORE')
      const ventasCambio = data.salesEnabled !== (venue?.salesEnabled ?? true)
      // hz:f32fb920:D5: cada dato sólo si ESE cambió respecto de lo que esta pantalla leyó. Una pestaña abierta antes de que otra
      // guardara no pisa nombre, dirección ni tipo con lo viejo al guardar otra cosa (igual que las ventas y el papel).
      const guardado = {
        name: venue?.name || '',
        address: venue?.address || '',
        city: venue?.city || '',
        state: venue?.state || '',
        country: venue?.country || 'MX',
        zipCode: venue?.zipCode || '',
        type: coerceBusinessType(venue?.type),
        timezone: venue?.timezone || 'America/Mexico_City',
        currency: venue?.currency || 'MXN',
        // hz:a3cf9914:D31 (Codex r2 #5): la ficha trae las coordenadas como texto y el formulario las guarda como número; comparadas tal
        // cual siempre «cambiaban» y una pestaña vieja regresaba las de antes.
        latitude: coerceNullableNumber(venue?.latitude) ?? null,
        longitude: coerceNullableNumber(venue?.longitude) ?? null,
      }
      const cambiados = Object.fromEntries(
        (Object.keys(guardado) as (keyof typeof guardado)[]).filter(k => data[k] !== guardado[k]).map(k => [k, data[k]]),
      )
      const venueData: Record<string, unknown> = {
        ...cambiados,
        // hz:ddfcd1d0:D5 (Codex r11 #2 y r12 #2): cada uno sólo si ESE cambió; si no, una pestaña vieja prendería otra vez unas ventas
        // que el dueño apagó en otra sesión (también al cambiar sólo el papel).
        ...(papelCambio ? { operationalRole: data.operationalRole } : {}),
        ...(ventasCambio ? { salesEnabled: data.operationalRole === 'CEDIS' ? false : data.salesEnabled } : {}),
      }

      // hz:a3cf9914:D31 (Codex r15 #4): sólo lo que la persona puede editar AHORA. Si le quitaron un permiso con la ficha abierta, lo que
      // dejó escrito de esa parte no viaja (le daría 403 a todo el guardado, también a lo que sí puede).
      for (const k of Object.keys(venueData)) {
        if (CAMPOS_DE_DATOS.has(k) ? !canDatos : !canManage) delete venueData[k]
      }

      // Save venue basic info only - enableShifts is handled by separate mutation
      let seSabe = true
      try {
        await api.put(`/api/v1/dashboard/venues/${venueId}`, venueData, { timeout: PLAZO_DE_LA_SUCURSAL_MS })
      } catch (error: any) {
        // Un 4xx al primer intento no guardó nada. Lo demás (sin respuesta, 5xx, o un 4xx tras el reintento de `api.ts`) no dice si quedó.
        if (error?.response?.status < 500 && !error.config?._retry) throw error
        seSabe = false
        porConfirmar.current = leida => {
          if (quedoGuardado(venueData, leida)) return avisarGuardado(venueData)
          const regresan = camposQueRegresan(error, data)
          for (const campo of Object.keys(venueData) as (keyof BasicInfoFormValues)[])
            if (!regresan.includes(campo)) form.setValue(campo, data[campo], { shouldDirty: true })
          avisarError(error)
        }
      }
      enElFormulario.current = null
      void queryClient.resetQueries({ queryKey: ['get-venue-data', venueId] })
      return seSabe ? venueData : null
    },
    onSuccess: guardado => guardado && avisarGuardado(guardado),
    onSettled: () => {
      // hz:f32fb920:D5: el candado del doble clic se abre cuando el guardado termina, bien o mal.
      guardando.current = false
      // hz:ddfcd1d0:D5 (Codex r7 #6): la lista de sucursales de la organización trae el papel (almacén o tienda) y «Visión Global» lo
      // usa para no contar el almacén; sin esto se queda con la lista de antes hasta 5 min. También si no se sabe si quedó (D3).
      queryClient.invalidateQueries({ queryKey: ['organization', 'venues'] })
      queryClient.invalidateQueries({ queryKey: ['organization', 'stats'] })
    },
    onError: (error, data) => {
      for (const campo of camposQueRegresan(error, data)) form.resetField(campo)
      avisarError(error)
    },
  })
  const avisarGuardado = (guardado: Record<string, unknown>) => {
    toast({
      title: t('edit.toast.updateSuccess'),
      description: t('edit.toast.updateSuccessDesc'),
    })
    // Casi todas las pantallas arman su rango con la zona al abrirse: si la guardada no es la que usa el panel, hay que
    // recargar para que todas tomen la nueva (D5). Se ofrece y no se hace sola: una recarga al terminar el guardado
    // puede caer encima de algo a medio capturar (Codex r1-r5).
    // hz:a3cf9914:D31 (Codex r16 #3): la zona que se guardó es la que viajó; si no viajó (no la cambió o ya no podía), la que ya estaba.
    const zonaGuardada = 'timezone' in guardado ? guardado.timezone : venue?.timezone || 'America/Mexico_City'
    if (zonaGuardada === (activeVenue?.timezone || 'America/Mexico_City')) return
    toast({
      title: t('edit.toast.timezoneReloadPending'),
      duration: Infinity, // se queda hasta que la persona recargue o lo cierre: no debe pasar de largo
      action: (
        <ToastAction altText={t('edit.toast.reload')} onClick={() => window.location.reload()}>
          {t('edit.toast.reload')}
        </ToastAction>
      ),
    })
  }
  // hz:ddfcd1d0:D5 (rumbo A y Codex r13 #6): el SERVIDOR no apagó las ventas porque la sucursal ya vendió (sólo se apaga una sin
  // estrenar); su mensaje dice que escriba a soporte. Regresa sólo lo que puso el apagado: el interruptor y, si fue el paso «→ CEDIS»,
  // el papel y el tipo que ese paso cambió. Lo demás que eligió la persona (p. ej. «Tipo de local») se queda en pantalla.
  const camposQueRegresan = (error: any, data: BasicInfoFormValues): (keyof BasicInfoFormValues)[] => {
    if (error?.response?.data?.code !== 'VENUE_ALREADY_SOLD') return []
    const pasoACedis = data.operationalRole === 'CEDIS' && (venue?.operationalRole || 'STORE') !== 'CEDIS'
    return pasoACedis ? ['salesEnabled', 'operationalRole', 'type'] : ['salesEnabled']
  }
  const avisarError = (error: any) => {
    const errorMessage = error?.response?.data?.message || t('edit.toast.updateError')
    toast({
      title: t('edit.toast.updateErrorTitle'),
      description: errorMessage,
      variant: 'destructive',
    })
    console.error('Error updating venue:', error)
  }

  // Check for active shift before allowing toggle to disable
  const checkActiveShift = async (): Promise<{ hasActiveShift: boolean; staffName?: string }> => {
    try {
      const response = await api.get(`/api/v1/dashboard/venues/${venueId}/shifts`, {
        params: { page: 1, pageSize: 10 },
      })
      const shifts = response.data?.data || []
      const activeShift = shifts.find((shift: any) => shift.status === 'OPEN')
      if (activeShift) {
        const staffName = activeShift.staff
          ? `${activeShift.staff.firstName || ''} ${activeShift.staff.lastName || ''}`.trim()
          : 'Desconocido'
        return { hasActiveShift: true, staffName }
      }
      return { hasActiveShift: false }
    } catch (error) {
      console.error('Error checking active shift:', error)
      // On error, allow the toggle (fail open)
      return { hasActiveShift: false }
    }
  }

  // Separate mutation for enableShifts - makes immediate API call on toggle
  const toggleShifts = useMutation({
    mutationFn: async (enableShifts: boolean) => {
      // Option E: If trying to DISABLE, check for active shift first
      if (!enableShifts) {
        const { hasActiveShift, staffName } = await checkActiveShift()
        if (hasActiveShift) {
          setActiveShiftStaffName(staffName || null)
          setShowActiveShiftBlockedDialog(true)
          throw new Error('ACTIVE_SHIFT_BLOCKED')
        }
      }

      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, {
        enableShifts,
      })
      return enableShifts
    },
    onSuccess: enableShifts => {
      // Update form state to match saved value
      form.setValue('enableShifts', enableShifts, { shouldDirty: false })
      toast({
        title: enableShifts ? t('edit.operations.shiftsEnabled') : t('edit.operations.shiftsDisabled'),
        description: t('edit.operations.saved'),
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      // Don't show error toast for blocked dialog (it has its own UI)
      if (error?.message === 'ACTIVE_SHIFT_BLOCKED') {
        return
      }
      const errorMessage = error?.response?.data?.message || t('edit.operations.saveError')
      toast({
        title: 'Error',
        description: errorMessage,
        variant: 'destructive',
      })
      // Revert form state on error
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
      console.error('Error toggling shifts:', error)
    },
  })

  // Asistencia: interruptor + tolerancia. Apagarlo hace que el SERVIDOR rechace checadas
  // (Android/iOS/TPV muestran el mensaje sin recompilar) y esconde la sección del menú.
  // NO toca turnos de caja.
  const saveAttendance = useMutation({
    mutationFn: async (data: {
      attendanceEnabled?: boolean
      attendanceGraceMinutes?: number
      rotatingShiftsEnabled?: boolean
      attendanceLateAlertEnabled?: boolean
    }) => {
      // Se devuelve lo que el servidor GUARDÓ, no lo que se pidió: un venue sin fila de
      // settings podía responder con otros valores (auditoría Codex fase 2, P2-1).
      const response = await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, data)
      const saved = (response.data?.data ?? response.data) as {
        attendanceEnabled?: boolean
        attendanceGraceMinutes?: number
        rotatingShiftsEnabled?: boolean
        attendanceLateAlertEnabled?: boolean
      }
      return { requested: data, saved }
    },
    onSuccess: ({ requested, saved }) => {
      form.setValue('attendanceEnabled', saved.attendanceEnabled ?? requested.attendanceEnabled ?? true, { shouldDirty: false })
      if (requested.attendanceLateAlertEnabled !== undefined) {
        form.setValue('attendanceLateAlertEnabled', saved.attendanceLateAlertEnabled ?? requested.attendanceLateAlertEnabled, {
          shouldDirty: false,
        })
      }
      if (requested.rotatingShiftsEnabled !== undefined) {
        form.setValue('rotatingShiftsEnabled', saved.rotatingShiftsEnabled ?? requested.rotatingShiftsEnabled, { shouldDirty: false })
      }
      form.setValue('attendanceGraceMinutes', saved.attendanceGraceMinutes ?? requested.attendanceGraceMinutes ?? 10, {
        shouldDirty: false,
      })
      toast({
        title:
          requested.rotatingShiftsEnabled !== undefined
            ? requested.rotatingShiftsEnabled
              ? t('venue:rotatingShifts.toastEnabled')
              : t('venue:rotatingShifts.toastDisabled')
            : requested.attendanceEnabled === undefined
              ? t('venue:attendance.toastGraceSaved')
              : requested.attendanceEnabled
                ? t('venue:attendance.toastEnabled')
                : t('venue:attendance.toastDisabled'),
        description: t('venue:attendance.toastSavedDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      toast({ title: 'Error', description: error?.response?.data?.message || t('venue:attendance.toastError'), variant: 'destructive' })
      // El campo vuelve a lo que está guardado: dejar "999" en pantalla tras un 400 promete lo
      // que el servidor rechazó (auditoría Codex fase 2, hallazgo 4).
      form.setValue('attendanceEnabled', venue.settings?.attendanceEnabled ?? true, { shouldDirty: false })
      form.setValue('attendanceGraceMinutes', venue.settings?.attendanceGraceMinutes ?? 10, { shouldDirty: false })
      form.setValue('attendanceLateAlertEnabled', venue.settings?.attendanceLateAlertEnabled ?? false, { shouldDirty: false })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
  })

  // Propiedad de mesa (PRO): "Solo el propietario puede modificar sus mesas".
  // Aplica al Modo restaurante (TABLE_SERVICE) en iOS/Android; el backend
  // refuerza la regla y los gerentes conservan acceso (tables:manage-all).
  const toggleTableOwnership = useMutation({
    mutationFn: async (enforceTableOwnership: boolean) => {
      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, {
        enforceTableOwnership,
      })
      return enforceTableOwnership
    },
    onSuccess: enforceTableOwnership => {
      form.setValue('enforceTableOwnership', enforceTableOwnership, { shouldDirty: false })
      toast({
        title: enforceTableOwnership ? t('edit.operations.tableOwnershipEnabled') : t('edit.operations.tableOwnershipDisabled'),
        description: enforceTableOwnership
          ? t('edit.operations.tableOwnershipEnabledDesc')
          : t('edit.operations.tableOwnershipDisabledDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.operations.saveError')
      toast({
        title: 'Error',
        description: errorMessage,
        variant: 'destructive',
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
      console.error('Error toggling table ownership:', error)
    },
  })

  // Mutation for auto clock-out at fixed time
  const toggleAutoClockOut = useMutation({
    mutationFn: async (data: { autoClockOutEnabled: boolean; autoClockOutTime?: string | null }) => {
      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, data)
      return data
    },
    onSuccess: data => {
      form.setValue('autoClockOutEnabled', data.autoClockOutEnabled, { shouldDirty: false })
      if (data.autoClockOutTime !== undefined) {
        form.setValue('autoClockOutTime', data.autoClockOutTime, { shouldDirty: false })
      }
      toast({
        title: data.autoClockOutEnabled ? t('edit.operations.autoClockOutEnabled') : t('edit.operations.autoClockOutDisabled'),
        description: data.autoClockOutEnabled
          ? t('edit.operations.autoClockOutEnabledDesc', { time: data.autoClockOutTime || '03:00' })
          : t('edit.operations.autoClockOutDisabledDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.operations.saveError')
      toast({
        title: 'Error',
        description: errorMessage,
        variant: 'destructive',
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
      console.error('Error toggling auto clock-out:', error)
    },
  })

  // Mutation for max shift duration
  const toggleMaxShiftDuration = useMutation({
    mutationFn: async (data: { maxShiftDurationEnabled: boolean; maxShiftDurationHours?: number }) => {
      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, data)
      return data
    },
    onSuccess: data => {
      form.setValue('maxShiftDurationEnabled', data.maxShiftDurationEnabled, { shouldDirty: false })
      if (data.maxShiftDurationHours !== undefined) {
        form.setValue('maxShiftDurationHours', data.maxShiftDurationHours, { shouldDirty: false })
      }
      toast({
        title: data.maxShiftDurationEnabled ? t('edit.operations.maxDurationEnabled') : t('edit.operations.maxDurationDisabled'),
        description: data.maxShiftDurationEnabled
          ? t('edit.operations.maxDurationEnabledDesc', { hours: data.maxShiftDurationHours || 12 })
          : t('edit.operations.maxDurationDisabledDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.operations.saveError')
      toast({
        title: 'Error',
        description: errorMessage,
        variant: 'destructive',
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
      console.error('Error toggling max shift duration:', error)
    },
  })

  const handleDialogChange = (open: boolean) => {
    setShowDeleteDialog(open)
    if (!open) {
      setDeleteConfirmation('')
    }
  }

  const deleteVenue = useMutation({
    mutationFn: async () => {
      await api.delete(`/api/v1/dashboard/venues/${venueId}`)
    },
    onSuccess: () => {
      toast({
        title: t('edit.toast.deleteSuccess'),
        description: t('edit.toast.deleteSuccessDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['status'] })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data'] })
      navigate('/venues')
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.toast.deleteError')
      toast({
        title: t('edit.toast.deleteErrorTitle'),
        description: errorMessage,
        variant: 'destructive',
      })
      console.error('Error deleting venue:', error)
    },
  })

  const suspendVenue = useMutation({
    mutationFn: async (reason: string) => {
      await api.post(`/api/v1/dashboard/venues/${venueId}/suspend`, { reason })
    },
    onSuccess: () => {
      toast({
        title: t('edit.toast.suspendSuccess'),
        description: t('edit.toast.suspendSuccessDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['status'] })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data'] })
      navigate('/venues')
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.toast.suspendError')
      toast({
        title: t('edit.toast.suspendErrorTitle'),
        description: errorMessage,
        variant: 'destructive',
      })
      console.error('Error suspending venue:', error)
    },
  })

  const handleSuspendDialogChange = (open: boolean) => {
    setShowSuspendDialog(open)
    if (!open) {
      setSuspendReason('')
    }
  }

  // Use refs to avoid infinite loops
  const formRef = useRef(form)
  const saveVenueRef = useRef(saveVenue)
  formRef.current = form
  saveVenueRef.current = saveVenue
  const tRef = useRef(t)
  tRef.current = t
  // Un solo camino de envío para el botón «Guardar» y para Enter dentro del formulario.
  const enviar = useRef((formValues: BasicInfoFormValues) => {
    if (guardando.current) return
    guardando.current = true
    saveVenueRef.current.mutate(formValues)
  })

  const handleSave = useCallback(() => {
    const onInvalid = (errors: FieldErrors<BasicInfoFormValues>) => {
      const firstFieldError = Object.values(errors)[0]
      const description =
        typeof firstFieldError?.message === 'string' ? firstFieldError.message : tRef.current('edit.validation.checkRequired')
      toast({
        title: tRef.current('edit.validation.saveFailed'),
        description,
        variant: 'destructive',
      })
    }
    formRef.current.handleSubmit(enviar.current, onInvalid)()
  }, [toast])

  // «Cancelar» vuelve a montar el campo de dirección: así suelta la sugerencia que Google todavía no contesta.
  const [cancelaciones, setCancelaciones] = useState(0)
  const handleCancel = useCallback(() => {
    setCancelaciones(n => n + 1)
    formRef.current.reset()
  }, [])

  useEffect(() => {
    setActions({
      onSave: handleSave,
      onCancel: handleCancel,
      isDirty: form.formState.isDirty && !!leida,
      isLoading: guardandoFicha,
      // El «Guardar» de arriba manda la sucursal — datos o ajustes, cada uno con su permiso (D31). Mientras Google contesta la sugerencia
      // elegida espera: guardaría la calle nueva con la ciudad y el CP de antes (hz:25800c00:D1).
      canEdit: canSave && !buscandoDireccion,
    })
  }, [form.formState.isDirty, leida, guardandoFicha, canSave, buscandoDireccion, handleSave, handleCancel, setActions])
  // La barra de arriba es de todas las pestañas: al salir a media espera se quedaba en «Guardando…» en las que no la usan.
  useEffect(() => () => setActions({}), [setActions])

  if (isLoading && !venue) return <BasicInfoSkeleton />

  // Sólo un 404 dice que no existe. Si la lectura no llegó, el formulario no se ofrece: guardaría sobre datos que no se leyeron.
  if (!venue && detalleNoCargo(venueQuery)) {
    return (
      <div className="container mx-auto max-w-3xl pt-6 pb-20 px-4 md:px-6 lg:px-8">
        <AvisoDeCarga query={venueQuery} hayDatos={false} />
      </div>
    )
  }

  if (!venue) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-foreground mb-2">{t('edit.notFound')}</h2>
          <p className="text-muted-foreground mb-4">{t('edit.notFoundDesc')}</p>
          <Button onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            {t('common:goBack')}
          </Button>
        </div>
      </div>
    )
  }

  const expectedDeleteText = `delete ${venue.name}`
  const isDeleteConfirmed = deleteConfirmation.toLowerCase() === expectedDeleteText.toLowerCase()

  return (
    <>
      <AlertDialog open={showDeleteDialog} onOpenChange={handleDialogChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('edit.deleteDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('edit.deleteDialog.description', { venueName: venue.name })}</AlertDialogDescription>
            <div className="mt-4">
              <Input
                value={deleteConfirmation}
                onChange={e => setDeleteConfirmation(e.target.value)}
                placeholder={`delete ${venue.name}`}
                className="mt-2"
              />
            </div>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteVenue.mutate()}
              disabled={!canManage || !isDeleteConfirmed}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteVenue.isPending ? t('common:deleting') : t('common:delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Suspend Dialog */}
      <AlertDialog open={showSuspendDialog} onOpenChange={handleSuspendDialogChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('edit.suspendDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('edit.suspendDialog.description', { venueName: venue.name })}</AlertDialogDescription>
          </AlertDialogHeader>
          {showSuspendDialog && venueId && <SuspendedPlanNote venueId={venueId} />}
          <div className="mt-4">
            <label className="text-sm font-medium text-foreground">{t('edit.suspendDialog.reasonLabel')}</label>
            <Textarea
              value={suspendReason}
              onChange={e => setSuspendReason(e.target.value)}
              placeholder={t('edit.suspendDialog.reasonPlaceholder')}
              rows={3}
              className="mt-2"
            />
            {suspendReason.length > 0 && suspendReason.length < 10 && (
              <p className="text-xs text-muted-foreground mt-1">
                {t('edit.suspendDialog.charsNeeded', { count: 10 - suspendReason.length })}
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => suspendVenue.mutate(suspendReason)}
              disabled={!canManage || suspendReason.length < 10}
              className="bg-amber-600 text-primary-foreground hover:bg-amber-700"
            >
              {suspendVenue.isPending ? t('common:suspending', { defaultValue: 'Suspendiendo...' }) : t('edit.dangerZone.suspend')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Active Shift Blocked Dialog (Option E validation) */}
      <AlertDialog open={showActiveShiftBlockedDialog} onOpenChange={setShowActiveShiftBlockedDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-500" />
              {t('edit.activeShift.title')}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>{t('edit.activeShift.description')}</p>
              <p className="text-sm text-muted-foreground">
                {t('edit.activeShift.current')} <span className="font-medium">{activeShiftStaffName || t('edit.activeShift.unknown')}</span>
              </p>
              <p className="font-medium text-foreground">{t('edit.activeShift.closeFirst')}</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowActiveShiftBlockedDialog(false)}>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction asChild>
              <Link to={`${fullBasePath}/shifts`}>
                <Clock className="mr-2 h-4 w-4" />
                {t('edit.activeShift.goToShifts')}
              </Link>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="container mx-auto pt-6 pb-20 px-4 md:px-6 lg:px-8 grow overflow-auto">
        {/* KYC Rejection Warning - Full width */}
        {venue.kycStatus === 'REJECTED' && veDocumentacion && (
          <Alert variant="destructive" className="mb-6 max-w-3xl mx-auto">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle className="font-semibold">{t('edit.kycRejected.title')}</AlertTitle>
            <AlertDescription className="mt-2">
              <p className="mb-3">{t('edit.kycRejected.description')}</p>
              {venue.kycRejectionReason && (
                <p className="mb-4 p-3 bg-destructive/10 rounded-md border border-destructive/20 text-sm">
                  <strong>{t('edit.kycRejected.reason')}</strong> {venue.kycRejectionReason}
                </p>
              )}
              <Button asChild variant="outline" size="sm" className="border-destructive/50 hover:bg-destructive/10">
                <Link to={`${fullBasePath}/settings/local/documents`}>
                  <FileText className="mr-2 h-4 w-4" />
                  {t('edit.kycRejected.resubmitButton')}
                </Link>
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Centered form container */}
        <div className="max-w-3xl mx-auto">
          {!leida && falloDeCarga(venueQuery) ? (
            <div ref={ponerALaVista}>
              <AvisoDeCarga query={venueQuery} hayDatos={false} deUnRegistro />
            </div>
          ) : (
            <AvisoDeCarga query={venueQuery} hayDatos deUnRegistro />
          )}
          <Form {...form}>
            {(!canSave || !canManage || !canDatos) && (
              <div
                className="mb-6 rounded-md border border-border bg-muted/40 text-muted-foreground text-sm px-4 py-3"
                data-tour="venue-edit-permission-notice"
              >
                {!canSave ? t('edit.readOnly') : !canManage ? t('edit.onlyDataEditable') : t('edit.needDataPermission')}
              </div>
            )}
            {/* `inert`: las listas de Radix se abren aunque su `fieldset` esté apagado. */}
            <form
              onSubmit={form.handleSubmit(formValues => enviar.current(formValues))}
              className="space-y-8"
              aria-busy={bloqueada}
              {...(bloqueada ? { inert: '' } : {})}
            >
              <fieldset disabled={!canSave || bloqueada} className={!canSave ? 'opacity-80' : undefined}>
                {/* Section Header */}
                <div className="space-y-1 mb-6">
                  <h3 className="text-lg font-semibold">{t('edit.sections.basicInfo')}</h3>
                  <p className="text-sm text-muted-foreground">{t('edit.basicInfoSubtitle')}</p>
                </div>
                <Separator className="mb-6" />

                <div className="space-y-6">
                  <fieldset disabled={!canDatos} className="min-w-0 space-y-6">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.name')}</FormLabel>
                          <FormControl>
                            <Input placeholder={t('edit.placeholders.name')} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </fieldset>

                  <fieldset disabled={!canManage} className="min-w-0 space-y-6" data-tour="venue-admin-only-fields">
                    <FormField
                      control={form.control}
                      name="type"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.type')}</FormLabel>
                          <Select
                            onValueChange={value => {
                              form.setValue('type', coerceBusinessType(value), {
                                shouldDirty: true,
                                shouldTouch: true,
                                shouldValidate: true,
                              })
                            }}
                            value={coerceBusinessType(field.value)}
                            disabled={!canManage || form.watch('operationalRole') === 'CEDIS'}
                          >
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={t('edit.placeholders.type')} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {Object.values(BusinessType).map(type => (
                                <SelectItem key={type} value={type}>
                                  {t(`edit.types.${type}`, { defaultValue: type.replace(/_/g, ' ') })}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid gap-4 rounded-xl border border-border p-4 md:grid-cols-2" data-tour="venue-operational-settings">
                      <FormField
                        control={form.control}
                        name="operationalRole"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('edit.labels.operationalRole')}</FormLabel>
                            <Select
                              value={field.value}
                              onValueChange={value => {
                                field.onChange(value)
                                if (value === 'CEDIS') {
                                  form.setValue('type', BusinessType.OTHER, { shouldDirty: true })
                                  form.setValue('salesEnabled', false, { shouldDirty: true })
                                }
                              }}
                            >
                              <FormControl>
                                <SelectTrigger data-tour="venue-operational-role">
                                  <SelectValue />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {(['STORE', 'CEDIS', 'HYBRID'] as const).map(role => (
                                  <SelectItem key={role} value={role}>
                                    {t(`edit.operationalRoles.${role}`)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormDescription>{t('edit.descriptions.operationalRole')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="salesEnabled"
                        render={({ field }) => (
                          <FormItem className="flex items-center justify-between gap-4 rounded-lg bg-muted/40 p-3">
                            <div className="space-y-1">
                              <FormLabel>{t('edit.labels.salesEnabled')}</FormLabel>
                              <FormDescription>
                                {form.watch('operationalRole') === 'CEDIS'
                                  ? t('edit.descriptions.cedisSalesDisabled')
                                  : t('edit.descriptions.salesEnabled')}
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Switch
                                checked={form.watch('operationalRole') === 'CEDIS' ? false : field.value}
                                onCheckedChange={field.onChange}
                                disabled={!canManage || form.watch('operationalRole') === 'CEDIS'}
                                className="data-[state=unchecked]:border-border data-[state=unchecked]:bg-muted-foreground/30"
                                data-tour="venue-sales-enabled"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>
                  </fieldset>

                  <fieldset disabled={!canDatos} className="min-w-0 space-y-6">
                    <FormField
                      control={form.control}
                      name="address"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.address')}</FormLabel>
                          <FormControl>
                            <AddressAutocomplete
                              key={cancelaciones}
                              value={field.value}
                              // hz:25800c00:D1: lo tecleado sin elegir una sugerencia también es la dirección. La ciudad, el CP y las
                              // coordenadas se quedan como están, igual que al corregir la ciudad a mano.
                              onTextChange={field.onChange}
                              onBuscando={setBuscandoDireccion}
                              disabled={bloqueada}
                              onAddressSelect={(place: PlaceDetails) => {
                                form.setValue('address', place.address, { shouldDirty: true })
                                form.setValue('city', place.city, { shouldDirty: true })
                                form.setValue('state', place.state, { shouldDirty: true })
                                form.setValue('country', place.country, { shouldDirty: true })
                                form.setValue('zipCode', place.zipCode, { shouldDirty: true })
                                form.setValue('latitude', place.latitude, { shouldDirty: true })
                                form.setValue('longitude', place.longitude, { shouldDirty: true })
                                // hz:a3cf9914:D31 (Codex r1 #3): la zona horaria es de ADMIN o DUEÑO; elegir la dirección no la cambia por ellos.
                                if (place.timezone && canManage) form.setValue('timezone', place.timezone, { shouldDirty: true })
                              }}
                              placeholder={t('edit.placeholders.address')}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="city"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('edit.labels.city')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('edit.placeholders.city')} {...field} disabled={buscandoDireccion} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="state"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('edit.labels.state')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('edit.placeholders.state')} {...field} disabled={buscandoDireccion} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="country"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('edit.labels.country')}</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value || ''} disabled={buscandoDireccion}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder={t('edit.placeholders.country')} />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {countries.map((country: any) => (
                                  <SelectItem key={country.value} value={country.value}>
                                    {country.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="zipCode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('edit.labels.zipCode')}</FormLabel>
                            <FormControl>
                              <Input placeholder={t('edit.placeholders.zipCode')} {...field} disabled={buscandoDireccion} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </fieldset>

                  <fieldset disabled={!canManage} className="min-w-0 space-y-6">
                    <FormField
                      control={form.control}
                      name="timezone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.timezone', { defaultValue: 'Zona horaria' })}</FormLabel>
                          <FormControl>
                            <TimezoneCombobox value={field.value} onValueChange={field.onChange} disabled={!canManage || buscandoDireccion} />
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
                          <FormLabel>{t('edit.labels.currency', { defaultValue: 'Moneda' })}</FormLabel>
                          {/* hz:b82ca1b7:D2: el SERVIDOR nunca guardó la moneda y el panel decía «actualizado». Se fija al crear la
                            sucursal (como Square: la moneda va con el país de la cuenta; aquí además se cobra sólo en MXN). */}
                          <Select onValueChange={field.onChange} value={field.value || 'MXN'} disabled>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={t('edit.placeholders.currency', { defaultValue: 'Selecciona una moneda' })} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="MXN">{t('edit.currencies.mxn')}</SelectItem>
                              <SelectItem value="USD">{t('edit.currencies.usd')}</SelectItem>
                              <SelectItem value="EUR">{t('edit.currencies.eur')}</SelectItem>
                              <SelectItem value="CAD">{t('edit.currencies.cad')}</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormDescription>{t('edit.descriptions.currencyFixed')}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </fieldset>
                </div>
              </fieldset>
            </form>
            {/* hz:f32fb920:D6 (Codex r1 #3): estos ajustes guardan solos en /settings (venues:update) y van FUERA del formulario de la sucursal
                (venues:manage): un botón o un Enter suyo, como «Agregar» un motivo de descuento, ya no manda también la sucursal. */}
            {veAjustes && (
              <fieldset disabled={!canEdit || !leida} className={!canEdit ? 'mt-6 opacity-80' : 'mt-6'} {...(leida ? {} : { inert: '' })}>
                <div className="pt-4">
                  <h4 className="text-sm font-medium mb-3">{t('edit.operations.title')}</h4>
                  <FormField
                    control={form.control}
                    name="enableShifts"
                    render={({ field }) => (
                      <div className="rounded-xl border border-border/50 bg-card shadow-sm">
                        {/* Main toggle */}
                        <FormItem className="flex flex-row items-center justify-between p-4">
                          <div className="space-y-0.5">
                            <FormLabel className="text-base cursor-pointer">{t('edit.operations.shiftsTitle')}</FormLabel>
                            <FormDescription>{t('edit.operations.shiftsDescription')}</FormDescription>
                          </div>
                          <div className="flex items-center gap-2">
                            {toggleShifts.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                            <FormControl>
                              <Switch
                                checked={field.value}
                                onCheckedChange={checked => {
                                  toggleShifts.mutate(checked)
                                }}
                                disabled={!canEdit || toggleShifts.isPending}
                              />
                            </FormControl>
                          </div>
                        </FormItem>

                        {/* Sub-options — only when shifts enabled */}
                        {field.value && (
                          <div className="px-4 pb-4 space-y-4">
                            {venueId && (
                              <CashReconciliationSetting
                                venueId={venueId}
                                storedSetting={venue.settings?.cashReconciliationEnabled ?? false}
                              />
                            )}

                            {/* «Foto de Entrada» se mudó a Equipo → Asistencia con el resto del checador (15-nov,
                                    encargo b0c1a1): aquí sólo se veía con los turnos de caja prendidos. */}

                            {/* Auto clock-out section */}
                            <div className="space-y-3">
                              <div>
                                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                                  {t('edit.operations.autoClockOutTitle')}
                                </p>
                                <p className="text-xs text-muted-foreground">{t('edit.operations.autoClockOutDescription')}</p>
                              </div>

                              {/* Fixed-time auto clock-out */}
                              <div className="rounded-xl border border-border/50 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-medium">{t('edit.operations.fixedTimeTitle')}</p>
                                    <p className="text-xs text-muted-foreground">{t('edit.operations.fixedTimeDescription')}</p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {toggleAutoClockOut.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                                    <Switch
                                      checked={form.watch('autoClockOutEnabled') ?? false}
                                      onCheckedChange={checked => {
                                        const currentTime = form.getValues('autoClockOutTime') || '03:00'
                                        toggleAutoClockOut.mutate({
                                          autoClockOutEnabled: checked,
                                          autoClockOutTime: checked ? currentTime : null,
                                        })
                                      }}
                                      disabled={!canEdit || toggleAutoClockOut.isPending}
                                    />
                                  </div>
                                </div>
                                {form.watch('autoClockOutEnabled') && (
                                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                                    <span className="text-sm text-muted-foreground">{t('edit.operations.closingTime')}</span>
                                    <Input
                                      type="time"
                                      className="w-32"
                                      value={form.watch('autoClockOutTime') || '03:00'}
                                      onChange={e => {
                                        const newTime = e.target.value
                                        form.setValue('autoClockOutTime', newTime, { shouldDirty: false })
                                        toggleAutoClockOut.mutate({
                                          autoClockOutEnabled: true,
                                          autoClockOutTime: newTime,
                                        })
                                      }}
                                      disabled={!canEdit || toggleAutoClockOut.isPending}
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Max shift duration */}
                              <div className="rounded-xl border border-border/50 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-medium">{t('edit.operations.maxDurationTitle')}</p>
                                    <p className="text-xs text-muted-foreground">{t('edit.operations.maxDurationDescription')}</p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {toggleMaxShiftDuration.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                                    <Switch
                                      checked={form.watch('maxShiftDurationEnabled') ?? false}
                                      onCheckedChange={checked => {
                                        const currentHours = form.getValues('maxShiftDurationHours') || 12
                                        toggleMaxShiftDuration.mutate({
                                          maxShiftDurationEnabled: checked,
                                          maxShiftDurationHours: currentHours,
                                        })
                                      }}
                                      disabled={!canEdit || toggleMaxShiftDuration.isPending}
                                    />
                                  </div>
                                </div>
                                {form.watch('maxShiftDurationEnabled') && (
                                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                                    <span className="text-sm text-muted-foreground">{t('edit.operations.maxHours')}</span>
                                    <Input
                                      type="number"
                                      className="w-20"
                                      min={1}
                                      max={24}
                                      value={form.watch('maxShiftDurationHours') || 12}
                                      onChange={e => {
                                        const newHours = parseInt(e.target.value, 10)
                                        if (newHours >= 1 && newHours <= 24) {
                                          form.setValue('maxShiftDurationHours', newHours, { shouldDirty: false })
                                          toggleMaxShiftDuration.mutate({
                                            maxShiftDurationEnabled: true,
                                            maxShiftDurationHours: newHours,
                                          })
                                        }
                                      }}
                                      disabled={!canEdit || toggleMaxShiftDuration.isPending}
                                    />
                                    <span className="text-sm text-muted-foreground">{t('edit.operations.hours')}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  />

                  {/* Los ajustes de ASISTENCIA (checador, tolerancia, aviso de retardo) y de
                          TURNOS ROTATIVOS se movieron a Equipo → Asistencia: son ajustes de la
                          gente, no del local. Es donde los pone Square (Staff & Payroll → Team).
                          Decisión del founder, 28-ago. Ver `pages/Team/AsistenciaSettings.tsx`. */}

                  {/* Propiedad de mesas (PRO — Modo restaurante iOS/Android) */}
                  <div className="mt-3 rounded-xl border border-border/50 bg-card shadow-sm">
                    <div className="flex flex-row items-center justify-between p-4">
                      <div className="space-y-0.5">
                        <p className="text-base font-medium">
                          {t('edit.operations.tableOwnershipTitle')}
                          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            PRO
                          </span>
                        </p>
                        <p className="text-sm text-muted-foreground">{t('edit.operations.tableOwnershipDescription')}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {toggleTableOwnership.isPending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                        <Switch
                          checked={form.watch('enforceTableOwnership') ?? false}
                          onCheckedChange={checked => toggleTableOwnership.mutate(checked)}
                          disabled={!canEdit || toggleTableOwnership.isPending}
                        />
                      </div>
                    </div>
                  </div>

                  {/* PIN de autorización de gerente — fuera del bloque de turnos a propósito:
                          no depende de que el venue use turnos. Core, sin candado de plan. */}
                  {venueId && (
                    <div className="mt-3">
                      <ManagerPinOverrideSetting venueId={venueId} storedSetting={venue.settings?.managerPinOverrideEnabled ?? false} />
                    </div>
                  )}
                  {/* hz:80ad6cb1:D1 corte que cuadra con el banco: core, todos los planes, nace apagado. */}
                  {venueId && (
                    <div className="mt-3">
                      <CorteQueCuadraSetting
                        venueId={venueId}
                        storedSetting={venue.settings?.corteQueCuadraEnabled ?? false}
                        syncedAt={venueQuery.dataUpdatedAt}
                      />
                    </div>
                  )}
                  {/* Redondeo de efectivo (27-nov): core, todos los planes, nace «Apagado»; el POS sólo lo lee. */}
                  {venueId && (
                    <div className="mt-3">
                      <CashRoundingSetting venueId={venueId} storedMode={venue.settings?.cashRoundingMode} />
                    </div>
                  )}
                  {/* Motivo obligatorio en los descuentos (encargo f998c8): misma familia que el PIN (control de descuentos). */}
                  {venueId && (
                    <div className="mt-3">
                      <DiscountReasonsSetting
                        venueId={venueId}
                        storedRequired={venue.settings?.discountReasonRequired ?? false}
                        storedReasons={venue.settings?.discountReasons ?? []}
                      />
                    </div>
                  )}
                  {venueId && venue.exchangesEnabledEffective !== undefined && (
                    <div className="mt-3">
                      <ExchangesSetting venueId={venueId} effective={venue.exchangesEnabledEffective} />
                    </div>
                  )}
                  {venueId && (
                    <div className="mt-3">
                      <StoreCreditSetting
                        venueId={venueId}
                        storeCreditOnly={venue.storeCreditOnly ?? false}
                        available={venue.storeCreditAvailable ?? false}
                      />
                    </div>
                  )}
                </div>
              </fieldset>
            )}
            {/* Codex r9 #5: la ficha corta no trae el estado de la sucursal; sin él la zona no sabe qué ofrecer. */}
            {veAjustes && (
              <fieldset disabled={!canManage} className={!canManage ? 'opacity-80' : undefined}>
                {/* Danger Zone Section */}
                <div className="pt-8 mt-8 border-t">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold text-destructive">{t('edit.dangerZone.title')}</h3>
                      <p className="text-sm text-muted-foreground mt-1">{t('edit.dangerZone.description')}</p>
                    </div>

                    {/* Show Delete for demo venues (TRIAL, LIVE_DEMO), Suspend for production venues */}
                    {isDemoVenueStatus(venue?.status) ? (
                      // DELETE option for demo venues
                      <div className="rounded-lg border border-destructive/50 bg-destructive/5 p-4">
                        <div className="flex items-center justify-between">
                          <div className="space-y-1">
                            <p className="font-medium text-sm">{t('edit.dangerZone.deleteButton')}</p>
                            <p className="text-xs text-muted-foreground">{t('edit.dangerZone.deleteDescription')}</p>
                          </div>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => setShowDeleteDialog(true)}
                            disabled={!canManage}
                          >
                            {t('edit.dangerZone.delete')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      // SUSPEND option for production venues
                      <div className="rounded-lg border border-amber-500/50 bg-amber-500/5 p-4">
                        <div className="flex items-center justify-between">
                          <div className="space-y-1">
                            <p className="font-medium text-sm">{t('edit.dangerZone.suspendButton')}</p>
                            <p className="text-xs text-muted-foreground">{t('edit.dangerZone.suspendDescription')}</p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-amber-500 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
                            onClick={() => setShowSuspendDialog(true)}
                            disabled={!canManage}
                          >
                            {t('edit.dangerZone.suspend')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </fieldset>
            )}
          </Form>
        </div>
      </div>
    </>
  )
}
