import api from '@/api'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { PermissionGate } from '@/components/PermissionGate'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAuth } from '@/context/AuthContext'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useSocket } from '@/context/SocketContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga, reintentarSirve } from '@/lib/falloDeCarga'
import { cn } from '@/lib/utils'
import { TpvSettingsForm } from '@/pages/Settings/components/TpvSettingsForm'
import { paymentProviderAPI, type MerchantAccount } from '@/services/paymentProvider.service'
import { terminalAPI, TerminalStatus, type BlockingTerminalPaymentRequest } from '@/services/superadmin-terminals.service'
import {
  generateActivationCode,
  getTpvById,
  type CajaDeLaFicha,
  type DisplayModeRequest,
  type EffectiveDeviceCapabilities,
} from '@/services/tpv.service'
import { StaffRole } from '@/types'
import { type TpvCommandPayload, TpvCommandType } from '@/types/tpv-commands'
import { getIntlLocale } from '@/utils/i18n-locale'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  AppWindow,
  BatteryMedium,
  ChevronDown,
  MessageSquare,
  ArrowLeft,
  Clock,
  Cpu,
  CreditCard,
  Gauge,
  Home,
  Info,
  Key,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  MemoryStick,
  Microchip,
  MonitorCog,
  Paintbrush,
  PencilIcon,
  PowerOff,
  RotateCcw,
  SaveIcon,
  Settings,
  Shield,
  Unlink,
  Wifi,
  Wrench,
  XIcon,
  Zap,
} from 'lucide-react'
import { DateTime } from 'luxon'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import * as z from 'zod'
import { ActivationCodeDialog } from './ActivationCodeDialog'
import { CommandHistoryTable } from './components/CommandHistoryTable'
import { getDisplayModeRefetchInterval } from './components/DisplayModeRequestControl'
import { MessagesTab } from './components/MessagesTab'
import { RemoteCommandPanel } from './components/RemoteCommandPanel'
import { PERMISOS_DEL_PANEL_DE_COMANDOS } from './components/permisosDelPanelDeComandos'
import { CustomerDisplaySection } from './customer-display/CustomerDisplaySection'
import { DeviceSetupBlock, type DeviceMenusDeLaFicha } from './components/DeviceSetupBlock'
import { useIrALaSeccion } from './components/useIrALaSeccion'
import { papelDelAparato, type AreaDeLaFicha } from './papelDelAparato'
import { acceptsRemoteCommands, canActivate, canConfigurePayments, canOfferActivation, canSendCommand, getDeviceActionPolicy, remoteActivationBlock } from './deviceCapabilities'
import { DeviceBatteryCell, DeviceIcon, DeviceIdCell, DeviceStatusPill, DeviceSystemCell } from './components/DeviceListCells'
import { RenameDeviceDialog } from './components/RenameDeviceDialog'
import { ScreenLockSection } from './components/ScreenLockSection'
import { muestraBloqueoDePantalla, type ScreenLockLastChange } from './screenLock'
import { useDeviceSubtitle } from './components/useDeviceListLabels'
import {
  cuentasAlQuitar,
  cuentasAlVincular,
  getAppVersion,
  getDeviceIdentifier,
  getDevicePerformance,
  getDeviceRole,
  getLiveActionBlock,
  LIVE_ACTION_BLOCK_TEXT,
  asignadasQueBloquean,
  cuentasQueHeredaDelNegocio,
  llaveDeAngelPayEnOtroNegocio,
  looksLikeWindows,
  sePuedeVincular,
  type DeviceListInput,
} from './deviceListPresentation'
import { isProviderCompatibleWithBrand } from '@/lib/providerDeviceCompatibility'

/** Cada cuánto se refresca sola la ficha de una computadora con el POS de Windows (hz:a5fa2439:D2). */
const WINDOWS_DETAIL_REFETCH_MS = 15_000

// Valid tab values for URL hash
const VALID_TABS = ['info', 'commands', 'messages', 'settings', 'security'] as const
type TabValue = (typeof VALID_TABS)[number]

// Type for the form values
type TpvFormValues = {
  name: string
  serialNumber?: string
  type?: string
  brand?: string
  model?: string
  status?: string
}

interface TpvCommandMutationVariables {
  terminalId: string
  venueId: string
  command: TpvCommandType
  payload?: TpvCommandPayload
}

interface TpvData {
  id: string
  name: string
  serialNumber: string
  type?: string
  brand?: string // Hardware manufacturer (PAX, Ingenico, etc.)
  model?: string // Hardware model (A910S, D220, etc.)
  status?: string
  lastHeartbeat?: string
  config?: any // JSON field
  venueId: string
  createdAt?: string
  updatedAt?: string
  version?: string
  ipAddress?: string
  activatedAt?: string | null // 🆕 Activation timestamp (null = not activated)
  isLocked?: boolean // 🆕 Whether terminal is remotely locked
  lockReason?: string | null // 🆕 Why terminal was locked
  lockedAt?: string | null // 🆕 When terminal was locked
  lockedBy?: string | null // 🆕 StaffId who locked
  customerDisplayInverted: boolean
  capabilities: EffectiveDeviceCapabilities
  customerDisplayRequest?: DisplayModeRequest | null
  selfRegistered?: boolean
  // Aparatos claros (Paso 1): qué hace en un negocio con vales y qué menú muestra. Un SERVIDOR viejo no los manda.
  canIssueAreaTickets?: boolean
  canCheckoutAreaTickets?: boolean
  canDeliverAreaTickets?: boolean
  defaultWorkspace?: string
  fulfillmentArea?: AreaDeLaFicha | null
  areaTicketsEnabled?: boolean
  deviceMenus?: DeviceMenusDeLaFicha
  // Varias cajas (hz:de3ca3e4:D1): columnas del aparato tal cual. Un SERVIDOR sin varias cajas no las manda.
  cashRegisterId?: string | null
  sinCaja?: boolean
  caja?: CajaDeLaFicha
  // Bloqueo de pantalla: el último cambio de la bitácora (hz:5e806e4b). Un SERVIDOR viejo no lo manda.
  screenLock?: { lastChange: ScreenLockLastChange | null }
  // Sólo el POS de Windows lo manda (hz:a5fa2439:D2); se valida campo por campo en `getDevicePerformance`.
  deviceDiagnostics?: unknown
  systemInfo?: {
    platform?: string
    memory?: {
      total?: number
      free?: number
      used?: number
    }
    uptime?: number
    [key: string]: any
  }
}

export default function TpvId() {
  const { tpvId } = useParams()
  const { venueId } = useCurrentVenue()

  return <TpvIdContent key={`${venueId ?? 'unknown-venue'}:${tpvId ?? 'unknown-device'}`} />
}

