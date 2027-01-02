/**
 * TpvConfiguration - Unified Configuration Page
 *
 * Pill tabs:
 * - General: Summary dashboard (modules, categories, goals, messages quick view)
 * - Metas: VenueGoals table
 * - TPV: Module toggles + Terminal management + Phone preview
 * - Categorias: CategoryEditor
 * - Mensajes: MessagesSection
 *
 * Access: ADMIN+ only
 */

import { useState, useCallback, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AUTH_STATUS_QUERY_KEY, type AuthStatusResponse } from '@/services/auth.service'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { PorFuente } from '@/components/PorFuente'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { ToastAction } from '@/components/ui/toast'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Settings,
  RotateCcw,
  Save,
  Loader2,
  Store,
  Plus,
  Pencil,
  Target,
  Package,
  Megaphone,
  Monitor,
  ArrowRight,
  Clock,
  MapPin,
  Globe,
} from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { GlassCard } from '@/components/ui/glass-card'
import { AddressAutocomplete, type PlaceDetails } from '@/components/address-autocomplete'
import { TimezoneCombobox } from '@/components/timezone-combobox'
import api from '@/api'
import { useAuth } from '@/context/AuthContext'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { useAccess } from '@/hooks/use-access'
import { tpvSettingsService, type VenueTpvSettings } from '@/services/tpv-settings.service'
import { getItemCategories } from '@/services/stockDashboard.service'
import OrgCategoryConfigSection from './components/OrgCategoryConfigSection'
import { resumenDeSincronizacion } from './resumenDeSincronizacion'
import { getTpvMessages } from '@/services/tpv-messages.service'
import { useToast } from '@/hooks/use-toast'
import { useStoresStorePerformance } from '@/hooks/useStoresAnalysis'
import { ModuleToggles, CategoryEditor, PhonePreview, TerminalManagement, MessagesSection, type ModuleToggleState } from './components'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import CreateStoreGoalDialog from '@/pages/playtelecom/Supervisor/CreateStoreGoalDialog'

// Default module state (matches backend defaults)
const DEFAULT_MODULES: ModuleToggleState = {
  attendanceTracking: false,
  trackPromoterLocation: false,
  requireFacadePhoto: false,
  requireDepositPhoto: false,
  enableCashPayments: true,
  enableCardPayments: true,
  enableBarcodeScanner: true,
  enableSerializedInventory: false,
}

const VALID_TABS = ['general', 'metas', 'tpv', 'categorias', 'mensajes', 'organizacional'] as const
type TabValue = (typeof VALID_TABS)[number]

/** Map API response to component state */
function settingsToState(settings: VenueTpvSettings): ModuleToggleState {
  return {
    attendanceTracking: settings.attendanceTracking,
    trackPromoterLocation: settings.trackPromoterLocation,
    requireFacadePhoto: settings.requireFacadePhoto,
    requireDepositPhoto: settings.requireDepositPhoto,
    enableCashPayments: settings.enableCashPayments,
    enableCardPayments: settings.enableCardPayments,
    enableBarcodeScanner: settings.enableBarcodeScanner,
    enableSerializedInventory: settings.enableSerializedInventory,
  }
}

interface DatosDeLaTienda {
  name: string
  address: string
  city: string
  state: string
  zipCode: string
  timezone: string
}

