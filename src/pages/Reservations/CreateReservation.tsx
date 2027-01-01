import { useInfiniteQuery, useIsFetching, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Loader2, Plus, User, X } from 'lucide-react'
import { DateTime } from 'luxon'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { falloDeCarga } from '@/lib/falloDeCarga'
import { useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { cn, includesNormalized } from '@/lib/utils'
import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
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
import { DatePicker } from '@/components/ui/date-picker'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { TimePicker } from '@/components/ui/time-picker'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { SearchCombobox, type SearchComboboxItem } from '@/components/search-combobox'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useVenueDateTime } from '@/utils/datetime'
import reservationService from '@/services/reservation.service'
import { useContacto } from '@/components/ContactoOculto'
import { customerService } from '@/services/customer.service'
import { getProducts } from '@/services/menu.service'
import { teamService } from '@/services/team.service'
import { ProductType, VenueType } from '@/types'
import type { AvailableSlot } from '@/types/reservation'
import CustomerForm from '@/pages/Customers/components/CustomerForm'
import { ServiceTypeSelectorDialog } from '@/pages/Menu/Services/ServiceTypeSelectorDialog'
import { ServiceFormDialog } from '@/pages/Menu/Services/ServiceFormDialog'
import type { ProductType as ServiceProductType } from '@/services/inventory.service'
import {
  buildAppointmentCreateContract,
  buildStaffSelectionOptions,
  getReservationConflictCode,
  isStaffAwareSettings,
  type StaffSelectionOption,
} from './create-reservation-staff'
import { ANTICIPO_EN_BLANCO, CamposDelAnticipo, importeValido, type AnticipoCapturado } from './components/CamposDelAnticipo'
import { useMesaDelGiro } from './mesa-del-giro'
import { suggestedPartySize } from './party-size'
import { SE_PUEDE_PEDIR_ANTICIPO } from './pedirAnticipo'
import { claveDeDuda } from './reagendar'

const createSchema = z
  .object({
    date: z.string().min(1, 'Selecciona una fecha'),
    startTime: z.string().min(1, 'Selecciona una hora'),
    // Un servicio puede durar menos de 15 min: el mínimo lo pone el SERVIDOR, que contesta con su motivo (hz:0adff0ce:D7).
    duration: z.coerce.number().min(1),
    partySize: z.coerce.number().min(1),
    // Service
    productId: z.string().optional(),
    // Guest
    guestMode: z.enum(['existing', 'new']),
    customerId: z.string().optional(),
    guestName: z.string().optional(),
    guestPhone: z.string().optional(),
    guestEmail: z.string().optional(),
    // Assignment
    assignedStaffId: z.string().optional(),
    // Additional
    specialRequests: z.string().optional(),
    internalNotes: z.string().optional(),
  })
  .refine(
    data => {
      if (data.guestMode === 'new' && !data.guestName) return false
      return true
    },
    { message: 'El nombre del invitado es requerido', path: ['guestName'] },
  )
  // Sólo el del invitado nuevo: con un cliente de la lista ese campo no se ve ni se manda (hz:0adff0ce:D7).
  .refine(data => data.guestMode !== 'new' || !data.guestEmail || z.string().email().safeParse(data.guestEmail).success, {
    message: 'El correo del invitado no es válido',
    path: ['guestEmail'],
  })

type CreateFormData = z.infer<typeof createSchema>
const SIN_PRODUCTOS: Awaited<ReturnType<typeof getProducts>> = []

type Envio = {
  data: CreateFormData
  mesa: TableOption | null
  allowOverCapacity?: boolean
  /** Lo que se le pide al cliente en cuanto la cita queda guardada (hz:0e9fdf20:D1). */
  anticipo?: { amount: number; sendWhatsApp: boolean }
}

/** El SERVIDOR manda el suyo con la reserva, que aquí todavía no existe. Si el suyo cambia, él contesta el motivo. */
const ANTICIPO_MINIMO = 10

const FECHA_INVALIDA = 'Invalid reservation datetime'
const guardadoDeReserva = (venueId: string | null | undefined) => ['crear-reserva', venueId]

/** ¿Se está mandando una cita? Mientras tanto no se cierra la ventana: con otra llave, el reintento crearía otra. */
export const useGuardandoReserva = () => {
  const { venueId } = useCurrentVenue()
  return useIsMutating({ mutationKey: guardadoDeReserva(venueId) }) > 0
}

/** ¿Se están buscando los horarios? «Guardar» espera: ellos dicen si la hora está libre y qué mesa le toca. */
const useBuscandoHorarios = () => {
  const { venueId } = useCurrentVenue()
  return (
    useIsFetching({
      predicate: ({ queryKey }) =>
        ['reservation-availability', 'reservation-product-staff', 'reservation-settings'].includes(String(queryKey[0])) &&
        queryKey[1] === venueId,
    }) > 0
  )
}

/** hz:0ce0cab8:D11: el «Guardar» de crear cita (página, lista y calendario): apagado mientras se manda o se buscan los horarios. */
export function BotonGuardarReserva({ submitRef }: { submitRef: MutableRefObject<(() => void) | null> }) {
  const { t } = useTranslation('reservations')
  const guardando = useGuardandoReserva()
  const buscando = useBuscandoHorarios()
  return (
    <Button onClick={() => submitRef.current?.()} disabled={guardando || buscando} data-testid="guardar-reserva">
      {guardando ? t('actions.saving') : buscando ? t('form.loadingSlots') : t('actions.save')}
    </Button>
  )
}

// --- Reusable form (used in both standalone page and modal) ---

interface CreateReservationFormProps {
  defaultDate?: string
  defaultStartTime?: string
  onSuccess?: (reservation: any) => void
  onCancel?: () => void
  /** Assign submitRef.current = handleSubmit callback so parent can trigger submit */
  submitRef?: MutableRefObject<(() => void) | null>
}