function TpvIdContent() {
  const { t, i18n } = useTranslation(['tpv', 'common'])
  const { tpvId } = useParams()
  const location = useLocation()
  const { venueId, venueSlug: _venueSlug, venue, fullBasePath } = useCurrentVenue()
  const venueTimezone = venue?.timezone || 'America/Mexico_City'
  const queryClient = useQueryClient()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const { toast } = useToast()
  const { user } = useAuth()
  const { can } = useAccess()
  const canUpdate = can('tpv:update')
  const subtitleFor = useDeviceSubtitle()
  const [showRestartDialog, setShowRestartDialog] = useState(false)
  const { socket, joinVenueRoom, leaveVenueRoom } = useSocket()
  const isSuperAdmin = user?.role === StaffRole.SUPERADMIN
  const [isEditing, setIsEditing] = useState(false)
  const [activeTab, setActiveTab] = useState<TabValue>('info')
  const [pendingCommand, setPendingCommand] = useState<TpvCommandType | null>(null)
  const [merchantAccountToLink, setMerchantAccountToLink] = useState<string>('')
  const [isLinkingMerchant, setIsLinkingMerchant] = useState(false)
  const [isUnlinkingMerchant, setIsUnlinkingMerchant] = useState<string | null>(null)
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false)

  // Sync tab state with URL hash
  useEffect(() => {
    const syncTabFromHash = () => {
      const hash = window.location.hash.replace('#', '')
      if (VALID_TABS.includes(hash as TabValue)) {
        setActiveTab(hash as TabValue)
      }
    }

    // Set initial tab from hash on mount
    syncTabFromHash()

    // Listen for hash changes (browser back/forward)
    window.addEventListener('hashchange', syncTabFromHash)
    return () => window.removeEventListener('hashchange', syncTabFromHash)
  }, [])

  // Update URL hash when tab changes
  const handleTabChange = useCallback((value: string) => {
    const tab = value as TabValue
    setActiveTab(tab)
    window.history.replaceState(null, '', `#${tab}`)
  }, [])
  const irAInformacion = useCallback(() => handleTabChange('info'), [handleTabChange])
  const irALaSeccion = useIrALaSeccion(activeTab, irAInformacion)

  // Socket.IO listeners for real-time updates (Toast/Square pattern)
  // Commands are delivered via HTTP polling, but status updates come via Socket.IO
  useEffect(() => {
    if (!socket || !venueId || !tpvId) return

    // Join venue room for real-time updates
    joinVenueRoom(venueId)

    // Listen for command status changes
    const handleCommandStatusChanged = (data: { commandId: string; terminalId: string; newStatus: string; resultStatus?: string }) => {
      // Only invalidate if this event is for our terminal
      if (data.terminalId === tpvId) {
        // Invalidate command history query to refresh the table
        queryClient.invalidateQueries({ queryKey: ['commandHistory', venueId, tpvId] })
      }
    }

    // Listen for terminal status updates
    const handleTerminalStatusUpdate = (data: { terminalId: string; status: string; lastHeartbeat?: string }) => {
      // Only invalidate if this event is for our terminal
      if (data.terminalId === tpvId) {
        // Invalidate terminal data query to refresh status badge
        queryClient.invalidateQueries({ queryKey: ['tpv', venueId, tpvId] })
      }
    }

    socket.on('tpv_command_status_changed', handleCommandStatusChanged)
    socket.on('tpv_status_update', handleTerminalStatusUpdate)

    return () => {
      socket.off('tpv_command_status_changed', handleCommandStatusChanged)
      socket.off('tpv_status_update', handleTerminalStatusUpdate)
      leaveVenueRoom(venueId)
    }
  }, [socket, venueId, tpvId, queryClient, joinVenueRoom, leaveVenueRoom])

  const [activationDialogOpen, setActivationDialogOpen] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [activationData, setActivationData] = useState<{
    activationCode: string
    expiresAt: string
    expiresIn: number
    serialNumber: string
    venueName: string
    venueId?: string
    terminalId?: string
  } | null>(null)

  const tpvFormSchema = z.object({
    name: z.string().min(1, { message: t('detail.validation.nameRequired') }),
    serialNumber: z.string().optional(),
    type: z.string().optional(),
    brand: z.string().optional(),
    model: z.string().optional(),
    status: z.string().optional(),
  })

  // Initialize form with react-hook-form
  const form = useForm<TpvFormValues>({
    resolver: zodResolver(tpvFormSchema),
    defaultValues: {
      name: '',
      serialNumber: '',
      type: '',
      brand: '',
      model: '',
      status: '',
    },
  })

  // Helper functions
  // Sólo la conexión: si además está inactiva o sin activar lo dice `getLiveActionBlock`.
  const isOnline = (lastHeartbeat?: string) => {
    const cutoff = new Date(Date.now() - 2 * 60 * 1000)
    return !!lastHeartbeat && new Date(lastHeartbeat) > cutoff
  }

  const formatUptime = (seconds?: number) => {
    if (!seconds) return 'N/A'
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    if (hours > 0) return `${hours}h ${minutes}m`
    return `${minutes}m`
  }

  const navigate = useNavigate()

  // Fetch the device data. A pending durable display request polls until its canonical resolution.
  const tpvQuery = useQuery<TpvData>({
    queryKey: ['tpv', venueId, tpvId],
    // La misma lectura que usa el editor de menús para recuperarse tras un error (`DeviceMenusEditor`).
    queryFn: () => getTpvById(venueId!, tpvId!),
    enabled: Boolean(venueId && tpvId),
    // Una inversión de pantalla pendiente manda (5 s). La ficha de una computadora con el POS de Windows se refresca sola
    // para que un cambio del modo de dibujo hecho en la PC se vea sin recargar (hz:a5fa2439:D2).
    refetchInterval: query =>
      getDisplayModeRefetchInterval(query.state.data?.customerDisplayRequest) ||
      (query.state.data && looksLikeWindows(query.state.data as unknown as DeviceListInput) ? WINDOWS_DETAIL_REFETCH_MS : false),
    retry: (failureCount, error: any) => {
      // Don't retry if it's a 404 error
      if (error?.response?.status === 404) {
        return false
      }
      // Retry up to 3 times for other errors
      return failureCount < 3
    },
  })
  const { data: tpv, isLoading, error } = tpvQuery
  // A una retirada sólo Avoqado le cambia la serie: el SERVIDOR rechaza a los demás (hz:7d798c6d:D7).
  const serialLocked = tpv?.status === 'RETIRED' && user?.role !== 'SUPERADMIN'
  // Sin internet la consulta se pausa sin marcar error: sin esto diría «sin datos del aparato».
  const isError = falloDeCarga(tpvQuery)

  const actionPolicy = getDeviceActionPolicy(tpv)
  const papel = tpv ? papelDelAparato(tpv) : null
  // «Seguridad» (bloqueo de pantalla con PIN): pestaña propia del POS de ANDROID y de WINDOWS, no de iOS ni de la TPV.
  const showScreenLock = muestraBloqueoDePantalla(tpv?.type)

  useEffect(() => {
    if (!tpv) return

    const activeTabIsSupported =
      activeTab === 'info' ||
      (activeTab === 'commands' && actionPolicy.showRemoteCommands) ||
      (activeTab === 'messages' && actionPolicy.showTpvMessages) ||
      (activeTab === 'settings' && actionPolicy.showTpvSettings) ||
      (activeTab === 'security' && showScreenLock)

    if (!activeTabIsSupported) handleTabChange('info')
  }, [
    actionPolicy.showRemoteCommands,
    actionPolicy.showTpvMessages,
    actionPolicy.showTpvSettings,
    activeTab,
    handleTabChange,
    showScreenLock,
    tpv,
  ])

  // SUPERADMIN: Fetch terminal details with assignedMerchantIds
  const terminalDetailsQuery = useQuery({
    queryKey: ['superadmin-terminal', tpvId],
    queryFn: () => terminalAPI.getTerminalById(tpvId!),
    enabled: isSuperAdmin && Boolean(tpvId) && canConfigurePayments(tpv?.capabilities),
  })
  const { data: terminalDetails, refetch: refetchTerminalDetails } = terminalDetailsQuery

  const blockingPaymentRequest = terminalDetails?.blockingPaymentRequest
  const canReleaseTerminal = isSuperAdmin && canConfigurePayments(tpv?.capabilities)
  const releaseContext =
    canReleaseTerminal && tpvId && venueId && blockingPaymentRequest?.requestId && blockingPaymentRequest?.venueId
      ? JSON.stringify([tpvId, venueId, blockingPaymentRequest.requestId, blockingPaymentRequest.venueId])
      : null
  const releaseContextRef = useRef(releaseContext)
  const releaseInFlightRef = useRef<string | null>(null)
  const [releaseInFlight, setReleaseInFlight] = useState<string | null>(null)
  const [releaseSelection, setReleaseSelection] = useState<{
    context: string
    terminalId: string
    pageVenueId: string
    request: BlockingTerminalPaymentRequest
  } | null>(null)
  const [releaseReason, setReleaseReason] = useState('')
  const [releaseFeedback, setReleaseFeedback] = useState<{ requestId: string; venueId: string; message: string } | null>(null)
  const releasePending = releaseInFlight !== null && releaseInFlight === releaseContext
  const releaseReasonValid = releaseReason.trim().length >= 3 && releaseReason.trim().length <= 300

  useEffect(() => {
    releaseContextRef.current = releaseContext
    return () => {
      releaseContextRef.current = null
    }
  }, [releaseContext])

  useEffect(() => {
    if (releaseSelection && releaseSelection.context !== releaseContext) {
      setReleaseSelection(null)
      setReleaseReason('')
    }
  }, [releaseContext, releaseSelection])

  const openReleaseConfirmation = () => {
    if (!releaseContext || !tpvId || !venueId || !blockingPaymentRequest || releasePending) return
    setReleaseSelection({ context: releaseContext, terminalId: tpvId, pageVenueId: venueId, request: { ...blockingPaymentRequest } })
    setReleaseReason('')
    setReleaseFeedback(null)
  }

  const handleReleaseTerminal = async () => {
    const selected = releaseSelection
    if (!selected || selected.context !== releaseContext || !releaseReasonValid || releaseInFlightRef.current === selected.context) return
    // El cobro puede pertenecer a una sucursal anterior: la selección, nunca el router, fija su identidad.
    const body = { venueId: selected.request.venueId, reason: releaseReason.trim() }
    releaseInFlightRef.current = selected.context
    setReleaseInFlight(selected.context)
    setReleaseFeedback(null)
    try {
      const result = await terminalAPI.releaseTerminalPaymentRequest(selected.request.requestId, body)
      if (releaseContextRef.current !== selected.context) return
      if (result.success === true && result.released === true) {
        setReleaseSelection(null)
        setReleaseReason('')
        toast({ title: t('paymentRelease.success'), description: t('paymentRelease.saleProtected') })
      } else {
        setReleaseFeedback({ ...body, requestId: selected.request.requestId, message: result.message || t('paymentRelease.notReleased') })
      }
    } catch (error: unknown) {
      if (releaseContextRef.current === selected.context) {
        const responseMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
        setReleaseFeedback({ ...body, requestId: selected.request.requestId, message: responseMessage || t('paymentRelease.error') })
      }
    } finally {
      // Los controles vuelven en cuanto contesta el POST: sin red, el refresco tarda en rendirse y no debe dejarlos muertos.
      if (releaseInFlightRef.current === selected.context) {
        releaseInFlightRef.current = null
        setReleaseInFlight(null)
      }
      void Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: ['superadmin-terminal', selected.terminalId], exact: true }),
        queryClient.invalidateQueries({ queryKey: ['tpv', selected.pageVenueId, selected.terminalId], exact: true }),
      ])
    }
  }

  // SUPERADMIN: Fetch all merchant accounts (they are global, not per-venue)
  const merchantAccountsQuery = useQuery({
    queryKey: ['merchant-accounts'],
    queryFn: () => paymentProviderAPI.getAllMerchantAccounts(),
    enabled: isSuperAdmin && canConfigurePayments(tpv?.capabilities),
  })
  const { data: merchantAccounts = [] } = merchantAccountsQuery

  // `undefined` mientras no se lea la terminal: el SERVIDOR reemplaza la lista completa y partir de [] le quitaría sus cuentas.
  const cuentasLeidas = terminalDetails ? terminalDetails.assignedMerchantIds || [] : undefined
  const cuentasListas = cuentasLeidas !== undefined && merchantAccountsQuery.data !== undefined
  // Get assigned merchant accounts (full objects)
  const assignedMerchantIds = cuentasLeidas ?? []
  const assignedMerchantAccounts = merchantAccounts.filter((m: MerchantAccount) => assignedMerchantIds.includes(m.id))
  // Las cuentas del negocio de la terminal: sin cuentas propias, cobra con ellas (misma llave que el resto del panel).
  const terminalVenueId = terminalDetails?.venueId
  const venuePaymentConfigQuery = useQuery({
    queryKey: ['venue-payment-config', terminalVenueId],
    queryFn: () => paymentProviderAPI.getVenuePaymentConfig(terminalVenueId!),
    enabled: isSuperAdmin && Boolean(terminalVenueId) && canConfigurePayments(tpv?.capabilities),
  })
  const configDelNegocio = venuePaymentConfigQuery.data
  const cuentasHeredadas = cuentasQueHeredaDelNegocio<MerchantAccount>(assignedMerchantIds, [
    configDelNegocio?.primaryAccount,
    configDelNegocio?.secondaryAccount,
    configDelNegocio?.tertiaryAccount,
  ])
  // Sólo lo que el SERVIDOR aceptaría vincular a ESTA terminal (marca y negocio del usuario de AngelPay).
  const sinAsignar = merchantAccounts.filter((m: MerchantAccount) => !assignedMerchantIds.includes(m.id))
  // El SERVIDOR revisa la lista completa: con una asignada que no pasa, cualquier vínculo nuevo fallaría.
  const bloqueadoras = terminalDetails ? asignadasQueBloquean(assignedMerchantAccounts, terminalDetails) : []
  const availableMerchantAccounts =
    terminalDetails && bloqueadoras.length === 0 ? sinAsignar.filter((m: MerchantAccount) => sePuedeVincular(m, terminalDetails)) : []
  const hayAngelPayDeOtroNegocio =
    !!terminalDetails &&
    sinAsignar.some(
      (m: MerchantAccount) =>
        isProviderCompatibleWithBrand(m.provider?.code ?? '', terminalDetails.brand) && llaveDeAngelPayEnOtroNegocio(m, terminalDetails),
    )

  useEffect(() => {
    if (tpvId && tpv?.name) {
      setCustomSegment(tpvId, tpv.name)
    }

    return () => {
      if (tpvId) clearCustomSegment(tpvId)
    }
  }, [clearCustomSegment, setCustomSegment, tpv?.name, tpvId])

  // SUPERADMIN: Link merchant account to terminal
  const handleLinkMerchantAccount = async () => {
    if (!merchantAccountToLink || !tpvId || !canConfigurePayments(tpv?.capabilities)) return
    const newMerchantIds = cuentasAlVincular(cuentasLeidas, merchantAccountToLink)
    if (!newMerchantIds) return
    setIsLinkingMerchant(true)
    try {
      await terminalAPI.updateTerminal(tpvId, { assignedMerchantIds: newMerchantIds })
      refetchTerminalDetails()
      queryClient.invalidateQueries({ queryKey: ['merchant-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['payment-readiness', venueId] })
      toast({
        title: 'Cuenta vinculada',
        description: 'La cuenta de comercio se ha asignado a la terminal',
      })
      setMerchantAccountToLink('')
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        // La razón del SERVIDOR (p. ej. «La llave de AngelPay … es de otro negocio»), no un «no se pudo» sin causa.
        description:
          (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudo vincular la cuenta de comercio',
      })
    } finally {
      setIsLinkingMerchant(false)
    }
  }

  // SUPERADMIN: Unlink merchant account from terminal
  const handleUnlinkMerchantAccount = async (merchantId: string) => {
    if (!tpvId || !canConfigurePayments(tpv?.capabilities)) return
    const newMerchantIds = cuentasAlQuitar(cuentasLeidas, merchantId)
    if (!newMerchantIds) return
    setIsUnlinkingMerchant(merchantId)
    try {
      await terminalAPI.updateTerminal(tpvId, { assignedMerchantIds: newMerchantIds })
      refetchTerminalDetails()
      queryClient.invalidateQueries({ queryKey: ['merchant-accounts'] })
      queryClient.invalidateQueries({ queryKey: ['payment-readiness', venueId] })
      toast({
        title: 'Cuenta desvinculada',
        description: 'La cuenta de comercio se ha removido de la terminal',
      })
    } catch (_error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo desvincular la cuenta de comercio',
      })
    } finally {
      setIsUnlinkingMerchant(null)
    }
  }

  // El formulario sigue a la ficha sólo mientras NO se edita: el latido y el refresco de 15 s de una computadora traen
  // la misma ficha con datos nuevos y borraban lo tecleado (hz:a5fa2439:D4). Corre SÓLO cuando cambia la ficha y lee
  // la edición por una ref: si `isEditing` fuera dependencia, al guardar reiniciaría con la ficha VIEJA antes del
  // refetch, y volver a «Editar» enseñaría (y un segundo «Guardar» mandaría) los valores de antes. Al guardar se
  // queda lo guardado hasta que llega el refetch; `handleCancel` reinicia solo; otro aparato remonta la página.
  const isEditingRef = useRef(isEditing)
  isEditingRef.current = isEditing
  useEffect(() => {
    if (tpv && !isEditingRef.current) {
      form.reset({
        name: tpv.name || '',
        serialNumber: tpv.serialNumber || '',
        type: tpv.type || '',
        brand: tpv.brand || '',
        model: tpv.model || '',
        status: tpv.status || '',
      })
    }
  }, [tpv, form])

  // El estado va sólo si se cambió aquí: el que se leyó al abrir «Editar» puede ser viejo, y reenviarlo regresaba a «Activo» una
  // terminal que Avoqado retiró mientras tanto (hz:7d798c6d:D3).
  const cambioElEstado = !!form.formState.dirtyFields.status

  // Mutation for updating the TPV
  const updateTpvMutation = useMutation({
    mutationFn: async (updatedData: TpvFormValues) => {
      if (!venueId || !tpvId) {
        throw new Error(t('detail.errors.venueOrTpvUndefined'))
      }
      // Sin `config` (el formulario ya no lo edita) y sin serie vacía o apagada: el SERVIDOR lo toma como «sin cambio».
      const { serialNumber, status, ...rest } = updatedData
      const body = { ...rest, ...(!serialLocked && serialNumber?.trim() && { serialNumber }), ...(cambioElEstado && { status }) }
      const response = await api.put(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}`, body)
      return response.data
    },
    onSuccess: (_respuesta, guardado) => {
      // Lo guardado es ahora el punto de partida: sin esto, regresar el estado antes del refetch parecía «sin cambio» y no viajaba.
      form.reset(guardado)
      // Invalidate and refetch
      queryClient.invalidateQueries({ queryKey: ['tpv', venueId, tpvId] })
      queryClient.invalidateQueries({ queryKey: ['tpvs', venueId] })

      setIsEditing(false)
      toast({
        title: t('detail.toast.updateSuccess'),
        description: t('detail.toast.updateSuccessDesc'),
      })
    },
    onError: (error: any) => {
      toast({
        title: t('common:error'),
        description: error.response?.data?.message || t('detail.errors.updateFailed'),
        variant: 'destructive',
      })
      console.error('Error updating TPV:', error)
    },
  })

  // Mutation for sending commands to TPV
  const commandMutation = useMutation({
    mutationFn: async ({ terminalId: targetTerminalId, command, payload }: TpvCommandMutationVariables) => {
      if (!canSendCommand(tpv, command)) throw new Error(t('commands.unsupportedForDevice'))
      const response = await api.post(`/api/v1/dashboard/tpv/${targetTerminalId}/command`, { command, payload })
      return response.data
    },
    onSuccess: (_, variables) => {
      toast({
        title: t('commands.sent'),
        description: t('commands.sentSuccess', { command: t(`commandLabels.${variables.command}`, variables.command) }),
      })
      // Refresh the TPV data to show updated status
      queryClient.invalidateQueries({ queryKey: ['tpv', variables.venueId, variables.terminalId] })
    },
    onError: (error: any) => {
      toast({
        title: t('commands.error'),
        description: t('commands.sendError', { error: error.response?.data?.message || error.message }),
        variant: 'destructive',
      })
    },
  })

  const sendTpvCommand = (command: TpvCommandType) => {
    if (!tpvId || !venueId || !canSendCommand(tpv, command)) return
    setPendingCommand(command)
    const payload = command === TpvCommandType.MAINTENANCE_MODE ? { message: t('commands.maintenancePayload'), duration: 0 } : undefined

    commandMutation.mutate(
      { terminalId: tpvId, venueId, command, payload },
      {
        onSettled: () => {
          setPendingCommand(null)
        },
      },
    )
  }

  // Mutation for generating activation code
  const generateActivationCodeMutation = useMutation({
    mutationFn: async () => {
      if (!venueId || !tpvId) {
        throw new Error(t('detail.errors.venueOrTpvUndefined'))
      }
      if (!canOfferActivation(tpv)) {
        throw new Error(t('activation.notRequired'))
      }
      return generateActivationCode(venueId, tpvId)
    },
    onSuccess: data => {
      setActivationData({
        activationCode: data.activationCode,
        expiresAt: data.expiresAt,
        expiresIn: data.expiresIn,
        serialNumber: tpv?.serialNumber || '',
        venueName: data.venueName || '',
        venueId: venueId,
        terminalId: tpvId,
      })
      setActivationDialogOpen(true)
      toast({
        title: t('activation.generateSuccess'),
      })
    },
    onError: (error: any) => {
      toast({
        title: t('activation.generateError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
    },
  })

  // Mutation for deactivating TPV (clear activatedAt)
  // SUPERADMIN: activar sin código. PATCH `status: ACTIVE` a la ruta de superadmin, que sella
  // `activatedAt`; la ruta del venue (el selector de Estado al editar) NO lo sella, por eso la
  // terminal seguía pidiendo código aunque dijera «Activa».
  const activateWithoutCodeMutation = useMutation({
    mutationFn: async () => {
      if (!tpvId) throw new Error(t('detail.errors.venueOrTpvUndefined'))
      return terminalAPI.updateTerminal(tpvId, { status: TerminalStatus.ACTIVE })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tpv', venueId, tpvId] })
      queryClient.invalidateQueries({ queryKey: ['tpvs', venueId] })
      toast({ title: t('device.activatedWithoutCode'), description: t('device.activatedWithoutCodeDesc') })
    },
    onError: (error: any) => {
      toast({
        variant: 'destructive',
        title: t('newTerminal.toast.activationFailed'),
        description: error?.response?.data?.message || error?.message,
      })
    },
  })

  const deactivateTpvMutation = useMutation({
    mutationFn: async () => {
      if (!venueId || !tpvId) {
        throw new Error(t('detail.errors.venueOrTpvUndefined'))
      }
      const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}/deactivate`)
      return response.data
    },
    onSuccess: () => {
      toast({
        title: t('detail.deactivateSuccess'),
        description: t('detail.deactivateSuccessDesc'),
      })
      // Refresh TPV data
      queryClient.invalidateQueries({ queryKey: ['tpv', venueId, tpvId] })
    },
    onError: (error: any) => {
      toast({
        title: t('detail.deactivateError'),
        description: error.response?.data?.message || error.message,
        variant: 'destructive',
      })
    },
  })

  const [showDeactivateDialog, setShowDeactivateDialog] = useState(false)

  const handleDeactivate = () => {
    if (!getDeviceActionPolicy(tpv).canDeactivate) return
    deactivateTpvMutation.mutate()
    setShowDeactivateDialog(false)
  }

  const onSubmit = (values: TpvFormValues) => {
    updateTpvMutation.mutate(values)
  }

  const handleCancel = () => {
    // Reset form to original values
    if (tpv) {
      form.reset({
        name: tpv.name || '',
        serialNumber: tpv.serialNumber || '',
        type: tpv.type || '',
        brand: tpv.brand || '',
        model: tpv.model || '',
        status: tpv.status || '',
      })
    }
    setIsEditing(false)
  }

  const from = (location.state as any)?.from || `${fullBasePath}/devices`

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <p className="text-muted-foreground">{t('detail.loading')}</p>
      </div>
    )
  }

  // 🔴 Las páginas de error COMPLETAS sólo cuando no hay nada que enseñar (Codex #1, revisión final I2). Una reconsulta de
  // fondo que falla (foco, socket) prende `isError` y CONSERVA `tpv` (TanStack v5): devolver aquí desmontaría la sección y un
  // editor abierto, y el borrador se perdería sin la pregunta de salida. Con datos, el árbol se queda y se avisa arriba. Un
  // 404 en una reconsulta (el aparato se borró o se movió) tampoco desmonta: mismo aviso, y si se guarda, el guardado da su
  // propio 404 con el mensaje del servidor.
  const errorDeFondo = isError && Boolean(tpv)

  // Handle 404 error - TPV not found
  if (isError && !tpv && (error as any)?.response?.status === 404) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 bg-red-100 dark:bg-red-900/50 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
            </div>
            <CardTitle className="text-xl">{t('detail.notFound')}</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-muted-foreground">
              {t('detail.notFoundDesc')} <code className="bg-muted px-2 py-1 rounded text-sm">{tpvId}</code>
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <Button variant="outline" onClick={() => navigate(-1)} className="flex items-center gap-2">
                <ArrowLeft className="h-4 w-4" />
                {t('common:goBack')}
              </Button>
              <Button onClick={() => navigate(`${fullBasePath}/devices`)} className="flex items-center gap-2">
                <Home className="h-4 w-4" />
                {t('detail.goToTerminals')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Handle other errors
  if (isError && !tpv) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
        <Alert variant="destructive" className="max-w-md">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{t('detail.errors.loadError')}</AlertDescription>
        </Alert>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('common:goBack')}
          </Button>
          {reintentarSirve(tpvQuery.error) && <Button onClick={() => void tpvQuery.refetch()}>{t('common:tryAgain')}</Button>}
        </div>
      </div>
    )
  }

  // If no TPV data and not loading/error, show not found
  if (!tpv) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <p className="text-muted-foreground">{t('detail.noData')}</p>
        <Button onClick={() => navigate(`${fullBasePath}/devices`)}>
          <Home className="h-4 w-4 mr-2" />
          {t('detail.goToTerminals')}
        </Button>
      </div>
    )
  }

  const terminalOnline = isOnline(tpv?.lastHeartbeat)
  const actionBlock = getLiveActionBlock(tpv, terminalOnline)
  const isInMaintenance = tpv?.status === 'MAINTENANCE'
  const maintenanceTransition = isInMaintenance ? TpvCommandType.EXIT_MAINTENANCE : TpvCommandType.MAINTENANCE_MODE
  const lockTransition = tpv.isLocked ? TpvCommandType.UNLOCK : TpvCommandType.LOCK
  const canRestart = canSendCommand(tpv, TpvCommandType.RESTART)
  // La columna derecha de Información sólo tiene el bloque de SUPERADMIN: sin él, la principal ocupa todo el ancho (un
  // tercio vacío a ≥1280 px se veía roto desde que la pantalla del cliente subió a la columna principal).
  const conColumnaDerecha =
    isSuperAdmin && (actionPolicy.canConfigurePayments || actionPolicy.canDeactivate || actionPolicy.activationPending)

  // Lo que el menú «Acciones» ofrece: mismos permisos y capacidades que los botones y switches de antes.
  // Cada acción pide sólo su casilla, igual que su ruta en el SERVIDOR (hz:30cef9bc:D2).
  const menuCanRestart = can('tpv:command:restart') && canRestart
  const menuCanMaintenance = can('tpv:command:maintenance') && canSendCommand(tpv, maintenanceTransition)
  const menuCanLock = can('tpv:command:lock') && canSendCommand(tpv, lockTransition)
  const menuCanGenerateCode = canUpdate && canOfferActivation(tpv)
  const hasMenuActions = menuCanRestart || menuCanMaintenance || menuCanLock || menuCanGenerateCode || canUpdate

  const deviceForCells = tpv as unknown as DeviceListInput
  const deviceSubtitle = subtitleFor(deviceForCells)
  const appVersion = getAppVersion(deviceForCells)
  const identifier = getDeviceIdentifier(deviceForCells)
  const memory = tpv.systemInfo?.memory
  // 🔴 La TPV manda la memoria en MEGAS (HeartbeatDto: memory.used/total en MB). Antes se pintaba con
  // un formateador de bytes y salía «18 B / 128 B».
  const memoryPercent = memory?.total ? Math.min(100, Math.round(((memory.used ?? 0) / memory.total) * 100)) : null
  const networkType = typeof tpv.systemInfo?.networkType === 'string' ? tpv.systemInfo.networkType : null
  const performance = getDevicePerformance(deviceForCells)
  const formatDecimal = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { maximumFractionDigits: 1 }).format(value)

  const formatVenueDate = (iso?: string | null) =>
    iso
      ? DateTime.fromISO(iso, { zone: 'utc' })
          .setZone(venueTimezone)
          .setLocale(getIntlLocale(i18n.language))
          .toLocaleString({ year: 'numeric', month: 'short', day: 'numeric' })
      : null
  const formatVenueRelative = (iso?: string | null) =>
    iso
      ? DateTime.fromISO(iso, { zone: 'utc' }).setZone(venueTimezone).setLocale(getIntlLocale(i18n.language)).toRelative()
      : null

  const activationText = canActivate(tpv.capabilities)
    ? tpv.activatedAt
      ? t('device.activation.activatedOn', { date: formatVenueDate(tpv.activatedAt) })
      : tpv.status === 'RETIRED' // una retirada ya no se puede activar: no se le dice «Falta activar»
        ? '—'
        : t('device.activation.pending')
    : tpv.selfRegistered
      ? t('device.activation.selfRegistered')
      : t('device.activation.notRequired')

  // «Tipo» dice el ROL, igual que la lista («Terminal de cobro», «Punto de venta»); el sistema va en su renglón.
  const roleLabel = t(`list.role.${getDeviceRole(deviceForCells)}`)
  // El selector de tipo sólo lista tipos de hardware dado de alta por admin. Un POS (celular, tablet, PC)
  // no se reclasifica desde aquí: el select saldría vacío y podría volverlo «terminal de cobro» por error.
  const typeIsEditable = ['TPV_ANDROID', 'TPV_IOS', 'PRINTER_RECEIPT', 'PRINTER_KITCHEN', 'KDS'].includes(tpv.type ?? '')

  const tabClass = (tab: TabValue) =>
    `relative pb-3 text-sm font-medium transition-colors flex items-center gap-1.5 ${
      activeTab === tab ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
    }`
  const tabUnderline = <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-foreground rounded-full" />

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {/* Una reconsulta de fondo falló: se enseña lo último que se supo, sin desmontar nada (ver `errorDeFondo`). */}
          {errorDeFondo && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning-foreground"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t('detail.errors.refreshError')}
            </p>
          )}
          {/* Encabezado (maqueta E, 8-oct-2026): quién es, cómo está, y UN botón con las acciones. */}
          <div className="space-y-4">
            <Link to={from} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" />
              {t('device.back')}
            </Link>

            <div className="flex flex-wrap items-start gap-4">
              <DeviceIcon device={deviceForCells} className="size-14 rounded-2xl [&_svg]:size-6" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-semibold tracking-tight text-foreground">{tpv.name || t('detail.terminal')}</h1>
                  {canUpdate && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 cursor-pointer"
                      aria-label={t('device.menu.rename')}
                      onClick={() => setRenameOpen(true)}
                    >
                      <PencilIcon className="size-4" />
                    </Button>
                  )}
                  <DeviceStatusPill device={deviceForCells} />
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <span>{deviceSubtitle}</span>
                  {identifier && (
                    <>
                      <span aria-hidden="true">·</span>
                      <DeviceIdCell device={deviceForCells} />
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isEditing ? (
                  <PermissionGate permission="tpv:update">
                    <Button variant="outline" size="sm" onClick={handleCancel} disabled={updateTpvMutation.isPending}>
                      <XIcon className="w-4 h-4 mr-2" />
                      {t('common:cancel')}
                    </Button>
                    <Button size="sm" onClick={form.handleSubmit(onSubmit)} disabled={updateTpvMutation.isPending}>
                      <SaveIcon className="w-4 h-4 mr-2" />
                      {updateTpvMutation.isPending ? t('common:saving') : t('common:save')}
                    </Button>
                  </PermissionGate>
                ) : (
                  hasMenuActions && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className="h-9" data-tour="tpv-detail-actions">
                          {t('device.actions')}
                          <ChevronDown className="w-4 h-4 ml-1.5 opacity-70" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        {menuCanRestart && (
                          <DropdownMenuItem onSelect={() => setShowRestartDialog(true)} disabled={commandMutation.isPending}>
                            <RotateCcw className="size-4" />
                            {terminalOnline ? t('list.menu.restart') : t('list.menu.restartQueued')}
                          </DropdownMenuItem>
                        )}
                        {menuCanMaintenance && (
                          <DropdownMenuItem
                            disabled={(!!actionBlock && !isInMaintenance) || commandMutation.isPending}
                            onSelect={() => sendTpvCommand(maintenanceTransition)}
                          >
                            <Wrench className="size-4" />
                            <span className="flex flex-col">
                              {isInMaintenance ? t('list.menu.exitMaintenance') : t('list.menu.maintenance')}
                              {actionBlock && !isInMaintenance && (
                                <span className="text-xs text-muted-foreground">{t(LIVE_ACTION_BLOCK_TEXT[actionBlock])}</span>
                              )}
                            </span>
                          </DropdownMenuItem>
                        )}
                        {menuCanLock && (
                          <DropdownMenuItem
                            disabled={!!actionBlock || commandMutation.isPending}
                            onSelect={() => sendTpvCommand(lockTransition)}
                          >
                            {tpv.isLocked ? <LockOpen className="size-4" /> : <Lock className="size-4" />}
                            <span className="flex flex-col">
                              {tpv.isLocked ? t('device.menu.unlock') : t('device.menu.lock')}
                              {actionBlock && <span className="text-xs text-muted-foreground">{t(LIVE_ACTION_BLOCK_TEXT[actionBlock])}</span>}
                            </span>
                          </DropdownMenuItem>
                        )}
                        {menuCanGenerateCode && (
                          <DropdownMenuItem
                            onSelect={() => generateActivationCodeMutation.mutate()}
                            disabled={generateActivationCodeMutation.isPending}
                          >
                            <Key className="size-4" />
                            {t('actions.generateCode')}
                          </DropdownMenuItem>
                        )}
                        {canUpdate && (
                          <>
                            {(menuCanRestart || menuCanMaintenance || menuCanLock || menuCanGenerateCode) && <DropdownMenuSeparator />}
                            <DropdownMenuItem onSelect={() => setIsEditing(true)}>
                              <PencilIcon className="size-4" />
                              {t('device.menu.edit')}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                )}
              </div>
            </div>

            {/* Un estado que cambia lo que la terminal puede hacer se VE, con la salida a la mano. */}
            {isInMaintenance && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-(--info-border) bg-(--info-muted) px-4 py-3 text-sm text-(--info-foreground)">
                <Wrench className="h-4 w-4 shrink-0" />
                <span className="flex-1">{t('device.banner.maintenance')}</span>
                {menuCanMaintenance && (
                  <Button size="sm" variant="outline" disabled={commandMutation.isPending} onClick={() => sendTpvCommand(TpvCommandType.EXIT_MAINTENANCE)}>
                    {pendingCommand === TpvCommandType.EXIT_MAINTENANCE && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                    {t('list.menu.exitMaintenance')}
                  </Button>
                )}
              </div>
            )}
            {actionBlock === 'inactive' && (
              <div className="flex items-center gap-3 rounded-xl border border-border bg-muted px-4 py-3 text-sm">
                <PowerOff className="h-4 w-4 shrink-0" />
                <span className="flex-1">{t('device.banner.inactive')}</span>
              </div>
            )}
            {/* A una retirada o inactiva no le sirve «Desbloquear»: el aviso prometería una salida que no existe. */}
            {tpv.isLocked && actionBlock !== 'inactive' && acceptsRemoteCommands(tpv) && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
                <Lock className="h-4 w-4 shrink-0 text-destructive" />
                <span className="flex-1">{t('device.banner.locked')}</span>
                {menuCanLock && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!actionBlock || commandMutation.isPending}
                    onClick={() => sendTpvCommand(TpvCommandType.UNLOCK)}
                  >
                    {pendingCommand === TpvCommandType.UNLOCK && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                    {t('device.menu.unlock')}
                  </Button>
                )}
              </div>
            )}
          </div>

          {venueId && <DeviceSetupBlock venueId={venueId} tpv={tpv} fullBasePath={fullBasePath} onGoTo={irALaSeccion} />}

          <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
            <div className="flex items-center gap-6 border-b border-border">
              <button onClick={() => handleTabChange('info')} className={tabClass('info')}>
                <Info className="h-4 w-4" />
                {t('common:information', 'Información')}
                {activeTab === 'info' && tabUnderline}
              </button>
              {actionPolicy.showRemoteCommands && (
                <button onClick={() => handleTabChange('commands')} className={tabClass('commands')}>
                  <Zap className="h-4 w-4" />
                  {t('commands.remoteCommands')}
                  {activeTab === 'commands' && tabUnderline}
                </button>
              )}
              {actionPolicy.showTpvMessages && (
                <PermissionGate permission="tpv-messages:read">
                  <button onClick={() => handleTabChange('messages')} className={tabClass('messages')}>
                    <MessageSquare className="h-4 w-4" />
                    {t('device.tabs.messages')}
                    {activeTab === 'messages' && tabUnderline}
                  </button>
                </PermissionGate>
              )}
              {actionPolicy.showTpvSettings && (
                <PermissionGate permission="tpv:update">
                  <button onClick={() => handleTabChange('settings')} className={tabClass('settings')}>
                    <Settings className="h-4 w-4" />
                    {t('tpvSettings.title')}
                    {activeTab === 'settings' && tabUnderline}
                  </button>
                </PermissionGate>
              )}
              {showScreenLock && (
                <PermissionGate permission="tpv-settings:read">
                  <button onClick={() => handleTabChange('security')} className={tabClass('security')} data-tour="device-tab-security">
                    <Shield className="h-4 w-4" />
                    {t('device.tabs.security')}
                    {activeTab === 'security' && tabUnderline}
                  </button>
                </PermissionGate>
              )}
            </div>

            {/* Info Tab */}
            <TabsContent value="info" className="space-y-6">
              <div className={cn('grid grid-cols-1 gap-6', conColumnaDerecha && 'xl:grid-cols-3')}>
                <div className={cn('space-y-6', conColumnaDerecha && 'xl:col-span-2')}>
                  {/* Pantalla del cliente (F1): diseño, pasos del cobro y orientación. La sección decide qué ve cada tipo. */}
                  {venueId && tpvId && (
                    <CustomerDisplaySection
                      key={`${venueId}:${tpvId}`}
                      venueId={venueId}
                      terminalId={tpvId}
                      deviceType={tpv.type}
                      deviceName={tpv.name}
                      venueName={venue?.name ?? ''}
                      versionName={tpv.version ?? null}
                      capabilities={tpv.capabilities}
                      customerDisplayInverted={tpv.customerDisplayInverted}
                      customerDisplayRequest={tpv.customerDisplayRequest}
                      canUpdateDevice={canUpdate}
                      lastHeartbeat={tpv.lastHeartbeat ?? null}
                      noCobra={papel?.noCobra ?? false}
                    />
                  )}

                  {/* Este dispositivo: lo que el dueño revisa cuando algo falla. */}
                  <section className="rounded-2xl border border-input bg-card p-5">
                    <h2 className="mb-2 text-base font-semibold">{t('device.sections.thisDevice')}</h2>
                    <dl className="divide-y divide-border">
                      <DetailRow icon={<BatteryMedium className="h-4 w-4" />} label={t('list.columns.battery')}>
                        <DeviceBatteryCell device={deviceForCells} />
                      </DetailRow>
                      <DetailRow icon={<Cpu className="h-4 w-4" />} label={t('list.columns.system')}>
                        <DeviceSystemCell device={deviceForCells} />
                      </DetailRow>
                      <DetailRow icon={<AppWindow className="h-4 w-4" />} label={t('list.columns.app')}>
                        {appVersion ? <span className="tabular-nums">v{appVersion.full}</span> : <span className="text-muted-foreground">—</span>}
                      </DetailRow>
                      {(networkType || tpv.ipAddress) && (
                        <DetailRow icon={<Wifi className="h-4 w-4" />} label={t('device.fields.network')}>
                          <span>
                            {[networkType ? t(`device.network.${networkType}`, { defaultValue: networkType }) : null, tpv.ipAddress ? `IP ${tpv.ipAddress}` : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </DetailRow>
                      )}
                      {memory?.total ? (
                        <DetailRow icon={<MemoryStick className="h-4 w-4" />} label={t('device.fields.memory')}>
                          <span className="flex w-full max-w-sm items-center gap-3">
                            <Progress value={memoryPercent ?? 0} className="h-1.5 flex-1" />
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {t('device.fields.memoryValue', { used: Math.round(memory.used ?? 0), total: Math.round(memory.total) })}
                            </span>
                          </span>
                        </DetailRow>
                      ) : null}
                      {/* Cómo dibuja el POS de Windows su computadora: sólo se lee aquí; se cambia en la PC (hz:a5fa2439:D2). */}
                      {performance && (
                        <>
                          <DetailRow icon={<Gauge className="h-4 w-4" />} label={t('device.fields.performance')}>
                            <span className="flex flex-col gap-0.5">
                              <span className={cn(performance.level === 'INSUFFICIENT' && 'text-warning-foreground dark:text-warning')}>
                                {t(`device.performance.${performance.level}`)}
                              </span>
                              {performance.level !== 'FLUID' && (
                                <span className="text-xs text-muted-foreground">{t(`device.performance.hint.${performance.level}`)}</span>
                              )}
                              {performance.paintMs !== null && (
                                <span className="text-xs text-muted-foreground">
                                  {t('device.performance.paint', { s: formatDecimal(performance.paintMs / 1000) })}
                                </span>
                              )}
                              {performance.receivedAt && (
                                <span className="text-xs text-muted-foreground">
                                  {t('device.performance.receivedAt', { date: formatVenueDate(performance.receivedAt) })}
                                </span>
                              )}
                            </span>
                          </DetailRow>
                          {performance.api && (
                            <DetailRow icon={<MonitorCog className="h-4 w-4" />} label={t('device.fields.graphics')}>
                              <span>{t(`device.graphics.${performance.api}`)}</span>
                            </DetailRow>
                          )}
                          {performance.cpu && (
                            <DetailRow icon={<Microchip className="h-4 w-4" />} label={t('device.fields.processor')}>
                              <span className="min-w-0 break-words">{performance.cpu}</span>
                            </DetailRow>
                          )}
                          {performance.ramGb ? (
                            <DetailRow icon={<MemoryStick className="h-4 w-4" />} label={t('device.fields.ram')}>
                              <span className="tabular-nums">{t('device.fields.ramValue', { gb: formatDecimal(performance.ramGb) })}</span>
                            </DetailRow>
                          ) : null}
                          {performance.level !== 'UNMEASURED' && performance.drawingMode && (
                            <DetailRow icon={<Paintbrush className="h-4 w-4" />} label={t('device.drawingMode.label')}>
                              <span className="flex flex-col gap-0.5">
                                <span className="flex flex-wrap items-baseline gap-x-1.5">
                                  <span>{t(`device.drawingMode.${performance.drawingMode}`)}</span>
                                  {performance.drawingModeStatus !== 'NONE' && (
                                    <>
                                      <span className="text-muted-foreground" aria-hidden="true">
                                        ·
                                      </span>
                                      <span
                                        className={
                                          performance.drawingModeStatus === 'FAILED'
                                            ? 'text-warning-foreground dark:text-warning'
                                            : 'text-muted-foreground'
                                        }
                                      >
                                        {t(`device.drawingMode.${performance.drawingModeStatus}`)}
                                      </span>
                                    </>
                                  )}
                                </span>
                                <span className="text-xs text-muted-foreground">{t('device.drawingMode.where')}</span>
                              </span>
                            </DetailRow>
                          )}
                        </>
                      )}
                      {tpv.systemInfo?.uptime ? (
                        <DetailRow icon={<Clock className="h-4 w-4" />} label={t('device.fields.uptime')}>
                          <span>{formatUptime(tpv.systemInfo.uptime)}</span>
                        </DetailRow>
                      ) : null}
                      <DetailRow icon={<Key className="h-4 w-4" />} label={t('device.fields.activation')}>
                        <span>{activationText}</span>
                      </DetailRow>
                      <DetailRow icon={<Activity className="h-4 w-4" />} label={t('device.fields.lastSeen')}>
                        <span>{formatVenueRelative(tpv.lastHeartbeat) ?? t('detail.never')}</span>
                      </DetailRow>
                    </dl>
                  </section>

                  {/* Identificación: se lee como lista; sólo se vuelve formulario al editar. */}
                  <section className="rounded-2xl border border-input bg-card p-5">
                    <div className="mb-2 flex items-center justify-between">
                      <h2 className="text-base font-semibold">{t('device.sections.identity')}</h2>
                      {!isEditing && (
                        <PermissionGate permission="tpv:update">
                          <Button variant="ghost" size="sm" className="h-8" onClick={() => setIsEditing(true)}>
                            <PencilIcon className="mr-1.5 h-3.5 w-3.5" />
                            {t('common:edit')}
                          </Button>
                        </PermissionGate>
                      )}
                    </div>

                    {!isEditing ? (
                      <dl className="divide-y divide-border">
                        <DetailRow label={t('device.fields.name')}>{tpv.name}</DetailRow>
                        <DetailRow label={identifier?.kind === 'deviceUid' ? t('device.fields.deviceId') : t('device.fields.serial')}>
                          {identifier ? <span className="select-all break-all font-mono text-xs">{identifier.full}</span> : '—'}
                        </DetailRow>
                        <DetailRow label={t('device.fields.model')}>{tpv.model || '—'}</DetailRow>
                        <DetailRow label={t('device.fields.brand')}>{tpv.brand || '—'}</DetailRow>
                        <DetailRow label={t('device.fields.type')}>{roleLabel}</DetailRow>
                        <DetailRow label={t('device.fields.created')}>{formatVenueDate(tpv.createdAt) ?? '—'}</DetailRow>
                      </dl>
                    ) : (
                      <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <FormField
                              control={form.control}
                              name="name"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t('detail.terminalName')}</FormLabel>
                                  <FormControl>
                                    <Input {...field} className="h-11" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name="serialNumber"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t('detail.serialNumber')}</FormLabel>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      value={serialLocked ? (tpv?.serialNumber ?? '') : field.value}
                                      disabled={serialLocked}
                                      className="h-11 font-mono"
                                    />
                                  </FormControl>
                                  {serialLocked && <p className="text-xs text-muted-foreground">{t('detail.serialLockedRetired')}</p>}
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            {typeIsEditable && (
                              <FormField
                                control={form.control}
                                name="type"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>{t('detail.terminalType')}</FormLabel>
                                    <Select onValueChange={field.onChange} value={field.value || ''}>
                                      <FormControl>
                                        <SelectTrigger className="h-11">
                                          <SelectValue placeholder={t('detail.selectType')} />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        <SelectItem value="TPV_ANDROID">{t('detail.types.tpvAndroid')}</SelectItem>
                                        <SelectItem value="TPV_IOS">{t('detail.types.tpvIOS')}</SelectItem>
                                        <SelectItem value="PRINTER_RECEIPT">{t('detail.types.printerReceipt')}</SelectItem>
                                        <SelectItem value="PRINTER_KITCHEN">{t('detail.types.printerKitchen')}</SelectItem>
                                        <SelectItem value="KDS">{t('detail.types.kds')}</SelectItem>
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            )}
                            {/* Status Selector - SUPERADMIN Only */}
                            {isSuperAdmin && (
                              <FormField
                                control={form.control}
                                name="status"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel className="flex items-center gap-1.5">
                                      <Shield className="h-3.5 w-3.5 text-amber-500" />
                                      {t('detail.terminalStatus')}
                                    </FormLabel>
                                    <Select onValueChange={field.onChange} value={field.value || 'ACTIVE'}>
                                      <FormControl>
                                        <SelectTrigger className="h-11">
                                          <SelectValue placeholder={t('detail.selectStatus')} />
                                        </SelectTrigger>
                                      </FormControl>
                                      <SelectContent>
                                        <SelectItem value="ACTIVE">{t('detail.statusOptions.active')}</SelectItem>
                                        <SelectItem value="INACTIVE">{t('detail.statusOptions.inactive')}</SelectItem>
                                        <SelectItem value="MAINTENANCE">{t('detail.statusOptions.maintenance')}</SelectItem>
                                        <SelectItem value="RETIRED">{t('detail.statusOptions.retired')}</SelectItem>
                                      </SelectContent>
                                    </Select>
                                    <FormMessage />
                                    {field.value === 'RETIRED' && (
                                      <p className="text-xs text-muted-foreground mt-1">⚠️ {t('detail.retiredWarning')}</p>
                                    )}
                                  </FormItem>
                                )}
                              />
                            )}
                            <FormField
                              control={form.control}
                              name="brand"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t('detail.brand')}</FormLabel>
                                  <FormControl>
                                    <Input {...field} placeholder={t('detail.brandPlaceholder')} className="h-11" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name="model"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>{t('detail.model')}</FormLabel>
                                  <FormControl>
                                    <Input {...field} placeholder={t('detail.modelPlaceholder')} className="h-11" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                          <PermissionGate permission="tpv:update">
                            <div className="flex justify-end gap-3 border-t border-border pt-4">
                              <Button type="button" variant="outline" onClick={handleCancel} disabled={updateTpvMutation.isPending}>
                                <XIcon className="w-4 h-4 mr-2" />
                                {t('common:cancel')}
                              </Button>
                              <Button type="submit" disabled={updateTpvMutation.isPending}>
                                <SaveIcon className="w-4 h-4 mr-2" />
                                {updateTpvMutation.isPending ? t('common:saving') : t('detail.saveChanges')}
                              </Button>
                            </div>
                          </PermissionGate>
                        </form>
                      </Form>
                    )}
                  </section>
                </div>

                {/* SUPERADMIN: todo lo suyo junto, con su degradado (ui-patterns.md). */}
                {conColumnaDerecha && (
                  <div className="space-y-6">
                    <section className="rounded-2xl border border-amber-300/60 bg-card p-5 dark:border-amber-700/50">
                      <div className="mb-3 flex items-center gap-2">
                        <Shield className="h-4 w-4 text-amber-500" />
                        <span className="bg-gradient-to-r from-amber-400 to-pink-500 bg-clip-text text-xs font-semibold uppercase tracking-wider text-transparent">
                          {t('device.sections.superadmin')}
                        </span>
                      </div>

                      {canReleaseTerminal && blockingPaymentRequest && (
                        <section
                          className="mb-4 space-y-3 rounded-xl border border-input bg-linear-to-br from-amber-400/10 to-pink-500/10 p-4"
                          data-tour="tpv-payment-release-panel"
                        >
                          <h3 className="text-sm font-semibold">{t('paymentRelease.title')}</h3>
                          <p className="text-xs text-muted-foreground">{t('paymentRelease.saleProtected')}</p>
                          <dl className="space-y-2 text-xs">
                            <div>
                              <dt className="text-muted-foreground">{t('paymentRelease.request')}</dt>
                              <dd className="break-all font-mono select-all">{blockingPaymentRequest.requestId || '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">{t('paymentRelease.venue')}</dt>
                              <dd className="break-all font-mono select-all">{blockingPaymentRequest.venueId || '—'}</dd>
                            </div>
                            <div className="flex flex-wrap justify-between gap-2">
                              <dt className="text-muted-foreground">{t('paymentRelease.amount')}</dt>
                              <dd className="font-medium tabular-nums">
                                {new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(blockingPaymentRequest.amount)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap justify-between gap-2">
                              <dt className="text-muted-foreground">{t('paymentRelease.state')}</dt>
                              <dd>{t(`paymentRelease.status.${blockingPaymentRequest.status}`)}</dd>
                            </div>
                            <div className="text-muted-foreground">
                              <dt className="sr-only">{t('paymentRelease.createdAt')}</dt>
                              <dd>
                                {formatVenueDate(blockingPaymentRequest.createdAt)} · {t('paymentRelease.age', { count: blockingPaymentRequest.ageMinutes })}
                              </dd>
                            </div>
                          </dl>
                          <Button
                            size="sm"
                            className="w-full whitespace-normal bg-linear-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground"
                            data-tour="tpv-payment-release-open"
                            disabled={!releaseContext || releasePending}
                            onClick={openReleaseConfirmation}
                          >
                            {t('paymentRelease.action')}
                          </Button>
                        </section>
                      )}
                      {canReleaseTerminal && !releaseSelection && releaseFeedback &&
                        (!blockingPaymentRequest ||
                          (blockingPaymentRequest.requestId === releaseFeedback.requestId && blockingPaymentRequest.venueId === releaseFeedback.venueId)) && (
                          <p role="status" className="mb-4 rounded-lg border border-input bg-muted p-3 text-sm">
                            {releaseFeedback.message}
                          </p>
                        )}

                      {actionPolicy.canConfigurePayments && (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold">Cuentas de comercio</h3>
                            {cuentasListas && (
                              <Badge variant="outline" className="text-xs border-amber-400 text-amber-600 dark:text-amber-400">
                                {assignedMerchantAccounts.length}
                              </Badge>
                            )}
                          </div>
                          {/* Sin leer sus cuentas o el catálogo no se afirma «no hay» ni se ofrece vincular. */}
                          <AvisoDeCarga query={falloDeCarga(terminalDetailsQuery) ? terminalDetailsQuery : merchantAccountsQuery} hayDatos={cuentasListas} />
                          {cuentasListas && (
                            <>
                              {assignedMerchantAccounts.length > 0 ? (
                                <div className="space-y-2">
                                  {assignedMerchantAccounts.map((account: MerchantAccount) => (
                                    <div key={account.id} className="flex items-center justify-between rounded-lg bg-muted p-3">
                                      <div className="flex min-w-0 items-center gap-3">
                                        <CreditCard className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                        <div className="min-w-0">
                                          <p className="truncate text-sm font-medium">{account.displayName || account.externalMerchantId}</p>
                                          <p className="text-xs text-muted-foreground">{account.provider?.name || 'Proveedor desconocido'}</p>
                                        </div>
                                      </div>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleUnlinkMerchantAccount(account.id)}
                                        disabled={isUnlinkingMerchant === account.id}
                                        className="text-destructive hover:text-destructive hover:bg-destructive/10"
                                        aria-label="Desvincular"
                                      >
                                        {isUnlinkingMerchant === account.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                              ) : cuentasHeredadas.length > 0 ? (
                                <div className="space-y-2">
                                  <p className="text-xs text-muted-foreground">
                                    Esta terminal no tiene cuentas propias: cobra con las del negocio. Si le vinculas una, cobrará sólo con ésa.
                                  </p>
                                  {cuentasHeredadas.map((account: MerchantAccount) => (
                                    <div key={account.id} className="flex items-center gap-3 rounded-lg border border-dashed border-border p-3">
                                      <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">{account.displayName || account.externalMerchantId}</p>
                                        <p className="text-xs text-muted-foreground">{account.provider?.name || 'Proveedor desconocido'}</p>
                                      </div>
                                      <Badge variant="outline" className="shrink-0 text-xs font-normal text-muted-foreground">
                                        Del negocio
                                      </Badge>
                                    </div>
                                  ))}
                                </div>
                              ) : configDelNegocio === undefined ? (
                                // Sin leer las cuentas del negocio no se afirma «no hay».
                                <AvisoDeCarga query={venuePaymentConfigQuery} hayDatos={false} />
                              ) : (
                                <p className="rounded-lg border border-dashed border-border p-3 text-center text-sm text-muted-foreground">
                                  No hay cuentas de comercio asignadas
                                </p>
                              )}

                              <div className="space-y-2 pt-1">
                                <Select
                                  value={merchantAccountToLink}
                                  onValueChange={setMerchantAccountToLink}
                                  disabled={availableMerchantAccounts.length === 0}
                                >
                                  <SelectTrigger className={availableMerchantAccounts.length === 0 ? 'opacity-60' : ''}>
                                    <SelectValue
                                      placeholder={
                                        merchantAccounts.length === 0
                                          ? 'No hay cuentas en el venue'
                                          : availableMerchantAccounts.length === 0
                                            ? 'No hay cuentas que se puedan vincular a esta terminal'
                                            : 'Seleccionar cuenta...'
                                      }
                                    />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {availableMerchantAccounts.map((account: MerchantAccount) => (
                                      <SelectItem key={account.id} value={account.id}>
                                        {account.displayName || account.externalMerchantId} ({account.provider?.name})
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <Button
                                  className="w-full bg-gradient-to-r from-amber-400 to-pink-500 hover:from-amber-500 hover:to-pink-600 text-primary-foreground disabled:opacity-50"
                                  onClick={handleLinkMerchantAccount}
                                  disabled={!merchantAccountToLink || isLinkingMerchant || availableMerchantAccounts.length === 0}
                                >
                                  {isLinkingMerchant ? (
                                    <>
                                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                      Vinculando...
                                    </>
                                  ) : (
                                    <>
                                      <Link2 className="w-4 h-4 mr-2" />
                                      Vincular cuenta
                                    </>
                                  )}
                                </Button>
                                {merchantAccounts.length === 0 && (
                                  <p className="text-center text-xs text-muted-foreground">
                                    <Link to={`${fullBasePath}/merchant-accounts`} className="text-amber-600 underline dark:text-amber-400">
                                      Crear cuenta de comercio
                                    </Link>{' '}
                                    para poder vincularla
                                  </p>
                                )}
                                {bloqueadoras.length > 0 && (
                                  <p className="text-center text-xs text-destructive">
                                    Antes de vincular otra, quita{' '}
                                    {bloqueadoras.map(m => `«${m.displayName || m.externalMerchantId}»`).join(', ')}: no puede cobrar en esta
                                    terminal.
                                  </p>
                                )}
                                {hayAngelPayDeOtroNegocio && (
                                  <p className="text-center text-xs text-muted-foreground" data-tour="tpv-angelpay-otro-negocio">
                                    Las cuentas de AngelPay de otra sucursal no aparecen: cada sucursal cobra con su propia cuenta de
                                    AngelPay.{' '}
                                    <Link to={`${fullBasePath}/merchant-accounts`} className="text-amber-600 underline dark:text-amber-400">
                                      Dala de alta aquí
                                    </Link>
                                    .
                                  </p>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {actionPolicy.canDeactivate && (
                        <div className={actionPolicy.canConfigurePayments ? 'mt-4 border-t border-border pt-4' : ''}>
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium">{t('device.fields.activation')}</p>
                              <p className="text-xs text-muted-foreground">{activationText}</p>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setShowDeactivateDialog(true)}
                              disabled={deactivateTpvMutation.isPending}
                            >
                              {deactivateTpvMutation.isPending ? t('actions.deactivating') : t('actions.deactivate')}
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* Activar sin código: lo mismo que «Crear terminal → Activar ya». Es la salida cuando
                          ese segundo paso falló o la terminal ya existía y pide código. */}
                      {actionPolicy.activationPending && (
                        <div
                          className={
                            actionPolicy.canConfigurePayments || actionPolicy.canDeactivate ? 'mt-4 border-t border-border pt-4' : ''
                          }
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium">{t('device.fields.activation')}</p>
                              <p className="text-xs text-muted-foreground">{t('device.activateWithoutCodeHint')}</p>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              data-tour="tpv-detail-activate-without-code"
                              onClick={() => activateWithoutCodeMutation.mutate()}
                              disabled={activateWithoutCodeMutation.isPending}
                            >
                              {activateWithoutCodeMutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                              {t('device.activateWithoutCode')}
                            </Button>
                          </div>
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* Commands Tab */}
            {actionPolicy.showRemoteCommands && (
              <TabsContent value="commands" className="space-y-6">
                {!acceptsRemoteCommands(tpv) ? (
                <>
                  <Alert>
                    <Info className="h-4 w-4" />
                    <AlertDescription>{t('commands.retired')}</AlertDescription>
                  </Alert>
                  <PermissionGate permission="tpv:command">
                    <CommandHistoryTable terminalId={tpvId!} venueId={venueId!} />
                  </PermissionGate>
                </>
                ) : actionPolicy.supportedRemoteCommands.length > 0 ? (
                <PermissionGate permissions={PERMISOS_DEL_PANEL_DE_COMANDOS}>
                  <RemoteCommandPanel
                    key={`${venueId}:${tpvId}`}
                    terminalId={tpvId!}
                    terminalName={tpv?.name || t('detail.terminal')}
                    isOnline={terminalOnline}
                    actionBlock={actionBlock}
                    isLocked={tpv?.isLocked ?? false}
                    isInMaintenance={isInMaintenance}
                    activationPending={canOfferActivation(tpv)}
                    // La migración llega en otra lectura: hasta tenerla, el botón espera. Si falla, se ofrece y el SERVIDOR decide.
                    activationBlock={
                      terminalDetailsQuery.isFetching && !terminalDetailsQuery.isFetchedAfterMount
                        ? 'Checking'
                        : remoteActivationBlock(tpv?.serialNumber, terminalDetails?.venueId, terminalDetails?.migration)
                    }
                    isSuperadmin={isSuperAdmin}
                    venueId={venueId!}
                    currentVersion={tpv?.version}
                    currentVersionCode={tpv?.systemInfo?.versionCode as number | undefined}
                    supportedRemoteCommands={actionPolicy.supportedRemoteCommands}
                  />
                  {/* Su ruta (GET /tpv-commands) pide «Enviar comandos remotos»: con sólo una casilla no se monta (hz:30cef9bc:D2). */}
                  <PermissionGate permission="tpv:command">
                    <CommandHistoryTable terminalId={tpvId!} venueId={venueId!} />
                  </PermissionGate>
                </PermissionGate>
                ) : (
                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>{t('commands.noSupportedActions')}</AlertDescription>
                </Alert>
                )}
              </TabsContent>
            )}

            {/* Messages Tab */}
            {actionPolicy.showTpvMessages && (
              <TabsContent value="messages" className="space-y-6">
                <PermissionGate permission="tpv-messages:read">
                  <MessagesTab venueId={venueId!} />
                </PermissionGate>
              </TabsContent>
            )}

            {/* Settings Tab */}
            {actionPolicy.showTpvSettings && (
              <TabsContent value="settings" className="space-y-6">
                <PermissionGate permission="tpv-settings:read">
                  <Alert className="bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800">
                    <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <AlertDescription className="text-blue-800 dark:text-blue-200">{t('tpvSettings.infoAlert')}</AlertDescription>
                  </Alert>
                  <TpvSettingsForm
                    tpvId={tpvId!}
                    compact={true}
                    onSettingChanged={() => setHasUnsyncedChanges(true)}
                    terminalVersionCode={tpv?.systemInfo?.versionCode as number | undefined}
                    terminalVersionName={tpv?.version}
                  />
                </PermissionGate>
              </TabsContent>
            )}

            {/* Security Tab: bloqueo de pantalla con PIN (hz:5e806e4b) */}
            {showScreenLock && (
              <TabsContent value="security" className="space-y-6">
                <PermissionGate permission="tpv-settings:read">
                  <ScreenLockSection tpvId={tpvId!} device={deviceForCells} lastChange={tpv?.screenLock?.lastChange} />
                </PermissionGate>
              </TabsContent>
            )}
          </Tabs>

          {/* Floating restart banner after settings change */}
          {actionPolicy.showTpvSettings && hasUnsyncedChanges && (
            <div className="sticky bottom-4 z-10 mt-6 animate-in slide-in-from-bottom-4 fade-in duration-300">
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/80 p-4 shadow-lg">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <RotateCcw className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                  <p className="text-sm text-amber-800 dark:text-amber-200 flex-1">
                    {canRestart
                      ? t('tpvSettings.restartBanner.message', { serialNumber: tpv?.serialNumber || '' })
                      : t('tpvSettings.restartBanner.unsupportedDevice')}
                  </p>
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    {canRestart && !terminalOnline && (
                      <span className="text-xs text-amber-600/70 dark:text-amber-400/70 mr-1">
                        {t('tpvSettings.restartBanner.offlineHint')}
                      </span>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                      onClick={() => setHasUnsyncedChanges(false)}
                    >
                      {t('tpvSettings.restartBanner.dismiss')}
                    </Button>
                    {menuCanRestart && <Button
                      size="sm"
                      className="bg-amber-600 hover:bg-amber-700 text-primary-foreground"
                      disabled={!terminalOnline || commandMutation.isPending}
                      onClick={() => {
                        commandMutation.mutate(
                          { terminalId: tpvId!, venueId: venueId!, command: TpvCommandType.RESTART },
                          {
                            onSuccess: () => {
                              setHasUnsyncedChanges(false)
                            },
                          },
                        )
                      }}
                    >
                      {commandMutation.isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                          {t('tpvSettings.restartBanner.restarting')}
                        </>
                      ) : (
                        <>
                          <RotateCcw className="h-4 w-4 mr-1.5" />
                          {t('tpvSettings.restartBanner.restart')}
                        </>
                      )}
                    </Button>}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {venueId && tpv && (
        <RenameDeviceDialog venueId={venueId} device={{ id: tpv.id, name: tpv.name }} open={renameOpen} onOpenChange={setRenameOpen} />
      )}

      {/* Activation Code Dialog */}
      <ActivationCodeDialog open={activationDialogOpen} onOpenChange={setActivationDialogOpen} activationData={activationData} />

      <AlertDialog
        open={Boolean(releaseSelection && releaseSelection.context === releaseContext)}
        onOpenChange={open => {
          if (!open && !releasePending) {
            setReleaseSelection(null)
            setReleaseReason('')
            setReleaseFeedback(null)
          }
        }}
      >
        <AlertDialogContent onEscapeKeyDown={event => { if (releasePending) event.preventDefault() }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('paymentRelease.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('paymentRelease.confirmDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <p className="break-all font-mono text-xs text-muted-foreground">{releaseSelection?.request.requestId}</p>
            <Label htmlFor="tpv-payment-release-reason">{t('paymentRelease.reason')}</Label>
            <Input
              id="tpv-payment-release-reason"
              value={releaseReason}
              onChange={event => setReleaseReason(event.target.value)}
              disabled={releasePending}
              data-tour="tpv-payment-release-reason"
              aria-describedby="tpv-payment-release-reason-help"
            />
            <p id="tpv-payment-release-reason-help" className="text-xs text-muted-foreground">{t('paymentRelease.reasonHelp')}</p>
          </div>
          {releaseFeedback && <p role="status" className="text-sm">{releaseFeedback.message}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={releasePending}>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!releaseReasonValid || releasePending || !releaseContext}
              data-tour="tpv-payment-release-confirm"
              onClick={event => {
                event.preventDefault()
                void handleReleaseTerminal()
              }}
            >
              {releasePending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('paymentRelease.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Deactivate Confirmation Dialog */}
      <AlertDialog open={showDeactivateDialog} onOpenChange={setShowDeactivateDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('detail.deactivateConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('detail.deactivateConfirmDescription', { name: tpv?.name })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeactivate} className="bg-orange-600 hover:bg-orange-700">
              {t('actions.deactivate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Reiniciar pide confirmación: si alguien está cobrando, el cobro se interrumpe. */}
      <AlertDialog open={showRestartDialog} onOpenChange={setShowRestartDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('list.restartConfirm.title', { name: tpv?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {terminalOnline ? t('list.restartConfirm.description') : t('list.restartConfirm.descriptionQueued')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                sendTpvCommand(TpvCommandType.RESTART)
                setShowRestartDialog(false)
              }}
            >
              {t('list.restartConfirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  )
}

/** Renglón de la lista de datos del detalle: etiqueta a la izquierda, valor a la derecha. */
function DetailRow({ icon, label, children }: { icon?: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-4">
      <dt className="flex w-44 shrink-0 items-center gap-2 text-sm text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="flex min-w-0 flex-1 items-center gap-2 text-sm text-foreground">{children}</dd>
    </div>
  )
}