export function TpvConfiguration() {
  const { t } = useTranslation(['playtelecom', 'common', 'tpv'])
  const { activeVenue, allVenues, user } = useAuth()
  const { can } = useAccess()
  // Las categorías de TODAS las sucursales: el SERVIDOR sólo se las da a la dueña del negocio. La de una sucursal las ve en «Categorías»,
  // con las suyas (hz:0817eb11:D2).
  const abreOrganizacional = can('inventory:org-manage') && isOrganizationOwner(user, activeVenue?.organizationId)
  const venueId = activeVenue?.id
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const location = useLocation()
  const navigate = useNavigate()

  const canManageGoals = can('goals:org-manage')
  // hz:a3cf9914:D31 (hz:b82ca1b7:D3): «Información de la tienda» guarda con la ruta de la sucursal, que pide el permiso de lo que cambia:
  // nombre y dirección, «Editar datos de la sucursal»; la zona horaria, venues:manage (ADMIN o DUEÑO).
  const canDatosDeLaTienda = can('venues:edit-info')
  const canZonaHoraria = can('venues:manage')
  // --- Venue goals state ---
  const [goalDialogOpen, setGoalDialogOpen] = useState(false)
  const [selectedStoreForGoal, setSelectedStoreForGoal] = useState<string | null>(null)
  const [editGoalId, setEditGoalId] = useState<string | null>(null)
  const [editGoalAmount, setEditGoalAmount] = useState<number | undefined>()
  const [editGoalType, setEditGoalType] = useState<'AMOUNT' | 'QUANTITY' | undefined>()
  const [editGoalPeriod, setEditGoalPeriod] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | undefined>()

  const storesQuery = useStoresStorePerformance({})
  const { data: storePerformanceData } = storesQuery

  const venueGoals = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.map(s => ({
      id: s.id,
      name: s.name,
      hasGoal: s.goalAmount != null,
      goalAmount: s.goalAmount ?? 0,
      goalType: (s.goalType || 'AMOUNT') as 'AMOUNT' | 'QUANTITY',
      goalPeriod: s.goalPeriod as 'DAILY' | 'WEEKLY' | 'MONTHLY' | undefined,
      goalId: s.goalId,
      goalSource: s.goalSource as 'organization' | 'venue' | undefined,
    }))
  }, [storePerformanceData])

  const goalStoreOptions = useMemo(() => {
    if (!storePerformanceData?.stores?.length) return []
    return storePerformanceData.stores.map(s => ({ id: s.id, name: s.name }))
  }, [storePerformanceData])

  const handleOpenGoalDialog = useCallback(
    (
      storeId?: string,
      goalId?: string | null,
      goalAmount?: number,
      goalType?: 'AMOUNT' | 'QUANTITY',
      goalPeriod?: 'DAILY' | 'WEEKLY' | 'MONTHLY',
    ) => {
      setSelectedStoreForGoal(storeId || null)
      setEditGoalId(goalId || null)
      setEditGoalAmount(goalAmount)
      setEditGoalType(goalType)
      setEditGoalPeriod(goalPeriod)
      setGoalDialogOpen(true)
    },
    [],
  )

  const formatGoalDisplay = useCallback((amount: number, type: 'AMOUNT' | 'QUANTITY') => {
    if (type === 'QUANTITY') return `${amount.toLocaleString()} ventas`
    return `$${amount.toLocaleString()}`
  }, [])

  const periodLabel = useCallback(
    (period?: string) => {
      if (!period) return ''
      return t(`playtelecom:supervisor.goalDialog.periods.${period}`, { defaultValue: period })
    },
    [t],
  )

  // --- Tab state with hash sync ---
  const getTabFromHash = (): TabValue => {
    const hash = location.hash.replace('#', '')
    if (hash === 'organizacional' && !abreOrganizacional) return 'general'
    if (VALID_TABS.includes(hash as TabValue)) return hash as TabValue
    return 'general'
  }

  const [activeTab, setActiveTab] = useState<TabValue>(getTabFromHash)

  useEffect(() => {
    const tabFromHash = getTabFromHash()
    if (tabFromHash !== activeTab) {
      setActiveTab(tabFromHash)
    }
  }, [location.hash, abreOrganizacional])

  const handleTabChange = (value: string) => {
    const tab = value as TabValue
    setActiveTab(tab)
    navigate(`${location.pathname}#${tab}`, { replace: true })
  }

  // --- TPV settings (hooks must be unconditional) ---
  const tpvSettingsQuery = useQuery({
    queryKey: ['venue', venueId, 'tpv-settings'],
    queryFn: () => tpvSettingsService.getVenueSettings(venueId!),
    enabled: !!venueId,
    staleTime: 60000,
  })
  const { data: tpvSettings, isLoading: settingsLoading } = tpvSettingsQuery
  // Sin la lectura, guardar mandaría los módulos de fábrica a TODAS las terminales y quitaría horario, tolerancia y geocerca propios.
  const lecturaLista = tpvSettings !== undefined

  const [modules, setModules] = useState<ModuleToggleState>(DEFAULT_MODULES)
  // Empty string = inherit from org (no venue-level override). A real time/number
  // value means the user wants a venue-specific override. We avoid hardcoded
  // defaults here because the form used to silently write '09:00'/'30'/'500'
  // back to the DB every time anyone saved, turning NULL inheritance into
  // explicit overrides (prod bug — 3 BAE venues on 2026-04-10..13).
  const [expectedCheckInTime, setExpectedCheckInTime] = useState('')
  const [latenessThresholdStr, setLatenessThresholdStr] = useState('')
  const [geofenceRadiusStr, setGeofenceRadiusStr] = useState('')
  const [hasChanges, setHasChanges] = useState(false)

  useEffect(() => {
    if (tpvSettings && !hasChanges) {
      setModules(settingsToState(tpvSettings))
      // Preserve null — empty string in the form means "inherit".
      setExpectedCheckInTime(tpvSettings.expectedCheckInTime ?? '')
      setLatenessThresholdStr(tpvSettings.latenessThresholdMinutes != null ? String(tpvSettings.latenessThresholdMinutes) : '')
      setGeofenceRadiusStr(tpvSettings.geofenceRadiusMeters != null ? String(tpvSettings.geofenceRadiusMeters) : '')
    }
  }, [tpvSettings, hasChanges])

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!venueId) throw new Error('No venue ID')
      // Empty input = inherit from org (send null, not a default). Saving
      // hardcoded defaults when the user didn't touch the field is what
      // created the 09:00 overrides on BAE venues in the past.
      const expectedCheckInTimeVal: string | null = expectedCheckInTime.trim() === '' ? null : expectedCheckInTime
      const parsedLateness = parseInt(latenessThresholdStr, 10)
      const latenessThresholdMinutes: number | null =
        latenessThresholdStr.trim() === '' || isNaN(parsedLateness) ? null : Math.min(120, Math.max(0, parsedLateness))
      const parsedRadius = parseInt(geofenceRadiusStr, 10)
      const geofenceRadiusMeters: number | null =
        geofenceRadiusStr.trim() === '' || isNaN(parsedRadius) ? null : Math.min(5000, Math.max(50, parsedRadius))
      return tpvSettingsService.updateVenueSettings(venueId, {
        ...modules,
        expectedCheckInTime: expectedCheckInTimeVal,
        latenessThresholdMinutes,
        geofenceRadiusMeters,
      })
    },
    onSuccess: resultado => {
      queryClient.invalidateQueries({ queryKey: ['venue', venueId, 'tpv-settings'] })
      setHasChanges(false)
      // Spec «pantalla del cliente» §13: decir a cuántas terminales llegó, y decirlo fuerte cuando no llegó a ninguna.
      const resumen = resumenDeSincronizacion(resultado)
      if (resumen.tipo === 'ninguna') {
        toast({
          variant: 'destructive',
          title: t('playtelecom:tpvConfig.saveResult.noneTitle'),
          description: t('playtelecom:tpvConfig.saveResult.none', { count: resumen.omitidas }),
        })
        return
      }
      toast({
        title: t('playtelecom:tpvConfig.saveResult.title'),
        description:
          resumen.tipo === 'todas'
            ? t('playtelecom:tpvConfig.saveResult.all', { count: resumen.actualizadas })
            : resumen.tipo === 'parcial'
              ? t('playtelecom:tpvConfig.saveResult.partial', { updated: resumen.actualizadas, omitted: resumen.omitidas })
              : resumen.tipo === 'desconocido'
                ? t('playtelecom:tpvConfig.saveResult.legacy')
                : undefined,
      })
    },
    onError: (error: any) => {
      const msg =
        error?.response?.data?.message || t('playtelecom:tpvConfig.saveError', { defaultValue: 'Error al guardar la configuracion' })
      toast({ title: msg, variant: 'destructive' })
    },
  })

  const handleModuleChange = useCallback((key: keyof ModuleToggleState, value: boolean) => {
    setModules(prev => ({ ...prev, [key]: value }))
    setHasChanges(true)
  }, [])

  const handleResetDefaults = useCallback(() => {
    setModules(DEFAULT_MODULES)
    setHasChanges(true)
  }, [])

  const handleSave = useCallback(() => {
    if (lecturaLista) saveMutation.mutate()
  }, [lecturaLista, saveMutation])

  // --- Summary data for General tab ---
  const categoriesQuery = useQuery({
    queryKey: ['venue', venueId, 'item-categories'],
    queryFn: () => getItemCategories(venueId!, { includeStats: true }),
    enabled: !!venueId,
    staleTime: 60000,
  })

  const { data: categoriesData } = categoriesQuery

  const messagesQuery = useQuery({
    queryKey: ['tpv-messages', venueId, 'all', 'all'],
    queryFn: () => getTpvMessages(venueId!, { limit: 100 }),
    enabled: !!venueId,
    staleTime: 60000,
  })
  const { data: messagesData } = messagesQuery

  // Summary computed values
  const summaryStats = useMemo(() => {
    const activeModules = modules ? Object.values(modules).filter(Boolean).length : 0
    const totalModules = modules ? Object.keys(modules).length : 0
    const totalCategories = categoriesData?.categories?.length ?? 0
    const activeCategories = categoriesData?.categories?.filter((c: any) => c.isActive !== false)?.length ?? totalCategories
    const totalMessages = messagesData?.messages?.length ?? messagesData?.length ?? 0
    const totalStores = venueGoals.length
    const storesWithGoals = venueGoals.filter(v => v.hasGoal).length

    return { activeModules, totalModules, totalCategories, activeCategories, totalMessages, totalStores, storesWithGoals }
  }, [modules, categoriesData, messagesData, venueGoals])

  // --- Venue info editing state ---
  // hz:25800c00:D2 (`direccion.md`): se enseña la tienda más lo que la persona va escribiendo, y al guardar viaja sólo eso. Antes se copiaba la
  // tienda y viajaba la copia entera: si estaba atrasada, guardar el nombre regresaba la dirección de antes.
  const [cambios, setCambios] = useState<Partial<DatosDeLaTienda>>({})
  const cambiar = (nuevos: Partial<DatosDeLaTienda>) => setCambios(previos => ({ ...previos, ...nuevos }))
  const hayCambios = Object.keys(cambios).length > 0
  // Las de la sugerencia elegida. Si la persona corrige la ciudad o el estado, ya no es ese lugar (el CP sí se completa: Google a veces no lo trae).
  const [coordenadas, setCoordenadas] = useState<Pick<PlaceDetails, 'latitude' | 'longitude'> | null>(null)
  // Lo escrito a mano cuenta, y no se sigue mientras Google contesta la sugerencia elegida (ver `onBuscando`).
  const [buscandoDireccion, setBuscandoDireccion] = useState(false)
  // `activeVenue` se queda con los datos de cuando se entró; la copia que se relee es `allVenues`.
  const tienda = allVenues?.find(v => v.id === activeVenue?.id) ?? activeVenue
  const ficha: DatosDeLaTienda = {
    name: tienda?.name || '',
    address: tienda?.address || '',
    city: tienda?.city || '',
    state: tienda?.state || '',
    zipCode: tienda?.zipCode || '',
    timezone: tienda?.timezone || 'America/Mexico_City',
    ...cambios,
  }

  const saveVenueInfoMutation = useMutation({
    mutationFn: async () => {
      if (!venueId) throw new Error('No venue ID')
      // hz:a3cf9914:D31: de lo que cambió, sólo lo que la persona puede editar: los datos con «Editar datos de la sucursal» y la zona horaria
      // con venues:manage (r1 #3: a un GERENTE le daba 403).
      const { timezone, ...datos } = cambios
      const enviado = {
        ...(canDatosDeLaTienda && { ...datos, ...coordenadas }),
        ...(canZonaHoraria && timezone && { timezone }),
      }
      await api.put(`/api/v1/dashboard/venues/${venueId}`, enviado)
      return enviado
    },
    onSuccess: enviado => {
      setCambios({})
      setCoordenadas(null)
      // La copia de la sesión toma ya lo guardado: hasta que llegara la relectura se enseñaba lo de antes.
      const conLoGuardado = <V extends { id: string }>(v: V): V => (v.id === venueId ? { ...v, ...enviado } : v)
      queryClient.setQueryData<AuthStatusResponse>(
        AUTH_STATUS_QUERY_KEY,
        sesion =>
          sesion && {
            ...sesion,
            user: sesion.user && { ...sesion.user, venues: sesion.user.venues?.map(conLoGuardado) },
            allVenues: sesion.allVenues?.map(conLoGuardado),
          },
      )
      // ['auth-status'] no lo leía nadie: así la lista de sucursales toma el nombre nuevo.
      queryClient.invalidateQueries({ queryKey: AUTH_STATUS_QUERY_KEY })
      toast({ title: t('playtelecom:tpvConfig.venueInfoSaved', { defaultValue: 'Informacion de la tienda guardada' }) })
      // Casi todas las pantallas arman su rango con la zona al abrirse: si la que se guardó no es la que usa el panel, hay
      // que recargar (D5). Se ofrece y no se hace sola, igual que en «Información del local»: una recarga al terminar el
      // guardado puede caer encima de algo a medio capturar.
      // Codex r16 #3: si la zona no viajó, no hay zona nueva que avisar.
      const zonaEnviada = enviado.timezone
      if (zonaEnviada && zonaEnviada !== (activeVenue?.timezone || 'America/Mexico_City')) {
        toast({
          title: t('playtelecom:tpvConfig.timezoneReloadPending', {
            defaultValue: 'Guardaste otra zona horaria. Recarga la página para que todo el panel la use.',
          }),
          duration: Infinity, // se queda hasta que la persona recargue o lo cierre: no debe pasar de largo
          action: (
            <ToastAction altText={t('playtelecom:tpvConfig.reload', { defaultValue: 'Recargar' })} onClick={() => window.location.reload()}>
              {t('playtelecom:tpvConfig.reload', { defaultValue: 'Recargar' })}
            </ToastAction>
          ),
        })
      }
    },
    onError: (error: any) => {
      const msg =
        error?.response?.data?.message || t('playtelecom:tpvConfig.venueInfoError', { defaultValue: 'Error al guardar informacion' })
      toast({ title: msg, variant: 'destructive' })
    },
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageTitleWithInfo
        title={t('playtelecom:tpvConfig.pageTitle', { defaultValue: 'Configuracion' })}
        className="text-xl font-bold tracking-tight"
      />
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-linear-to-br from-orange-500/20 to-orange-500/5">
            <Settings className="w-5 h-5 text-orange-600 dark:text-orange-400" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">{t('playtelecom:tpvConfig.pageTitle', { defaultValue: 'Configuracion' })}</h2>
            <p className="text-sm text-muted-foreground">
              {t('playtelecom:tpvConfig.pageSubtitle', { defaultValue: 'Administra metas, comisiones, terminal y catalogo' })}
            </p>
          </div>
        </div>
        {/* Save/Restore only on TPV tab */}
        {activeTab === 'tpv' && (
          <div className="flex gap-3">
            <Button variant="outline" size="sm" onClick={handleResetDefaults} disabled={!hasChanges || saveMutation.isPending}>
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              {t('playtelecom:tpvConfig.resetDefaults', { defaultValue: 'Restaurar valores de fábrica' })}
            </Button>
            <Button size="sm" onClick={handleSave} disabled={!hasChanges || saveMutation.isPending || !lecturaLista}>
              {saveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1" />}
              {t('playtelecom:tpvConfig.saveSync', { defaultValue: 'Guardar y Sincronizar' })}
            </Button>
          </div>
        )}
      </div>

      {/* Underline Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
        <div className="border-b border-border">
          <nav role="tablist" className="flex items-center gap-6">
            <button
              role="tab"
              onClick={() => handleTabChange('general')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'general' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('playtelecom:tpvConfig.tabs.general', { defaultValue: 'General' })}
              {activeTab === 'general' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              role="tab"
              onClick={() => handleTabChange('metas')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'metas' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('playtelecom:tpvConfig.tabs.metas', { defaultValue: 'Metas' })}
              {activeTab === 'metas' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              role="tab"
              onClick={() => handleTabChange('tpv')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'tpv' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('playtelecom:tpvConfig.tabs.tpv', { defaultValue: 'TPV' })}
              {activeTab === 'tpv' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              role="tab"
              onClick={() => handleTabChange('categorias')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'categorias' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('playtelecom:tpvConfig.tabs.categorias', { defaultValue: 'Categorias' })}
              {activeTab === 'categorias' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              role="tab"
              onClick={() => handleTabChange('mensajes')}
              className={`relative pb-3 text-sm font-medium transition-colors ${
                activeTab === 'mensajes' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('playtelecom:tpvConfig.tabs.mensajes', { defaultValue: 'Mensajes' })}
              {activeTab === 'mensajes' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            {abreOrganizacional && (
              <button
                role="tab"
                onClick={() => handleTabChange('organizacional')}
                className={`relative pb-3 text-sm font-medium transition-colors ${
                  activeTab === 'organizacional' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Organizacional
                {activeTab === 'organizacional' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
              </button>
            )}
          </nav>
        </div>

        {/* General Tab — Venue Info + Summary Dashboard */}
        <TabsContent value="general" className="space-y-6">
          <AvisoDeCarga query={storesQuery} hayDatos={storePerformanceData !== undefined} />
          {/* Venue Info Section */}
          <GlassCard className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-linear-to-br from-primary/20 to-primary/5">
                  <Store className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold">
                    {t('playtelecom:tpvConfig.venueInfo.title', { defaultValue: 'Informacion de la tienda' })}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t('playtelecom:tpvConfig.venueInfo.subtitle', { defaultValue: 'Nombre, direccion y zona horaria' })}
                  </p>
                </div>
              </div>
              {hayCambios && (
                <Button
                  size="sm"
                  onClick={() => saveVenueInfoMutation.mutate()}
                  disabled={
                    saveVenueInfoMutation.isPending || buscandoDireccion || !ficha.name.trim() || (!canDatosDeLaTienda && !canZonaHoraria)
                  }
                >
                  {saveVenueInfoMutation.isPending ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 mr-1" />
                  )}
                  {t('common:saveChanges', { defaultValue: 'Guardar' })}
                </Button>
              )}
            </div>

            {!canDatosDeLaTienda && (
              <p className="mb-3 text-xs text-muted-foreground" data-tour="tpv-config-venue-info-permission">
                {t('venue:edit.needDataPermission')}
              </p>
            )}
            <div className="space-y-4">
              <fieldset disabled={!canDatosDeLaTienda || saveVenueInfoMutation.isPending} className="min-w-0 space-y-4">
                {/* Name */}
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium">{t('playtelecom:tpvConfig.venueInfo.name', { defaultValue: 'Nombre' })}</Label>
                  <Input
                    value={ficha.name}
                    onChange={e => cambiar({ name: e.target.value })}
                    placeholder="Nombre de la tienda"
                  />
                </div>

                {/* Address */}
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    {t('playtelecom:tpvConfig.venueInfo.address', { defaultValue: 'Direccion' })}
                  </Label>
                  <AddressAutocomplete
                    value={ficha.address}
                    onAddressSelect={({ address, city, state, zipCode, latitude, longitude, timezone }) => {
                      setCoordenadas({ latitude, longitude })
                      // hz:a3cf9914:D31 (Codex r1 #3): elegir la dirección no cambia la zona horaria por quien no puede cambiarla.
                      cambiar({ address, city, state, zipCode, ...(timezone && canZonaHoraria && { timezone }) })
                    }}
                    onTextChange={address => cambiar({ address })}
                    onBuscando={setBuscandoDireccion}
                    placeholder="Buscar direccion..."
                    disabled={!canDatosDeLaTienda || saveVenueInfoMutation.isPending}
                  />
                </div>

                {/* Como en Información Básica: se ven y se corrigen, en vez de deducir de quién son por lo que se escribió en la dirección. */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {(['city', 'state', 'zipCode'] as const).map(campo => (
                    <div key={campo} className="space-y-1.5">
                      <Label htmlFor={`tienda-${campo}`} className="text-sm font-medium">
                        {t(`venue:edit.labels.${campo}`)}
                      </Label>
                      <Input
                        id={`tienda-${campo}`}
                        value={ficha[campo]}
                        disabled={buscandoDireccion} // la respuesta de Google los llena
                        onChange={e => {
                          cambiar({ [campo]: e.target.value })
                          if (campo !== 'zipCode') setCoordenadas(null)
                        }}
                        placeholder={t(`venue:edit.placeholders.${campo}`)}
                      />
                    </div>
                  ))}
                </div>
              </fieldset>

              {/* Timezone */}
              <div className="space-y-1.5">
                <Label className="text-sm font-medium flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  {t('playtelecom:tpvConfig.venueInfo.timezone', { defaultValue: 'Zona horaria' })}
                </Label>
                <TimezoneCombobox
                  value={ficha.timezone}
                  disabled={!canZonaHoraria || saveVenueInfoMutation.isPending}
                  onValueChange={timezone => cambiar({ timezone })}
                />
              </div>
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* TPV Modules Card */}
            <GlassCard className="p-5 cursor-pointer transition-all hover:border-primary/30" onClick={() => handleTabChange('tpv')}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-linear-to-br from-blue-500/20 to-blue-500/5">
                    <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h3 className="text-sm font-semibold">{t('playtelecom:tpvConfig.summary.modules', { defaultValue: 'Modulos TPV' })}</h3>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
              </div>
              {settingsLoading ? (
                <Skeleton className="h-10 w-full" />
              ) : !lecturaLista ? (
                <span className="text-2xl font-bold">—</span>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold">{summaryStats.activeModules}</span>
                    <span className="text-sm text-muted-foreground">
                      {t('playtelecom:tpvConfig.summary.modulesOf', {
                        total: summaryStats.totalModules,
                        defaultValue: `de ${summaryStats.totalModules}`,
                      })}
                    </span>
                  </div>
                  <div className="w-full bg-muted rounded-full h-1.5">
                    <div
                      className="bg-blue-500 h-1.5 rounded-full transition-all"
                      style={{
                        width: `${summaryStats.totalModules > 0 ? (summaryStats.activeModules / summaryStats.totalModules) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </GlassCard>

            {/* Goals Card */}
            <GlassCard className="p-5 cursor-pointer transition-all hover:border-primary/30" onClick={() => handleTabChange('metas')}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-linear-to-br from-green-500/20 to-green-500/5">
                    <Target className="w-4 h-4 text-green-600 dark:text-green-400" />
                  </div>
                  <h3 className="text-sm font-semibold">{t('playtelecom:tpvConfig.summary.goals', { defaultValue: 'Metas' })}</h3>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold">{storePerformanceData ? summaryStats.storesWithGoals : '—'}</span>
                  {storePerformanceData && (
                    <span className="text-sm text-muted-foreground">
                      {t('playtelecom:tpvConfig.summary.goalsTotal', {
                        total: summaryStats.totalStores,
                        defaultValue: `de ${summaryStats.totalStores} tiendas`,
                      })}
                    </span>
                  )}
                </div>
                <div className="w-full bg-muted rounded-full h-1.5">
                  <div
                    className="bg-green-500 h-1.5 rounded-full transition-all"
                    style={{
                      width: `${summaryStats.totalStores > 0 ? (summaryStats.storesWithGoals / summaryStats.totalStores) * 100 : 0}%`,
                    }}
                  />
                </div>
              </div>
            </GlassCard>

            {/* Categories Card */}
            <GlassCard className="p-5 cursor-pointer transition-all hover:border-primary/30" onClick={() => handleTabChange('categorias')}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-linear-to-br from-orange-500/20 to-orange-500/5">
                    <Package className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                  </div>
                  <h3 className="text-sm font-semibold">{t('playtelecom:tpvConfig.summary.categories', { defaultValue: 'Categorias' })}</h3>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
              </div>
              {/* La tarjeta entera es clicable: «Reintentar» no debe abrir su pestaña. */}
              <div onClick={e => e.stopPropagation()}>
                <AvisoDeCarga query={categoriesQuery} hayDatos={categoriesData !== undefined} />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold">{categoriesData === undefined ? '—' : summaryStats.activeCategories}</span>
                  {categoriesData !== undefined && (
                  <span className="text-sm text-muted-foreground">
                    {t('playtelecom:tpvConfig.summary.categoriesTotal', {
                      total: summaryStats.totalCategories,
                      defaultValue: `${summaryStats.totalCategories} total`,
                    })}
                  </span>
                  )}
                </div>
                <div className="w-full bg-muted rounded-full h-1.5">
                  <div
                    className="bg-orange-500 h-1.5 rounded-full transition-all"
                    style={{
                      width: `${summaryStats.totalCategories > 0 ? (summaryStats.activeCategories / summaryStats.totalCategories) * 100 : 100}%`,
                    }}
                  />
                </div>
              </div>
            </GlassCard>

            {/* Messages Card */}
            <GlassCard className="p-5 cursor-pointer transition-all hover:border-primary/30" onClick={() => handleTabChange('mensajes')}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-linear-to-br from-purple-500/20 to-purple-500/5">
                    <Megaphone className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  </div>
                  <h3 className="text-sm font-semibold">{t('playtelecom:tpvConfig.summary.messages', { defaultValue: 'Mensajes' })}</h3>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
              </div>
              {/* La tarjeta entera es clicable: «Reintentar» no debe abrir su pestaña. */}
              <div onClick={e => e.stopPropagation()}>
                <AvisoDeCarga query={messagesQuery} hayDatos={messagesData !== undefined} />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold">{messagesData === undefined ? '—' : summaryStats.totalMessages}</span>
                  {messagesData !== undefined && (
                  <span className="text-sm text-muted-foreground">
                    {t('playtelecom:tpvConfig.summary.messagesCount', {
                      count: summaryStats.totalMessages,
                      defaultValue: `${summaryStats.totalMessages} enviados`,
                    })}
                  </span>
                  )}
                </div>
              </div>
            </GlassCard>
          </div>
        </TabsContent>

        {/* Metas Tab */}
        <TabsContent value="metas" className="space-y-6">
          {/* Per-Venue Goals */}
          <GlassCard className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-primary" />
                <h4 className="text-xs font-bold text-muted-foreground uppercase">
                  {t('playtelecom:tpvConfig.venueGoals.title', { defaultValue: 'Metas por Tienda' })}
                </h4>
              </div>
              {canManageGoals && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] text-primary hover:text-primary/80 hover:bg-primary/10"
                  onClick={() => handleOpenGoalDialog()}
                >
                  <Plus className="w-3 h-3 mr-1" />
                  {t('playtelecom:supervisor.goalDialog.createGoal', { defaultValue: 'Crear Meta' })}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              {t('playtelecom:tpvConfig.venueGoals.description', {
                defaultValue: 'Metas personalizadas por tienda. Las tiendas sin meta propia heredan la meta de organizacion.',
              })}
            </p>

            <PorFuente query={storesQuery} esqueleto={<Skeleton className="h-16 w-full" />}>
              {venueGoals.length > 0 ? (
                <div className="space-y-2">
                  {venueGoals.map(venue => (
                    <div
                      key={venue.id}
                      className="flex items-center justify-between rounded-lg bg-background/50 px-3 py-2 border border-border/50"
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-medium min-w-[120px]">{venue.name}</span>
                        {venue.hasGoal ? (
                          <>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${venue.goalSource === 'venue' ? 'border-green-500/30 text-green-500' : 'border-primary/30 text-primary'}`}
                            >
                              {venue.goalSource === 'venue'
                                ? t('playtelecom:supervisor.orgGoals.custom', { defaultValue: 'Personalizada' })
                                : t('playtelecom:supervisor.orgGoals.inherited', { defaultValue: 'Heredada' })}
                            </Badge>
                            <span className="text-sm font-bold">{formatGoalDisplay(venue.goalAmount, venue.goalType)}</span>
                            <span className="text-xs text-muted-foreground">{periodLabel(venue.goalPeriod)}</span>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t('playtelecom:supervisor.noGoal', { defaultValue: 'Sin meta' })}
                          </span>
                        )}
                      </div>
                      {canManageGoals && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={() =>
                            venue.hasGoal && venue.goalSource === 'venue'
                              ? handleOpenGoalDialog(venue.id, venue.goalId, venue.goalAmount, venue.goalType, venue.goalPeriod)
                              : handleOpenGoalDialog(venue.id)
                          }
                        >
                          {venue.hasGoal && venue.goalSource === 'venue' ? <Pencil className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-4 text-muted-foreground">
                  <Store className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="text-sm">{t('playtelecom:tpvConfig.venueGoals.empty', { defaultValue: 'No hay tiendas registradas' })}</p>
                </div>
              )}
            </PorFuente>
          </GlassCard>

          {/* Goal Dialog */}
          <CreateStoreGoalDialog
            open={goalDialogOpen}
            onOpenChange={setGoalDialogOpen}
            stores={goalStoreOptions}
            selectedStoreId={selectedStoreForGoal}
            editGoalId={editGoalId}
            editGoalAmount={editGoalAmount}
            editGoalType={editGoalType}
            editGoalPeriod={editGoalPeriod}
          />
        </TabsContent>

        {/* TPV Tab */}
        <TabsContent value="tpv" className="space-y-6">
          <AvisoDeCarga query={tpvSettingsQuery} hayDatos={lecturaLista} />
          {settingsLoading ? (
            <div className="grid grid-cols-12 gap-6">
              <div className="col-span-12 xl:col-span-8 space-y-6">
                <GlassCard className="p-6">
                  <Skeleton className="h-5 w-48 mb-4" />
                  <div className="space-y-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="flex items-center justify-between">
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="h-5 w-9 rounded-full" />
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
              <div className="col-span-12 xl:col-span-4 hidden xl:flex justify-center">
                <Skeleton className="h-[500px] w-[280px] rounded-3xl" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-12 gap-6">
              <div className="col-span-12 xl:col-span-8 space-y-6">
                {lecturaLista && <ModuleToggles values={modules} onChange={handleModuleChange} />}

                {/* Attendance — Lateness config */}
                {lecturaLista && modules.attendanceTracking && (
                  <GlassCard className="p-5">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="p-2 rounded-xl bg-linear-to-br from-green-500/20 to-green-500/5">
                        <Clock className="w-4 h-4 text-green-600 dark:text-green-400" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold">{t('tpv:tpvSettings.attendanceSection')}</h3>
                        <p className="text-xs text-muted-foreground">{t('tpv:tpvSettings.expectedCheckInTimeDesc')}</p>
                      </div>
                    </div>
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <Label className="text-sm font-medium">{t('tpv:tpvSettings.expectedCheckInTime')}</Label>
                          <p className="text-xs text-muted-foreground mt-0.5">{t('tpv:tpvSettings.expectedCheckInTimeDesc')}</p>
                          {expectedCheckInTime === '' && (
                            <p className="text-[11px] text-amber-500/80 mt-1">
                              Heredado de organización. Deja vacío para mantener herencia.
                            </p>
                          )}
                        </div>
                        <Input
                          type="time"
                          value={expectedCheckInTime}
                          onChange={e => {
                            setExpectedCheckInTime(e.target.value)
                            setHasChanges(true)
                          }}
                          className="w-[130px]"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <Label className="text-sm font-medium">{t('tpv:tpvSettings.latenessThreshold')}</Label>
                          <p className="text-xs text-muted-foreground mt-0.5">{t('tpv:tpvSettings.latenessThresholdDesc')}</p>
                          {latenessThresholdStr === '' && <p className="text-[11px] text-amber-500/80 mt-1">Heredado de organización.</p>}
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={0}
                            max={120}
                            value={latenessThresholdStr}
                            onChange={e => {
                              setLatenessThresholdStr(e.target.value)
                              setHasChanges(true)
                            }}
                            placeholder="org"
                            className="w-[80px]"
                          />
                          <span className="text-sm text-muted-foreground">{t('tpv:tpvSettings.latenessMinutes')}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <Label className="text-sm font-medium">{t('tpv:tpvSettings.geofenceRadius')}</Label>
                          <p className="text-xs text-muted-foreground mt-0.5">{t('tpv:tpvSettings.geofenceRadiusDesc')}</p>
                          {geofenceRadiusStr === '' && <p className="text-[11px] text-amber-500/80 mt-1">Heredado de organización.</p>}
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={50}
                            max={5000}
                            step={50}
                            value={geofenceRadiusStr}
                            onChange={e => {
                              setGeofenceRadiusStr(e.target.value)
                              setHasChanges(true)
                            }}
                            placeholder="org"
                            className="w-[100px]"
                          />
                          <span className="text-sm text-muted-foreground">{t('tpv:tpvSettings.geofenceMeters')}</span>
                        </div>
                      </div>
                    </div>
                  </GlassCard>
                )}

                <TerminalManagement />
              </div>
              <div className="col-span-12 xl:col-span-4 hidden xl:flex">
                {lecturaLista && <PhonePreview modules={modules} className="sticky top-6" />}
              </div>
            </div>
          )}
        </TabsContent>

        {/* Categorias Tab */}
        <TabsContent value="categorias" className="space-y-6">
          <CategoryEditor />
        </TabsContent>

        {/* Mensajes Tab */}
        <TabsContent value="mensajes" className="space-y-6">
          <MessagesSection />
        </TabsContent>

        {/* Organizacional Tab — OWNER+ only */}
        {abreOrganizacional && (
          <TabsContent value="organizacional" className="space-y-6">
            <OrgCategoryConfigSection />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

export default TpvConfiguration