export function CreateReservationForm({
  defaultDate,
  defaultStartTime,
  onSuccess,
  onCancel: _onCancel,
  submitRef,
}: CreateReservationFormProps) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { venue, venueId, fullBasePath } = useCurrentVenue()
  const { formatDateISO, venueTimezone } = useVenueDateTime()
  const navigate = useNavigate()
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const [guestMode, setGuestMode] = useState<'existing' | 'new'>('new')
  const [customerSearch, setCustomerSearch] = useState('')
  const [selectedCustomerName, setSelectedCustomerName] = useState('')
  const [showCreateCustomerDialog, setShowCreateCustomerDialog] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [showServiceTypeSelector, setShowServiceTypeSelector] = useState(false)
  const [showServiceForm, setShowServiceForm] = useState(false)
  const [newServiceType, setNewServiceType] = useState<ServiceProductType | null>(null)
  /** Lo que pregunta antes de guardarse: `aviso` es lo que no cuadra; sin él, el horario está lleno (lo dice el SERVIDOR). */
  const [porConfirmar, setPorConfirmar] = useState<{ envio: Envio; aviso?: string; abierta: boolean } | null>(null)
  // Lo que la persona escogió: una mesa, «Sin mesa» o nada todavía. Nunca se cambia solo; la que se guarda es `mesaElegida`.
  const [mesaPedida, setMesaPedida] = useState<TableOption | 'ninguna' | null>(null)
  // Lo que se mandó sin saber si entró. Mientras no se cambie nada, la pantalla enseña eso mismo y el reintento lo repite, aunque
  // la lista ya traiga ocupada su propia mesa.
  const [sinRespuesta, setSinRespuesta] = useState<{ huella: string; envio: Envio } | null>(null)
  const huellaMandada = useRef('')
  // Sin tocarla, `watchDuration` se calcula; la que puso la persona manda hasta que elija un servicio que trae la suya.
  const [duracionAMano, setDuracionAMano] = useState(false)
  const guardando = useGuardandoReserva()
  const buscandoHorarios = useBuscandoHorarios()
  const mesa = useMesaDelGiro()
  const partySizeEdited = useRef(false)
  // Una llave por formulario abierto: el SERVIDOR reconoce el reintento tras perder la respuesta y devuelve la misma reserva.
  const { llave } = useLlaveDeLaVentana(true)
  const conCandado = useCandado()
  const { can } = useAccess()
  // El permiso con que el SERVIDOR deja dar de alta un servicio: quien sólo agenda no llena un formulario que le van a negar (hz:0e9fdf20:D25). El
  // mismo que «Crear servicio» en Servicios: un servicio no lleva inventario (hz:nube0000:na678329).
  const puedeCrearServicio = can('menu:create')
  /** `null`: el interruptor «Pedir anticipo» está apagado. */
  const [anticipo, setAnticipo] = useState<AnticipoCapturado | null>(null)
  const importeDelAnticipo = useRef<HTMLInputElement>(null)

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<CreateFormData>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      date: defaultDate || formatDateISO(new Date()),
      startTime: defaultStartTime || '',
      duration: 60,
      partySize: suggestedPartySize(venue?.type, false),
      productId: '',
      guestMode: 'new',
      guestName: '',
      guestPhone: '',
      guestEmail: '',
      assignedStaffId: '',
      specialRequests: '',
      internalNotes: '',
    },
  })

  const watchDate = watch('date')
  const watchPartySize = watch('partySize')
  const watchProductId = watch('productId')
  const watchAssignedStaffId = watch('assignedStaffId')
  const watchStartTime = watch('startTime')

  // D27: la sugerencia sigue al servicio elegido; lo que la persona escribió a mano manda.
  const suggestedSize = suggestedPartySize(venue?.type, !!watchProductId)
  useEffect(() => {
    if (!partySizeEdited.current) setValue('partySize', suggestedSize)
  }, [suggestedSize, setValue])

  // Fetch APPOINTMENTS_SERVICE products for the service selector
  const productsQuery = useQuery({
    queryKey: ['products', venueId, 'all'],
    queryFn: () => getProducts(venueId!),
    enabled: !!venueId,
    staleTime: 60_000,
  })
  const {
    data: allProducts = SIN_PRODUCTOS,
    isLoading: productsLoading,
    isFetching: productsFetching,
    isError: productsFailed,
  } = productsQuery

  // All bookable products
  const bookableProducts = useMemo(
    () =>
      allProducts.filter(
        p => p.active && [ProductType.APPOINTMENTS_SERVICE, ProductType.SERVICE, ProductType.EVENT, ProductType.CLASS].includes(p.type),
      ),
    [allProducts],
  )

  // Product combobox items (filtered by search)
  const productComboboxItems = useMemo<SearchComboboxItem[]>(() => {
    return bookableProducts
      .filter(p => !productSearch || includesNormalized(p.name ?? '', productSearch))
      .map(p => ({
        id: p.id,
        label: p.name,
        description: p.duration ? `${p.duration} min.` : undefined,
        endLabel: Number(p.price) > 0 ? `$${Number(p.price).toFixed(2)}` : undefined,
      }))
  }, [bookableProducts, productSearch])

  // Customer groups for create dialog
  const { data: customerGroupsData } = useQuery({
    queryKey: ['customer-groups', venueId],
    queryFn: () => customerService.getCustomerGroups(venueId!, {}),
    enabled: !!venueId && can('customer-groups:read'),
    staleTime: 60_000,
  })

  const selectedProduct = useMemo(() => bookableProducts.find(p => p.id === watchProductId), [bookableProducts, watchProductId])
  const isAppointmentProduct = selectedProduct?.type === ProductType.APPOINTMENTS_SERVICE

  const settingsQuery = useQuery({
    queryKey: ['reservation-settings', venueId],
    queryFn: () => reservationService.getSettings(venueId),
    enabled: !!venueId,
    staleTime: 60_000,
    retry: 1,
  })
  const { data: reservationSettings } = settingsQuery
  // La falla que dejó otra pantalla no cuenta: aquí se están pidiendo otra vez.
  const modoSabido = reservationSettings !== undefined || settingsQuery.isFetchedAfterMount
  const staffAware = isStaffAwareSettings({
    capacityMode: reservationSettings?.scheduling.capacityMode,
    showStaffPicker: reservationSettings?.publicBooking.showStaffPicker,
  })

  // Por personal, el SERVIDOR sólo acepta ésta (`resolveCanonicalAppointmentDuration`): se enseña fija (hz:0adff0ce:D8).
  const duracionPropia = selectedProduct?.duration ?? selectedProduct?.durationMinutes
  const duracionFija =
    staffAware && isAppointmentProduct ? (duracionPropia ?? reservationSettings?.scheduling.defaultDurationMin) : undefined

  const huella = JSON.stringify([watch(), mesaPedida, duracionAMano])
  const enDuda = sinRespuesta?.huella === huella ? sinRespuesta.envio : null
  // Por cupo, sin servicio o con uno sin duración, la de los Ajustes (hz:0adff0ce:D11). Una clase o un evento no la usan.
  const esClase = selectedProduct?.type === ProductType.CLASS || selectedProduct?.type === ProductType.EVENT
  const deLosAjustes = staffAware || esClase ? undefined : reservationSettings?.scheduling.defaultDurationMin
  const watchDuration =
    enDuda?.data.duration ?? duracionFija ?? (duracionAMano ? watch('duration') : (duracionPropia ?? deLosAjustes ?? 60))

  // Fetch staff members
  const staffQuery = useQuery({
    queryKey: ['team', venueId, 'active'],
    queryFn: () => teamService.getTeamMembers(venueId!, 1, 100),
    enabled: !!venueId,
    staleTime: 60_000,
  })

  const staffMembers = useMemo(() => staffQuery.data?.data ?? [], [staffQuery.data])

  const productStaffQuery = useQuery({
    queryKey: ['reservation-product-staff', venueId, watchProductId],
    queryFn: () => reservationService.getProductStaff(venueId, watchProductId!),
    enabled: !!venueId && !!watchProductId && isAppointmentProduct && staffAware,
    staleTime: 60_000,
    retry: 1,
  })

  // Fetch customers with search + infinite scroll (alphabetical)
  const debouncedCustomerSearch = useDebounce(customerSearch, 300)
  const {
    data: customersPages,
    isLoading: customersLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['customers-search', venueId, debouncedCustomerSearch],
    queryFn: ({ pageParam = 1 }) =>
      customerService.getCustomers(venueId!, {
        search: debouncedCustomerSearch || undefined,
        page: pageParam,
        pageSize: 30,
        sortOrder: 'asc',
      }),
    getNextPageParam: lastPage => {
      const { currentPage, totalPages } = lastPage.meta
      return currentPage < totalPages ? currentPage + 1 : undefined
    },
    initialPageParam: 1,
    enabled: !!venueId,
    staleTime: 30_000,
  })

  const { ambosOcultos, correo, telefono, nombre, nombreRepetido } = useContacto()
  const customerItems = useMemo<SearchComboboxItem[]>(() => {
    const allCustomers = customersPages?.pages.flatMap(p => p.data) ?? []
    return allCustomers.map(c => ({
      id: c.id,
      label: nombre(c) || 'Sin nombre',
      description: ambosOcultos(c) || [telefono(c), correo(c)].filter(Boolean).join(' · ') || undefined,
      note: nombreRepetido(c),
    }))
  }, [customersPages, ambosOcultos, correo, telefono, nombre, nombreRepetido])

  const elegirCliente = (id: string, label: string) => {
    setGuestMode('existing')
    setValue('guestMode', 'existing')
    setValue('customerId', id)
    setSelectedCustomerName(label)
    setCustomerSearch('')
  }

  // Fetch availability for selected date
  const horaDe = (slot: AvailableSlot) => DateTime.fromISO(slot.startsAt, { zone: 'utc' }).setZone(venueTimezone).toFormat('HH:mm')
  // Por personal, los horarios dependen del servicio: sin uno de cita el SERVIDOR no contesta.
  const faltaServicio = staffAware && !isAppointmentProduct
  const availabilityQuery = useQuery({
    queryKey: [
      'reservation-availability',
      venueId,
      watchDate,
      watchPartySize,
      watchDuration,
      watchProductId,
      watchAssignedStaffId,
      staffAware,
    ],
    queryFn: () =>
      reservationService.getAvailability(venueId, {
        date: watchDate,
        partySize: watchPartySize || undefined,
        duration: watchDuration || undefined,
        productId: watchProductId || undefined,
        productIds: staffAware && isAppointmentProduct && watchProductId ? [watchProductId] : undefined,
        // Sin la mesa elegida: cada horario ya trae las suyas, y preguntar otra vez borraba la hora recién tocada (hz:0ce0cab8:D9).
        staffId: watchAssignedStaffId || undefined,
        includeFull: staffAware && isAppointmentProduct ? true : undefined,
        // El SERVIDOR sí deja guardar una hora que ya empezó: que diga sus mesas y su personal.
        includePast: true,
        windowSemantics: staffAware && isAppointmentProduct ? 'base' : undefined,
      }),
    enabled: !!watchDate && modoSabido && !faltaServicio,
    retry: 1,
    // Con la ventana abierta un rato, otra persona pudo ocupar la hora.
    refetchInterval: guardando ? false : 60_000,
  })
  const availabilityData = availabilityQuery.data

  const availableSlots = useMemo(() => availabilityData?.slots ?? [], [availabilityData?.slots])

  // La hora, la mesa y la persona son lo que se escogió y nada las borra (como Square; founder, 24-dic: hz:0ce0cab8:D9). El
  // horario y la mesa que se guarda se calculan de ahí con la lista de este momento.
  const selectedSlot = (watchStartTime && availableSlots.find(slot => horaDe(slot) === watchStartTime)) || null
  const inicio = DateTime.fromISO(`${watchDate}T${watchStartTime}:00`, { zone: venueTimezone })
  const yaPaso = inicio < DateTime.now()
  // Se ofrecen las que faltan; una que ya pasó se elige en «Hora» (quien llegó sin cita).
  const horariosPorTocar = availableSlots.filter(slot => slot === selectedSlot || DateTime.fromISO(slot.startsAt) > DateTime.now())
  const mesasDeLaHora = (selectedSlot?.availableTables ?? []).filter(table => table.capacity >= Number(watchPartySize || 1))
  // hz:49549896:D1: el masaje o la clase de un hotel no necesita una mesa de su restaurante. En un restaurante sí la trae puesta: ahí la
  // «Reservación» se vende como cita.
  const empiezaSinMesa = venue?.type === VenueType.HOTEL_RESTAURANT && (isAppointmentProduct || selectedProduct?.type === ProductType.CLASS)
  // Sin escoger, la primera libre. La escogida que ya no está libre no se cambia por otra: se dice.
  const mesaElegida = enDuda
    ? enDuda.mesa
    : mesaPedida === 'ninguna'
      ? null
      : ((mesaPedida ? mesasDeLaHora.find(table => table.id === mesaPedida.id) : empiezaSinMesa ? null : mesasDeLaHora[0]) ?? null)
  // La mandada se enseña aunque la lista ya no la traiga.
  const mesasAElegir =
    mesaElegida && !mesasDeLaHora.some(table => table.id === mesaElegida.id) ? [mesaElegida, ...mesasDeLaHora] : mesasDeLaHora
  // La lista guardada en memoria puede ser vieja: sólo la recién traída dice que algo ya no está libre.
  const listaAlDia = !!availabilityData && availabilityQuery.isFetchedAfterMount && !availabilityQuery.isError && !enDuda && !guardando
  // Sin los Ajustes no se piden horarios: si ésos son los que no llegan, también se dice.
  const noCargaron = falloDeCarga(modoSabido ? availabilityQuery : settingsQuery)
  const reintentarHorarios = async () => {
    if (!settingsQuery.data) await settingsQuery.refetch()
    await queryClient.invalidateQueries({ queryKey: ['reservation-availability', venueId] })
  }
  const mesaPerdida = mesaPedida && mesaPedida !== 'ninguna' && !mesaElegida ? mesaPedida : null
  const sinMesa =
    mesaElegida || (empiezaSinMesa && !mesaPedida)
      ? ''
      : mesaPerdida || (availableSlots.length === 0 ? mesa.esComida : availableSlots.some(slot => slot.availableTables.length > 0))
        ? ` ${t('form.savedWithoutTable', { table: mesa.palabra.toLowerCase() })}`
        : ''
  const avisoDeMesa =
    selectedSlot && listaAlDia && mesaPerdida ? t('form.tableNotFree', { table: mesa.nombre(mesaPerdida.number) }) + sinMesa : ''
  const avisoDeHora =
    inicio.isValid && listaAlDia && (yaPaso || !selectedSlot)
      ? t(!yaPaso ? 'form.timeNotListed' : selectedSlot ? 'form.timePast' : 'form.timePastNotListed', { time: watchStartTime }) +
        (avisoDeMesa ? '' : sinMesa)
      : ''
  const avisoDeCarga = noCargaron ? t('form.slotsNotLoaded') + (mesaPerdida ? sinMesa : '') : ''
  const requiresProductStaffMapping = staffAware && isAppointmentProduct

  const staffSelectionOptions = useMemo(() => {
    // Undefined mapping data means "not loaded", not the legacy permissive
    // explicit=false state. A slow/failed request must not temporarily make
    // the full roster selectable.
    if (requiresProductStaffMapping && !productStaffQuery.data) return []
    return buildStaffSelectionOptions({
      members: staffMembers,
      mapping: requiresProductStaffMapping ? productStaffQuery.data : undefined,
      availableStaffIds: selectedSlot ? new Set(selectedSlot.availableStaff.map(staff => staff.id)) : undefined,
    })
  }, [staffMembers, requiresProductStaffMapping, productStaffQuery.data, selectedSlot])
  const productStaffUnavailable = requiresProductStaffMapping && (!productStaffQuery.data || productStaffQuery.data.staff.length === 0)

  useEffect(() => {
    // Sin opciones todavía no se sabe si la persona hace el servicio.
    if (!watchAssignedStaffId || staffSelectionOptions.length === 0) return
    const selectedStaff = staffSelectionOptions.find(option => option.staffId === watchAssignedStaffId)
    if (!selectedStaff || selectedStaff.reason === 'NOT_ELIGIBLE') {
      setValue('assignedStaffId', '')
      toast({
        title: t('form.staffClearedTitle', { name: [selectedStaff?.firstName, selectedStaff?.lastName].filter(Boolean).join(' ') }),
        description: t('form.staffClearedDescription'),
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` y `toast` cambian en cada pintada; no deciden nada
  }, [staffSelectionOptions, watchAssignedStaffId, setValue])

  /** La cita ya quedó guardada: pase lo que pase aquí, no es un error de crearla (se crearía otra). */
  const pedirAnticipo = async (id: string, porPedir: NonNullable<Envio['anticipo']>) => {
    try {
      const { whatsapp } = await reservationService.requestDeposit(venueId, id, porPedir)
      if (whatsapp === 'SENT') return { aviso: { description: t('detail.prepayment.requestedSent') }, faltaVerlo: false }
      const description = t(whatsapp === 'NOT_SENT' ? 'detail.prepayment.requestedCopy' : 'detail.prepayment.requestedNotSent')
      return { aviso: { description }, faltaVerlo: true }
    } catch (error: any) {
      const dudosa = esRespuestaDudosa(error)
      if (dudosa) queryClient.setQueryData(claveDeDuda(venueId, id), true)
      const title = dudosa
        ? t('form.prepaymentUnknown', { context: mesa.contexto })
        : t('form.prepaymentFailed', { context: mesa.contexto, reason: error.response.data?.message || t('toasts.error') })
      return { aviso: { title, variant: 'destructive' as const }, faltaVerlo: true }
    }
  }

  // Create mutation
  const createMutation = useMutation({
    mutationKey: guardadoDeReserva(venueId),
    mutationFn: async ({ data, mesa: mesaDelEnvio, allowOverCapacity = false, anticipo: porPedir }: Envio) => {
      const startsAtDt = DateTime.fromISO(`${data.date}T${data.startTime}:00`, { zone: venueTimezone })
      const endsAtDt = startsAtDt.plus({ minutes: data.duration })

      if (!startsAtDt.isValid) {
        throw new Error(FECHA_INVALIDA)
      }

      const startsAt = startsAtDt.toUTC().toISO()
      const endsAt = endsAtDt.toUTC().toISO()

      if (!startsAt || !endsAt) {
        throw new Error(FECHA_INVALIDA)
      }

      const appointmentProductId = allProducts.some(
        product => product.id === data.productId && product.type === ProductType.APPOINTMENTS_SERVICE,
      )
        ? data.productId
        : undefined

      const reservation = await reservationService.createReservation(
        venueId,
        {
          startsAt,
          endsAt,
          duration: data.duration,
          partySize: data.partySize,
          channel: 'DASHBOARD',
          productId: data.productId || undefined,
          ...buildAppointmentCreateContract({
            staffAware,
            appointmentProductId,
            allowOverCapacity,
          }),
          customerId: data.guestMode === 'existing' && data.customerId ? data.customerId : undefined,
          guestName: data.guestMode === 'new' ? data.guestName : undefined,
          // Con un cliente de la lista esos campos no se ven: lo que se haya escrito antes era de otra persona.
          guestPhone: (data.guestMode === 'new' && data.guestPhone) || undefined,
          guestEmail: (data.guestMode === 'new' && data.guestEmail) || undefined,
          tableId: mesaDelEnvio?.id,
          assignedStaffId: data.assignedStaffId || undefined,
          specialRequests: data.specialRequests || undefined,
          internalNotes: data.internalNotes || undefined,
        },
        llave,
      )
      return { reservation, anticipo: porPedir && (await pedirAnticipo(reservation.id, porPedir)) }
    },
    onSuccess: ({ reservation, anticipo: pedido }) => {
      toast({ title: t('toasts.createSuccess'), ...pedido?.aviso })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
      onSuccess?.(reservation)
      if (!onSuccess || pedido?.faltaVerlo) navigate(`${fullBasePath}/reservations/${reservation.id}`)
    },
    onError: (error: any, variables) => {
      // External Google Calendar busy-block conflict — backend currently
      // signals this as a 409 ConflictError with a Spanish message and no
      // structured code (see avoqado-server `dashboard/reservation.dashboard.service.ts`).
      // Defensive: also accept a future `code` field so we can stop pattern
      // matching once the backend adds one without redeploying the dashboard.
      const yaSeMando = error?.response?.data?.error === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY'
      const sinSaber = error?.response ? sinRespuestaClara(error) : error?.message !== FECHA_INVALIDA
      if (sinSaber) setSinRespuesta({ huella: huellaMandada.current, envio: variables })
      else if (!yaSeMando) setSinRespuesta(null)
      const status = error?.response?.status
      const message = error?.response?.data?.message ?? ''
      // Algo se ocupó mientras tanto: la lista se vuelve a pedir para que la mesa y la hora digan lo de ahora.
      const code = getReservationConflictCode(error)
      if (status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['reservation-availability', venueId] })
      }
      if (status === 409 && code === 'OVER_CAPACITY_CONFIRMATION_REQUIRED') {
        setPorConfirmar({ envio: variables, abierta: true })
        return
      }
      if (status === 409 && code === 'APPOINTMENT_WINDOW_CHANGED') {
        void queryClient.invalidateQueries({ queryKey: ['products', venueId, 'all'] })
        // La de un servicio sin duración propia sale de los Ajustes.
        void queryClient.invalidateQueries({ queryKey: ['reservation-settings', venueId] })
        toast({
          title: t('form.windowChangedTitle'),
          description: t('form.windowChangedDescription'),
          variant: 'destructive',
        })
        return
      }
      if (yaSeMando || sinSaber) {
        queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
        queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
        toast({
          title: t(yaSeMando ? 'form.saveAlreadySentTitle' : 'form.saveUnknownTitle'),
          description: t(yaSeMando ? 'form.saveAlreadySentDescription' : 'form.saveUnknownDescription'),
          variant: 'destructive',
        })
        return
      }
      const isExternalCalendarBusy = code === 'external_calendar_busy' || (status === 409 && /calendario\s+externo/i.test(message))
      if (isExternalCalendarBusy) {
        toast({
          title: t('googleCalendar:reservationBusyError'),
          variant: 'destructive',
        })
        return
      }
      toast({
        title: tCommon('error'),
        description: message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  // El error ya lo enseña `onError`. Ya guardada, otro toque mientras la ventana se cierra no crea otra.
  const guardar = (envio: Envio) => {
    if (!createMutation.isSuccess) void conCandado(() => createMutation.mutateAsync(envio)).catch(() => {})
  }

  // Lo que va a cobrar la cuenta de la cita: el precio es de una persona. Con «Personas» a medio escribir, el de una.
  const personas = Math.max(1, Number(watchPartySize) || 1)
  const precio = selectedProduct ? Number(selectedProduct.price) : 0
  const total = (Math.round(precio * 100) * personas) / 100
  const cobraEnLinea = reservationSettings?.canChargeOnline
  const ofreceAnticipo = SE_PUEDE_PEDIR_ANTICIPO && cobraEnLinea !== undefined && total >= ANTICIPO_MINIMO && can('reservations:update')
  const anticipoPrendido = ofreceAnticipo && cobraEnLinea ? anticipo : null
  // De un cliente de la lista no se sabe aquí si tiene teléfono: si no, el SERVIDOR contesta que no se mandó.
  const conTelefono = guestMode === 'existing' || !!watch('guestPhone')?.trim()

  // Expose submit to parent via ref
  const onSubmit = handleSubmit(data => {
    if (buscandoHorarios) return
    // Un servicio recién creado aquí: hasta que llegue no se ve ni se sabe cuánto dura.
    if (watchProductId && !selectedProduct && (productsFetching || productsFailed)) {
      if (!productsFetching) void productsQuery.refetch()
      toast({ title: t('form.loadingService') })
      return
    }
    if (productStaffUnavailable) {
      toast({
        title: tCommon('error'),
        description: t(productStaffQuery.data ? 'form.staffMappingRequired' : 'form.staffMappingLoadError'),
        variant: 'destructive',
      })
      return
    }
    if (anticipoPrendido && !importeValido(anticipoPrendido.importe, ANTICIPO_MINIMO, total)) {
      setAnticipo({ ...anticipoPrendido, revisado: true })
      importeDelAnticipo.current?.focus()
      return
    }
    const porPedir = anticipoPrendido
      ? { amount: Number(anticipoPrendido.importe), sendWhatsApp: anticipoPrendido.porWhatsApp && conTelefono }
      : undefined
    huellaMandada.current = huella
    // La cita se repite igual; el anticipo todavía no se pidió, así que va el que se ve ahora.
    if (enDuda) return guardar({ ...enDuda, anticipo: porPedir })
    const envio = { data: { ...data, duration: watchDuration }, mesa: mesaElegida, anticipo: porPedir }
    // Una hora que ya pasó es quien llegó sin cita: no se pregunta. Lo demás que no cuadra, sí (como Toast y Cal.com).
    if ((avisoDeHora && !yaPaso) || mesaPerdida) {
      return setPorConfirmar({
        envio,
        abierta: true,
        aviso: ([avisoDeHora || avisoDeCarga, avisoDeMesa].filter(Boolean).join(' ') || sinMesa).trim(),
      })
    }
    guardar(envio)
  })
  if (submitRef) {
    submitRef.current = onSubmit
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
      <NoCerrarMientras guarda={guardando} />
      {/* ─── LEFT COLUMN: Main form ─── */}
      <div className="space-y-8">
        {/* Cliente */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold">{t('form.sections.customer', { defaultValue: 'Cliente' })}</h3>
          {guestMode === 'existing' && selectedCustomerName ? (
            <div className="flex items-center gap-3 h-12 px-4 rounded-lg border border-input">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium flex-1 truncate">{selectedCustomerName}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground"
                onClick={() => {
                  setGuestMode('new')
                  setValue('guestMode', 'new')
                  setValue('customerId', '')
                  setSelectedCustomerName('')
                  setCustomerSearch('')
                }}
              >
                {t('form.changeCustomer', { defaultValue: 'Cambiar' })}
              </Button>
            </div>
          ) : (
            <SearchCombobox
              placeholder={t('form.searchCustomer', { defaultValue: 'Buscar cliente por nombre, teléfono o email...' })}
              items={customerItems}
              isLoading={customersLoading}
              value={customerSearch}
              onChange={setCustomerSearch}
              onSelect={item => elegirCliente(item.id, item.label)}
              onCreateNew={() => setShowCreateCustomerDialog(true)}
              createNewLabel={() => `+ ${t('form.createCustomer', { defaultValue: 'Crear cliente' })}`}
              onLoadMore={() => fetchNextPage()}
              hasMore={!!hasNextPage}
              isLoadingMore={isFetchingNextPage}
            />
          )}
        </div>

        {/* Servicios y artículos */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold">{t('form.sections.service', { defaultValue: 'Servicios y productos' })}</h3>
          {productsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {tCommon('loading')}
            </div>
          ) : bookableProducts.length === 0 && falloDeCarga(productsQuery) ? (
            <AvisoDeCarga query={productsQuery} hayDatos={false} />
          ) : bookableProducts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center space-y-2">
              <p className="text-sm text-muted-foreground">
                {t(puedeCrearServicio ? 'form.noServicesAvailable' : 'form.noServicesAskManager')}
              </p>
              {puedeCrearServicio && (
                <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setShowServiceTypeSelector(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  {t('form.createService', { defaultValue: 'Crear servicio' })}
                </Button>
              )}
            </div>
          ) : selectedProduct ? (
            <div className="flex items-center gap-3 h-12 px-4 rounded-lg border border-input">
              <span className="text-sm font-medium flex-1 truncate">{selectedProduct.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground"
                onClick={() => {
                  setValue('productId', '')
                  setProductSearch('')
                  setAnticipo(null)
                }}
              >
                {t('form.changeService', { defaultValue: 'Cambiar' })}
              </Button>
            </div>
          ) : (
            <SearchCombobox
              placeholder={t('form.searchService', { defaultValue: 'Buscar servicio por nombre...' })}
              items={productComboboxItems}
              isLoading={productsLoading}
              value={productSearch}
              onChange={setProductSearch}
              onSelect={item => {
                setValue('productId', item.id)
                const elegido = bookableProducts.find(p => p.id === item.id)
                if (elegido?.duration ?? elegido?.durationMinutes) setDuracionAMano(false)
                setProductSearch('')
              }}
              onCreateNew={puedeCrearServicio ? () => setShowServiceTypeSelector(true) : undefined}
              createNewLabel={() => t('form.createService', { defaultValue: 'Crear servicio' })}
            />
          )}

          {/* Selected service summary */}
          {selectedProduct && (
            <div className="flex items-center justify-between text-sm px-1">
              <span>{selectedProduct.name}</span>
              <div className="flex items-center gap-3 text-muted-foreground">
                {selectedProduct.duration && <span>{selectedProduct.duration} min.</span>}
                {precio > 0 && <span className="text-foreground">{`$${precio.toFixed(2)}${personas > 1 ? ` × ${personas}` : ''}`}</span>}
              </div>
            </div>
          )}

          {/* Subtotal / Total */}
          <div className="border-t border-border pt-3 space-y-1.5">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Subtotal</span>
              <span>${total.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold">
              <span>Total</span>
              <span>${total.toFixed(2)}</span>
            </div>
          </div>

          {ofreceAnticipo && (
            <div className="space-y-3 rounded-lg border border-input p-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="pedir-anticipo">{t('detail.prepayment.request')}</Label>
                <Switch
                  id="pedir-anticipo"
                  checked={!!anticipoPrendido}
                  onCheckedChange={prender => setAnticipo(prender ? ANTICIPO_EN_BLANCO : null)}
                  disabled={!cobraEnLinea || guardando}
                  data-tour="reservation-create-prepayment"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {t(cobraEnLinea ? 'detail.prepayment.requestDescription' : 'form.prepaymentNeedsOnlineCharges')}
              </p>
              {anticipoPrendido && (
                <CamposDelAnticipo
                  capturado={anticipoPrendido}
                  onCambio={setAnticipo}
                  minimo={ANTICIPO_MINIMO}
                  maximo={total}
                  conTelefono={conTelefono}
                  ocupado={guardando}
                  importeRef={importeDelAnticipo}
                />
              )}
            </div>
          )}
        </div>

        {/* Fecha y hora */}
        <div className="space-y-4">
          <h3 className="text-base font-semibold">{t('form.sections.dateTime', { defaultValue: 'Fecha y hora' })}</h3>

          {/* Date + Time + Duration + Party — compact grid */}
          <div className="grid grid-cols-2 gap-3">
            <DatePicker
              value={watchDate ? new Date(watchDate + 'T12:00:00') : undefined}
              onChange={date => {
                if (date) {
                  const yyyy = date.getFullYear()
                  const mm = String(date.getMonth() + 1).padStart(2, '0')
                  const dd = String(date.getDate()).padStart(2, '0')
                  setValue('date', `${yyyy}-${mm}-${dd}`, { shouldValidate: true })
                }
              }}
            />
            <TimePicker
              value={watchStartTime || undefined}
              onChange={time => {
                setValue('startTime', time, { shouldValidate: true })
              }}
              error={!!errors.startTime}
            />
          </div>
          {/* D111: la hora se pintaba en rojo sin decir qué faltaba. */}
          {errors.startTime && <p className="-mt-2 text-xs text-destructive">{t('form.validation.startTimeRequired')}</p>}
          {avisoDeHora && (
            <p role="status" className="-mt-2 text-xs text-amber-700 dark:text-amber-400">
              {avisoDeHora}
            </p>
          )}
          {avisoDeCarga && (
            <div role="status" className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-destructive">{avisoDeCarga}</p>
              <BotonReintentar query={{ ...(modoSabido ? availabilityQuery : settingsQuery), refetch: reintentarHorarios }} />
            </div>
          )}

          {/* Duration + Party size + End time info */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">{t('form.fields.duration', { defaultValue: 'Duración' })}</Label>
              <Select
                disabled={!!duracionFija}
                value={String(watchDuration)}
                onValueChange={v => {
                  setValue('duration', Number(v))
                  setDuracionAMano(true)
                }}
              >
                <SelectTrigger aria-label={t('form.fields.duration', { defaultValue: 'Duración' })} className="w-[88px] h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* La que se ve, la del servicio y la de los Ajustes también, aunque no sean de las de siempre. */}
                  {[...new Set([15, 30, 45, 60, 90, 120, 150, 180, Number(watchDuration), duracionPropia ?? deLosAjustes ?? 60])]
                    .sort((a, b) => a - b)
                    .map(min => (
                      <SelectItem key={min} value={String(min)}>
                        {min} min
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {duracionFija && (
                <span className="text-xs text-muted-foreground">
                  {t(duracionPropia ? 'form.durationFromService' : 'form.durationFromSettings')}
                </span>
              )}
            </div>
            <div className="w-px h-4 bg-border" />
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">{t('form.fields.partySize', { defaultValue: 'Personas' })}</Label>
              <Input
                type="number"
                min={1}
                className="w-14 h-8 text-center text-xs"
                {...register('partySize', {
                  onChange: () => {
                    partySizeEdited.current = true
                  },
                })}
              />
            </div>
            {inicio.isValid && (
              <>
                <div className="w-px h-4 bg-border" />
                <span className="text-xs text-muted-foreground">
                  {watchStartTime} — {inicio.plus({ minutes: watchDuration }).toFormat('HH:mm')}
                </span>
              </>
            )}
          </div>
          {errors.partySize && <p className="-mt-2 text-xs text-destructive">{t('form.validation.partySizeMin')}</p>}

          {faltaServicio && !watchProductId && modoSabido && <p className="text-xs text-muted-foreground">{t('form.pickServiceFirst')}</p>}

          {/* Availability slots — shown as selectable time grid */}
          {horariosPorTocar.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  {t('form.availableSlots', { defaultValue: 'Horarios disponibles' })}
                </p>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {horariosPorTocar.length} {horariosPorTocar.length === 1 ? 'horario' : 'horarios'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto rounded-lg border border-border/50 p-3 bg-muted/20">
                {horariosPorTocar.map(slot => {
                  const timeStr = horaDe(slot)
                  const isSelected = selectedSlot?.startsAt === slot.startsAt
                  const isFull = slot.available === false && slot.reason === 'FULL'
                  return (
                    <button
                      key={slot.startsAt}
                      type="button"
                      onClick={() => setValue('startTime', timeStr, { shouldValidate: true })}
                      className={cn(
                        'inline-flex items-center h-8 px-3 rounded-md text-xs font-medium tabular-nums transition-all duration-150 cursor-pointer',
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/30'
                          : isFull
                            ? 'border border-destructive/40 bg-destructive/5 text-destructive hover:bg-destructive/10'
                            : 'bg-background text-foreground hover:bg-accent/60 border border-border/60',
                      )}
                    >
                      {timeStr}
                      {isFull ? <span className="ml-1.5">{t('form.slotFull')}</span> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Assignment — Mesa (sólo si el negocio tiene; el horario elegido ya trae una puesta y se guarda) + Personal.
            Una debajo de otra: lado a lado, «Sin mesa» no dejaba leer el nombre. */}
        <div className="grid gap-3">
          {mesasAElegir.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{mesa.palabra}</Label>
              <TablePicker
                tables={mesasAElegir}
                value={mesaElegida?.id ?? ''}
                onChange={v => setMesaPedida(mesasAElegir.find(table => table.id === v) ?? 'ninguna')}
                placeholder={t('form.selectTable', { table: mesa.palabra.toLowerCase() })}
                noneLabel={t('noTable', { table: mesa.palabra.toLowerCase() })}
                formatLabel={table =>
                  t('form.tableCapacity', {
                    name: mesa.nombre(table.number),
                    capacity: table.capacity,
                    defaultValue: `{{name}} ({{capacity}} personas)`,
                  }) as string
                }
              />
            </div>
          )}

          {avisoDeMesa && (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
              {avisoDeMesa}
            </p>
          )}

          <div className="space-y-1.5" data-tour="reservation-staff-picker">
            <Label className="text-xs text-muted-foreground">{t('form.fields.staff', { defaultValue: 'Personal asignado' })}</Label>
            <StaffPicker
              staff={staffSelectionOptions}
              value={watch('assignedStaffId') || ''}
              onChange={v => setValue('assignedStaffId', v)}
              placeholder={t('form.selectStaff', { defaultValue: 'Buscar personal…' })}
              noneLabel={t('noStaff', { defaultValue: 'Sin asignar' })}
              isLoading={staffQuery.isLoading || (requiresProductStaffMapping && productStaffQuery.isLoading)}
              reasonLabels={{
                NOT_ELIGIBLE: t('form.staffNotEligible'),
                UNAVAILABLE: t('form.staffUnavailable'),
              }}
            />
            {requiresProductStaffMapping && falloDeCarga(productStaffQuery) ? (
              <div className="space-y-2">
                <p className="text-xs text-destructive">{t('form.staffMappingLoadError')}</p>
                <BotonReintentar query={productStaffQuery} />
              </div>
            ) : null}
            <AvisoDeCarga query={staffQuery} hayDatos={staffQuery.data !== undefined} />
            {requiresProductStaffMapping && productStaffQuery.data && productStaffQuery.data.staff.length === 0 ? (
              <p className="text-xs text-destructive">{t('form.staffMappingRequired')}</p>
            ) : null}
          </div>
        </div>

        {/* Notas */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold">{t('form.sections.notes', { defaultValue: 'Notas' })}</h3>
          <Textarea
            {...register('internalNotes')}
            placeholder={t('form.placeholders.internalNotes', { defaultValue: 'Notas de la cita' })}
            rows={4}
            className="resize-y"
          />
        </div>
      </div>

      {/* ─── RIGHT COLUMN: Customer card ─── */}
      <div>
        <div className="rounded-xl border border-border p-5 sticky top-6">
          {guestMode === 'existing' && watch('customerId') ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/10">
                  <User className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm">{selectedCustomerName}</h4>
                  <p className="text-xs text-muted-foreground">{t('form.customerSelected', { defaultValue: 'Cliente seleccionado' })}</p>
                </div>
              </div>
              {/* Special requests for existing customer */}
              <div className="space-y-1.5 pt-2">
                <Label className="text-xs text-muted-foreground">
                  {t('form.fields.specialRequests', { defaultValue: 'Peticiones especiales' })}
                </Label>
                <Textarea
                  {...register('specialRequests')}
                  placeholder={t('form.placeholders.specialRequests', { defaultValue: 'Alergias, preferencias...' })}
                  rows={2}
                  className="resize-y text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-muted">
                  <User className="h-5 w-5 text-muted-foreground" />
                </div>
                <div>
                  <h4 className="font-semibold text-sm">
                    {guestMode === 'new'
                      ? t('form.newGuest', { defaultValue: 'Nuevo invitado' })
                      : t('form.noCustomerSelected', { defaultValue: 'No se ha seleccionado ningún cliente' })}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {guestMode === 'new'
                      ? t('form.fillGuestInfo', { defaultValue: 'Completa los datos del invitado' })
                      : t('form.selectCustomerHint', { defaultValue: 'Selecciona un cliente para consultar sus datos' })}
                  </p>
                </div>
              </div>

              {guestMode === 'new' && (
                <div className="space-y-3 pt-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('form.fields.guestName', { defaultValue: 'Nombre' })}</Label>
                    <Input
                      {...register('guestName')}
                      placeholder={t('form.placeholders.guestName', { defaultValue: 'Nombre del invitado' })}
                    />
                    {errors.guestName && <p className="text-xs text-destructive">{t('form.validation.guestNameRequired')}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('form.fields.guestPhone', { defaultValue: 'Teléfono' })}</Label>
                    <Input {...register('guestPhone')} placeholder={t('form.placeholders.guestPhone', { defaultValue: '+52 ...' })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('form.fields.guestEmail', { defaultValue: 'Email' })}</Label>
                    <Input
                      type="email"
                      {...register('guestEmail')}
                      placeholder={t('form.placeholders.guestEmail', { defaultValue: 'correo@ejemplo.com' })}
                    />
                    {errors.guestEmail && <p className="text-xs text-destructive">{t('form.validation.emailInvalid')}</p>}
                  </div>

                  {/* Special requests */}
                  <div className="space-y-1.5 pt-2">
                    <Label className="text-xs text-muted-foreground">
                      {t('form.fields.specialRequests', { defaultValue: 'Peticiones especiales' })}
                    </Label>
                    <Textarea
                      {...register('specialRequests')}
                      placeholder={t('form.placeholders.specialRequests', { defaultValue: 'Alergias, preferencias...' })}
                      rows={2}
                      className="resize-y text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Create Customer Dialog */}
      <Dialog open={showCreateCustomerDialog} onOpenChange={setShowCreateCustomerDialog}>
        {showCreateCustomerDialog && (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t('form.createCustomer', { defaultValue: 'Crear cliente' })}</DialogTitle>
            </DialogHeader>
            <CustomerForm
              venueId={venueId!}
              groups={customerGroupsData?.data || []}
              onSuccess={nuevo => {
                setShowCreateCustomerDialog(false)
                elegirCliente(nuevo.id, nombre(nuevo) || 'Sin nombre')
                queryClient.invalidateQueries({ queryKey: ['customers-search', venueId] })
              }}
            />
          </DialogContent>
        )}
      </Dialog>

      {/* Create Service — Type Selector → Form */}
      <ServiceTypeSelectorDialog
        open={showServiceTypeSelector}
        onOpenChange={setShowServiceTypeSelector}
        onSelect={type => {
          setNewServiceType(type)
          setShowServiceForm(true)
        }}
      />
      <ServiceFormDialog
        open={showServiceForm}
        onOpenChange={setShowServiceForm}
        mode="create"
        serviceType={newServiceType}
        onSuccess={(productId, duracion) => {
          setShowServiceForm(false)
          setValue('productId', productId)
          if (duracion) setDuracionAMano(false)
          setProductSearch('')
          queryClient.invalidateQueries({ queryKey: ['products', venueId] })
        }}
      />

      <AlertDialog
        open={!!porConfirmar?.abierta}
        // El texto se queda mientras la ventana se desvanece.
        onOpenChange={abierta => setPorConfirmar(actual => actual && { ...actual, abierta })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(porConfirmar?.aviso ? 'form.saveAnywayTitle' : 'form.overCapacityTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{porConfirmar?.aviso ?? t('form.overCapacityDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t(porConfirmar?.aviso ? 'form.saveAnywayCancel' : 'form.overCapacityCancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!porConfirmar?.abierta) return
                guardar(porConfirmar.aviso ? porConfirmar.envio : { ...porConfirmar.envio, allowOverCapacity: true })
              }}
            >
              {t(porConfirmar?.aviso ? 'form.saveAnywayConfirm' : 'form.overCapacityConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// --- Standalone page wrapper (existing route) ---

export default function CreateReservation() {
  const { t } = useTranslation('reservations')
  const { contexto } = useMesaDelGiro()
  const { fullBasePath } = useCurrentVenue()
  const navigate = useNavigate()
  const submitRef = useMemo<MutableRefObject<(() => void) | null>>(() => ({ current: null }), [])

  return (
    <div className="p-4 bg-background text-foreground max-w-5xl">
      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" onClick={() => navigate(`${fullBasePath}/reservations`)}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{t('form.createTitle', { context: contexto })}</h1>
        </div>
        <BotonGuardarReserva submitRef={submitRef} />
      </div>

      <CreateReservationForm submitRef={submitRef} />
    </div>
  )
}

// ---------- Sub-components ----------

type StaffOption = Pick<StaffSelectionOption, 'staffId' | 'firstName' | 'lastName' | 'disabled' | 'reason'>

interface StaffPickerProps {
  staff: StaffOption[]
  value: string
  onChange: (id: string) => void
  placeholder: string
  noneLabel: string
  isLoading?: boolean
  reasonLabels: Record<'NOT_ELIGIBLE' | 'UNAVAILABLE', string>
}

function StaffPicker({ staff, value, onChange, placeholder, noneLabel, isLoading, reasonLabels }: StaffPickerProps) {
  const [search, setSearch] = useState('')

  const labelFor = (s: StaffOption) => `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || s.staffId

  const selected = useMemo(() => (value ? (staff.find(s => s.staffId === value) ?? null) : null), [staff, value])

  const items = useMemo<SearchComboboxItem[]>(() => {
    const filtered = !search ? staff : staff.filter(s => includesNormalized(labelFor(s), search))
    return filtered.map(s => ({
      id: s.staffId,
      label: labelFor(s),
      disabled: s.disabled,
      disabledLabel: s.reason ? reasonLabels[s.reason] : undefined,
    }))
  }, [staff, search, reasonLabels])

  if (selected) {
    return (
      <div className="flex items-center gap-2 h-12 px-3 rounded-md border border-input bg-transparent">
        <span className="text-sm flex-1 truncate">{labelFor(selected)}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground cursor-pointer"
          onClick={() => {
            onChange('')
            setSearch('')
          }}
        >
          <X className="h-3.5 w-3.5 mr-1" />
          {noneLabel}
        </Button>
      </div>
    )
  }

  return (
    <SearchCombobox
      placeholder={placeholder}
      items={items}
      isLoading={isLoading}
      value={search}
      onChange={setSearch}
      onSelect={item => {
        onChange(item.id)
        setSearch('')
      }}
    />
  )
}

interface TableOption {
  id: string
  number: string | number
  capacity: number
}

interface TablePickerProps {
  tables: TableOption[]
  value: string
  onChange: (id: string) => void
  placeholder: string
  noneLabel: string
  formatLabel: (table: TableOption) => string
}

function TablePicker({ tables, value, onChange, placeholder, noneLabel, formatLabel }: TablePickerProps) {
  const [search, setSearch] = useState('')

  const selected = useMemo(() => (value ? (tables.find(t => t.id === value) ?? null) : null), [tables, value])

  const items = useMemo<SearchComboboxItem[]>(() => {
    const filtered = !search ? tables : tables.filter(tbl => includesNormalized(formatLabel(tbl), search))
    return filtered.map(tbl => ({ id: tbl.id, label: formatLabel(tbl) }))
  }, [tables, search, formatLabel])

  if (selected) {
    return (
      <div className="flex items-center gap-2 h-12 px-3 rounded-md border border-input bg-transparent">
        <span className="text-sm flex-1 truncate">{formatLabel(selected)}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground cursor-pointer"
          onClick={() => {
            onChange('')
            setSearch('')
          }}
        >
          <X className="h-3.5 w-3.5 mr-1" />
          {noneLabel}
        </Button>
      </div>
    )
  }

  return (
    <SearchCombobox
      placeholder={placeholder}
      items={items}
      value={search}
      onChange={setSearch}
      onSelect={item => {
        onChange(item.id)
        setSearch('')
      }}
    />
  )
}
