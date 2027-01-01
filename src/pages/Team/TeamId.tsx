import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Mail,
  Calendar,
  DollarSign,
  ShoppingCart,
  Star,
  Edit3,
  UserMinus,
  Trash2,
  Eye,
  EyeOff,
  Download,
  KeyRound,
  Fingerprint,
  Building2,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useRoleConfig } from '@/hooks/use-role-config'
import { StaffRole } from '@/types'
import { useInvalidarConteosDePuesto } from '@/hooks/useRh'
import teamService, { type TeamMemberDetails } from '@/services/team.service'
import { canViewSuperadminInfo, getRoleBadgeColor } from '@/utils/role-permissions'
import { puedeTocarAMiembro } from '@/lib/permissions/roleHierarchy'
import { useTranslation } from 'react-i18next'
import { getIntlLocale } from '@/utils/i18n-locale'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import { useVenueDateTime } from '@/utils/datetime'
import { PermissionGate } from '@/components/PermissionGate'
import { useAccess } from '@/hooks/use-access'
import { useWhiteLabelConfig } from '@/hooks/useWhiteLabelConfig'
import { correoParaMostrar } from '@/utils/correoDeRelleno'
import { StaffDocuments } from './components/StaffDocuments'
import { WorkScheduleSection } from './components/WorkScheduleSection'
import { NivelDePagoSection } from './components/NivelDePagoSection'
import { PuestoYPagoTab } from './components/rh/PuestoYPagoTab'

// Se prende cuando la subida vaya por el servidor a un prefijo privado (opción B, 26-ago).
const STAFF_DOCUMENTS_ENABLED = true

import EditTeamMemberForm from './components/EditTeamMemberForm'
import TeamCommissionSection from './components/TeamCommissionSection'

// Ficha única (RH 1a, spec §6). La pestaña vive en el hash de la URL (ui-patterns: «URL Hash-Based Tabs»).
const TABS = ['summary', 'positionAndPay', 'attendance', 'receipts', 'documents'] as const
type TabValue = (typeof TABS)[number]
const tabDelHash = (hash: string): TabValue => {
  const h = hash.replace('#', '')
  return (TABS as readonly string[]).includes(h) ? (h as TabValue) : 'summary'
}

export default function TeamId() {
  const { venueId, venueSlug, isWhiteLabelMode, venue, fullBasePath } = useCurrentVenue()
  // Misma regla que oculta Pago al personal en el menú (módulo WHITE_LABEL_DASHBOARD): ahí todo /rh responde 403 (spec §5.3).
  const { isWhiteLabelEnabled } = useWhiteLabelConfig()
  const rhApagado = isWhiteLabelMode || isWhiteLabelEnabled
  const { can, role: miRol } = useAccess()
  const location = useLocation()
  const attendanceOn = venue?.settings?.attendanceEnabled
  const { memberId } = useParams<{ memberId: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { staffInfo } = useAuth()
  const queryClient = useQueryClient()
  // Dar de baja, borrar o editar (rol/activo) cambia las personas vigentes por puesto (chips de Personas y catálogo de Puestos).
  const refrescarConteosDePuesto = useInvalidarConteosDePuesto()
  const { t, i18n } = useTranslation('team')
  const { t: tCommon } = useTranslation()
  const { t: tRh } = useTranslation('rh')
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const { formatDate, venueTimezone } = useVenueDateTime()
  const { getDisplayName: getCustomRoleDisplayName } = useRoleConfig()

  const [activeTab, setActiveTab] = useState<TabValue>(() => tabDelHash(location.hash))
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [showRemoveDialog, setShowRemoveDialog] = useState(false)
  const [showHardDeleteDialog, setShowHardDeleteDialog] = useState(false)
  // La revisión que se veía al abrir el diálogo (null = cerrado): es la que se manda, aunque la ficha se recargue con otra.
  const [huellaPorQuitar, setHuellaPorQuitar] = useState<string | null>(null)
  // isPending de la mutación se actualiza tarde (TanStack agrupa los avisos): un doble clic rápido mandaría dos peticiones.
  const quitandoHuella = useRef(false)
  const [showPin, setShowPin] = useState(false)

  const isSuperadmin = staffInfo?.role === StaffRole.SUPERADMIN
  const locale = getIntlLocale(i18n.language)

  const memberKey = ['team-member', venueId, memberId]
  const memberQuery = useConVieja(
    useQuery({
      queryKey: memberKey,
      queryFn: leerConPlazoTotal(c => teamService.getTeamMember(venueId, memberId!, c)),
      enabled: !!memberId,
      retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
    }),
    memberKey,
  )
  const { data: memberDetails, isLoading } = memberQuery

  // Deactivation impact: only fetched while the remove dialog is open — it's a
  // one-shot warning, not something the screen needs on every load. A failure here
  // must never block the confirm button, but it does say it could not check: «sin avisos» sería afirmar que no hay impacto.
  const impactQuery = useQuery({
    queryKey: ['team-member-deactivation-impact', venueId, memberId],
    queryFn: () => teamService.getDeactivationImpact(venueId, memberId!),
    enabled: showRemoveDialog && !!memberId,
    retry: false,
  })
  const { data: deactivationImpact } = impactQuery
  const impactItemsInCustody = deactivationImpact?.serializedItemsInCustody ?? 0
  const impactPendingVerifications = deactivationImpact?.pendingSaleVerifications ?? 0
  const hasDeactivationImpact = impactItemsInCustody > 0 || impactPendingVerifications > 0

  useEffect(() => {
    if (memberDetails && memberId) {
      setCustomSegment(memberId, `${memberDetails.firstName} ${memberDetails.lastName}`)
    }
    return () => {
      if (memberId) clearCustomSegment(memberId)
    }
  }, [memberDetails, memberId, setCustomSegment, clearCustomSegment])

  // ── Mutations ──────────────────────────────────────────
  const removeTeamMemberMutation = useMutation({
    mutationFn: () => teamService.removeTeamMember(venueId, memberId!),
    onSuccess: () => {
      toast({
        title: t('toasts.memberRemovedTitle'),
        description: t('toasts.memberRemovedDesc', { firstName: memberDetails?.firstName || '', lastName: memberDetails?.lastName || '' }),
      })
      refrescarConteosDePuesto()
      navigate(-1)
    },
    onError: (error: any) => {
      toast({
        title: t('toasts.memberRemoveErrorTitle'),
        description: error.response?.data?.message || t('toasts.memberRemoveErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // Huella (hz:45c542ef:D1): se manda la revisión que se ve. El diálogo se queda abierto hasta la respuesta;
  // con un 503 o un error de red no se escribió nada: sigue abierto, con el error de siempre y el botón activo.
  const quitarHuellaMutation = useMutation({
    mutationFn: (revision: string) => teamService.quitarHuella(venueId, memberId!, revision),
    onSuccess: resultado => {
      setHuellaPorQuitar(null)
      if (resultado.quitada) {
        queryClient.setQueryData<TeamMemberDetails>(
          ['team-member', venueId, memberId],
          antes => antes && { ...antes, huellaDactilar: null },
        )
        toast({ title: t('detail.labels.huellaQuitada') })
      } else {
        toast({ title: t('detail.labels.huellaCambio') })
      }
      queryClient.invalidateQueries({ queryKey: ['team-member', venueId, memberId] })
    },
    onSettled: () => {
      quitandoHuella.current = false
    },
    onError: (error: any) => {
      toast({
        title: t('detail.labels.huellaErrorTitle'),
        description: error.response?.data?.message || t('detail.labels.huellaErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  const hardDeleteMutation = useMutation({
    mutationFn: () => teamService.hardDeleteTeamMember(venueId, memberId!),
    onSuccess: result => {
      toast({
        title: t('toasts.memberHardDeletedTitle'),
        description: t('toasts.memberHardDeletedDesc', {
          firstName: memberDetails?.firstName || '',
          lastName: memberDetails?.lastName || '',
          count: Object.values(result.deletedRecords).reduce((a: number, b: number) => a + b, 0),
        }),
      })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      refrescarConteosDePuesto()
      navigate(-1)
    },
    onError: (error: any) => {
      toast({
        title: t('toasts.memberHardDeleteErrorTitle'),
        description: error.response?.data?.message || t('toasts.memberHardDeleteErrorDesc'),
        variant: 'destructive',
      })
    },
  })

  // ── Helpers ────────────────────────────────────────────
  const formatCurrency = useCallback(
    (amount: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'MXN' }).format(amount),
    [locale],
  )

  const handleDownloadReport = useCallback(() => {
    if (!memberDetails) return
    const m = memberDetails
    const avgTicket = m.totalOrders > 0 ? (m.totalSales / m.totalOrders).toFixed(2) : '0'
    const rows = [
      ['Reporte de Miembro del Equipo'],
      ['Generado', new Date().toLocaleString(locale)],
      [],
      ['Información Personal'],
      ['Nombre', `${m.firstName} ${m.lastName}`],
      ['Email', correoParaMostrar(m.email, !!m.pin)],
      ['Rol', getCustomRoleDisplayName(m.role)],
      ['Estado', m.active ? 'Activo' : 'Inactivo'],
      ['PIN', m.pin ? 'Asignado' : 'No asignado'],
      ['Fecha de inicio', m.startDate ? formatDate(m.startDate) || 'N/A' : 'N/A'],
      [],
      ['Rendimiento (Histórico)'],
      ['Ventas Totales', `$${Number(m.totalSales).toFixed(2)}`],
      ['Órdenes Totales', String(m.totalOrders)],
      ['Propinas Totales', `$${Number(m.totalTips).toFixed(2)}`],
      ['Calificación Promedio', m.averageRating.toFixed(1)],
      ['Ticket Promedio', `$${avgTicket}`],
      [],
      ['Negocio'],
      ['Negocio', m.venue.organization.name],
      ['Sucursal', m.venue.name],
    ]

    const csv = rows.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `reporte-${m.firstName}-${m.lastName}-${hoyParaArchivo(venueTimezone)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }, [memberDetails, locale, formatDate, venueTimezone, getCustomRoleDisplayName])

  const handleGoBack = () => navigate(-1)
  const handleEditSuccess = () => {
    setShowEditDialog(false)
    queryClient.invalidateQueries({ queryKey: ['team-member', venueId, memberId] })
    queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
    refrescarConteosDePuesto()
  }

  // ── Loading / Error States ─────────────────────────────
  if (isLoading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-6">
          <div className="flex items-center gap-4">
            <div className="h-10 w-10 bg-muted rounded-full" />
            <div className="h-14 w-14 bg-muted rounded-full" />
            <div className="space-y-2 min-w-0">
              <div className="h-6 bg-muted rounded w-48 max-w-full" />
              <div className="h-4 bg-muted rounded w-72 max-w-full" />
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-24 bg-muted rounded-xl" />
            ))}
          </div>
          <div className="h-64 bg-muted rounded-xl" />
        </div>
      </div>
    )
  }

  if (detalleNoCargo(memberQuery)) {
    return (
      <div className="p-6">
        <AvisoDeCarga query={memberQuery} hayDatos={false} />
      </div>
    )
  }

  if (!memberDetails) {
    return (
      <div className="p-6 text-center py-24">
        <h1 className="text-xl font-semibold">{t('detail.errors.memberNotFoundTitle')}</h1>
        <p className="text-muted-foreground mt-2">{t('detail.errors.memberNotFoundDesc')}</p>
        <Button onClick={handleGoBack} className="mt-4">
          {t('detail.errors.backToTeam')}
        </Button>
      </div>
    )
  }

  if (memberDetails.role === StaffRole.SUPERADMIN && !canViewSuperadminInfo(staffInfo?.role)) {
    return (
      <div className="p-6 text-center py-24">
        <h1 className="text-xl font-semibold">{t('detail.errors.accessDeniedTitle')}</h1>
        <p className="text-muted-foreground mt-2">{t('detail.errors.accessDeniedDesc')}</p>
        <Button onClick={handleGoBack} className="mt-4">
          {t('detail.errors.backToTeam')}
        </Button>
      </div>
    )
  }

  // A alguien de rango mayor no se le ofrece editar, quitar ni quitarle la huella: el SERVIDOR lo rechaza (hz:4f44541a:D3).
  // Mi rango y el de la persona como los resuelve el SERVIDOR (dueña de la organización = DUEÑO; «Ver como» = el rol que se ve).
  const rangoDelMiembro = memberDetails.effectiveRole ?? memberDetails.role
  const tocable = puedeTocarAMiembro(miRol ?? staffInfo?.role, rangoDelMiembro)
  const canEdit = memberDetails.role !== StaffRole.SUPERADMIN && tocable
  // La dueña de la organización (aunque aquí tenga otro puesto) no se desactiva desde «Equipo», igual que en la lista (Codex r2 #5).
  const canRemove = rangoDelMiembro !== StaffRole.OWNER && rangoDelMiembro !== StaffRole.SUPERADMIN && tocable
  // El borrado permanente ya no es exclusivo de la plataforma: el dueno del negocio
  // tambien lo ejecuta. El backend aplica las mismas guardas (no borra a un
  // propietario ni al ultimo administrador).
  const canHardDelete = isSuperadmin || staffInfo?.role === StaffRole.OWNER
  const hasActivity = memberDetails.totalSales > 0 || memberDetails.totalOrders > 0
  const avgTicket = memberDetails.totalOrders > 0 ? memberDetails.totalSales / memberDetails.totalOrders : 0

  // Lo que ya vivía en la ficha se muda a «Puesto y pago» con su candado y su condición de marca blanca de siempre.
  const piezasDePago = (
    <>
      {/* Nivel de pago por servicio. Tras staffpay:read; la sección no se pinta si el módulo está apagado. Oculto en WL. */}
      {venueId && memberDetails.staffId && !isWhiteLabelMode && (
        <PermissionGate permission="staffpay:read">
          <NivelDePagoSection staffId={memberDetails.staffId} staffName={`${memberDetails.firstName} ${memberDetails.lastName}`.trim()} />
        </PermissionGate>
      )}
      {/* La que antes era la pestaña «Comisiones». */}
      <PermissionGate permission="commissions:read">
        <TeamCommissionSection staffId={memberDetails.staffId} />
      </PermissionGate>
    </>
  )
  // Una pestaña sin nada que mostrar no se ofrece (mismas condiciones que su contenido).
  const pestanas = (
    [
      { value: 'summary', visible: true },
      { value: 'positionAndPay', visible: !rhApagado || can('commissions:read') || (!isWhiteLabelMode && can('staffpay:read')) },
      {
        value: 'attendance',
        visible: !!venueId && !!memberDetails.id && !isWhiteLabelMode && (attendanceOn ?? true) && can('attendance:read'),
      },
      // Pago al personal no existe en marca blanca (el menú lo oculta con la misma regla).
      { value: 'receipts', visible: !rhApagado && can('staffpay:read') },
      {
        value: 'documents',
        visible:
          STAFF_DOCUMENTS_ENABLED &&
          !!venueId &&
          !!venueSlug &&
          !!memberDetails.staffId &&
          !isWhiteLabelMode &&
          can('staff-documents:read'),
      },
    ] as Array<{ value: TabValue; visible: boolean }>
  ).filter(p => p.visible)
  const tabActiva: TabValue = pestanas.some(p => p.value === activeTab) ? activeTab : 'summary'
  const cambiarTab = (v: TabValue) => {
    setActiveTab(v)
    navigate(`${location.pathname}${location.search}#${v}`, { replace: true })
  }

  return (
    <div className="p-6">
      <AvisoDeCarga query={memberQuery} hayDatos />
      {/* ─── Header ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
        <div className="flex items-center gap-4 min-w-0">
          <Button variant="ghost" size="icon" onClick={handleGoBack} className="cursor-pointer shrink-0">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-primary-foreground font-bold text-lg shrink-0">
            {memberDetails.firstName[0]}
            {memberDetails.lastName[0]}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold">
                {memberDetails.firstName} {memberDetails.lastName}
              </h1>
              <Badge variant="soft" className={getRoleBadgeColor(memberDetails.role, staffInfo?.role)}>
                {getCustomRoleDisplayName(memberDetails.role)}
              </Badge>
              <Badge variant={memberDetails.active ? 'default' : 'secondary'}>
                {memberDetails.active ? t('status.active') : t('status.inactive')}
              </Badge>
            </div>
            <div className="flex items-center gap-4 mt-1.5 text-sm text-muted-foreground flex-wrap">
              <span className="flex items-center gap-1.5 [overflow-wrap:anywhere]">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                {correoParaMostrar(memberDetails.email, !!memberDetails.pin)}
              </span>
              <span className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {t('detail.labels.memberSince', { defaultValue: 'Desde' })}{' '}
                {memberDetails.startDate ? formatDate(memberDetails.startDate) || tCommon('common.na') : tCommon('common.na')}
              </span>
              <span className="flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5" />
                {memberDetails.pin ? (
                  <span className="flex items-center gap-1">
                    <span className="font-mono text-xs">{isSuperadmin && showPin ? memberDetails.pin : '••••'}</span>
                    {isSuperadmin && (
                      <button
                        onClick={() => setShowPin(!showPin)}
                        className="p-0.5 rounded hover:bg-muted transition-colors cursor-pointer"
                      >
                        {showPin ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </button>
                    )}
                  </span>
                ) : (
                  <span className="text-orange-500">{t('detail.labels.pinNotAssigned', { defaultValue: 'Sin PIN' })}</span>
                )}
              </span>
              <span className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" />
                {memberDetails.venue.organization.name} &middot; {memberDetails.venue.name}
              </span>
            </div>
            {memberDetails.huellaDactilar && (
              <div className="flex items-center gap-2 mt-1.5 text-sm text-muted-foreground flex-wrap">
                <Fingerprint className="h-3.5 w-3.5" />
                <span className="font-medium text-foreground">{t('detail.labels.huella')}</span>
                <span>
                  {memberDetails.huellaDactilar.registradaPorNombre
                    ? t('detail.labels.huellaRegistrada', {
                        fecha: formatDate(memberDetails.huellaDactilar.registradaAt),
                        quien: memberDetails.huellaDactilar.registradaPorNombre,
                      })
                    : t('detail.labels.huellaRegistradaSinNombre', { fecha: formatDate(memberDetails.huellaDactilar.registradaAt) })}
                </span>
                <PermissionGate permission="teams:update">
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setHuellaPorQuitar(memberDetails.huellaDactilar!.revision)}
                      className="h-6 px-2 text-xs cursor-pointer"
                    >
                      {t('detail.labels.huellaQuitar')}
                    </Button>
                  )}
                </PermissionGate>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleDownloadReport} className="cursor-pointer">
            <Download className="h-4 w-4 mr-2" />
            {t('actions.download', { defaultValue: 'Descargar' })}
          </Button>
          <PermissionGate permission="teams:update">
            {canEdit && (
              <Button
                id="member-edit-button"
                variant="outline"
                size="sm"
                onClick={() => setShowEditDialog(true)}
                className="cursor-pointer"
              >
                <Edit3 className="h-4 w-4 mr-2" />
                {t('actions.edit')}
              </Button>
            )}
          </PermissionGate>
          <PermissionGate permission="teams:delete">
            {canRemove && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowRemoveDialog(true)}
                className="text-amber-600 hover:text-amber-700 dark:text-amber-500 dark:hover:text-amber-400 cursor-pointer"
              >
                <UserMinus className="h-4 w-4 mr-2" />
                {t('actions.deactivate')}
              </Button>
            )}
          </PermissionGate>
          {canHardDelete && canRemove && (
            <Button variant="destructive" size="sm" onClick={() => setShowHardDeleteDialog(true)} className="cursor-pointer">
              <Trash2 className="h-4 w-4 mr-2" />
              {t('actions.hardDelete')}
            </Button>
          )}
        </div>
      </div>

      {/* ─── KPI Cards ──────────────────────────────────── */}
      {/* @container: el icono va arriba o al lado según el ancho de LA TARJETA, no el de la ventana (con el menú lateral abierto una ventana ancha da tarjetas angostas); la cifra encoge con la tarjeta (13cqw, de 16 a 24 px) para que 7 dígitos quepan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Card>
          <CardContent className="@container p-4 sm:p-5">
            <div className="flex flex-col-reverse items-start gap-2 @[12rem]:flex-row @[12rem]:items-center @[12rem]:justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t('detail.kpis.totalSales')}</p>
                <p className="text-[length:clamp(1rem,13cqw,1.5rem)] font-bold mt-1">{formatCurrency(memberDetails.totalSales)}</p>
              </div>
              <div className="h-10 w-10 shrink-0 rounded-xl bg-green-500/10 flex items-center justify-center">
                <DollarSign className="h-5 w-5 text-green-500" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="@container p-4 sm:p-5">
            <div className="flex flex-col-reverse items-start gap-2 @[12rem]:flex-row @[12rem]:items-center @[12rem]:justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t('detail.kpis.totalOrders')}</p>
                <p className="text-[length:clamp(1rem,13cqw,1.5rem)] font-bold mt-1">
                  {Number(memberDetails.totalOrders).toLocaleString(locale)}
                </p>
              </div>
              <div className="h-10 w-10 shrink-0 rounded-xl bg-blue-500/10 flex items-center justify-center">
                <ShoppingCart className="h-5 w-5 text-blue-500" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="@container p-4 sm:p-5">
            <div className="flex flex-col-reverse items-start gap-2 @[12rem]:flex-row @[12rem]:items-center @[12rem]:justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t('detail.kpis.totalTips', { defaultValue: 'Propinas' })}</p>
                <p className="text-[length:clamp(1rem,13cqw,1.5rem)] font-bold mt-1">{formatCurrency(memberDetails.totalTips)}</p>
              </div>
              <div className="h-10 w-10 shrink-0 rounded-xl bg-purple-500/10 flex items-center justify-center">
                <TrendingUp className="h-5 w-5 text-purple-500" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="@container p-4 sm:p-5">
            <div className="flex flex-col-reverse items-start gap-2 @[12rem]:flex-row @[12rem]:items-center @[12rem]:justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{t('detail.kpis.avgRating')}</p>
                <p className="text-[length:clamp(1rem,13cqw,1.5rem)] font-bold mt-1">
                  {memberDetails.averageRating > 0 ? memberDetails.averageRating.toFixed(1) : '—'}
                </p>
              </div>
              <div className="h-10 w-10 shrink-0 rounded-xl bg-yellow-500/10 flex items-center justify-center">
                <Star className="h-5 w-5 text-yellow-500" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ─── Tabs ───────────────────────────────────────── */}
      <Tabs value={tabActiva} onValueChange={v => cambiarTab(v as TabValue)}>
        <div className="border-b border-border mb-6 overflow-x-auto">
          <nav role="tablist" className="flex items-center gap-6">
            {pestanas.map(p => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={tabActiva === p.value}
                onClick={() => cambiarTab(p.value)}
                className={`relative inline-flex min-h-11 items-end pb-3 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  tabActiva === p.value ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
                data-tour={`member-tab-${p.value}`}
              >
                {tRh(`profile.tabs.${p.value}`)}
                {tabActiva === p.value && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
              </button>
            ))}
          </nav>
        </div>

        {/* ─── Resumen (el rendimiento de siempre) ────── */}
        <TabsContent value="summary">
          {hasActivity ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('detail.performance.title', { defaultValue: 'Métricas de Rendimiento' })}</CardTitle>
                  <CardDescription>{t('detail.performance.desc', { defaultValue: 'Resumen histórico de actividad' })}</CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="divide-y divide-border/50">
                    <div className="flex justify-between items-center py-3">
                      <span className="text-sm text-muted-foreground">
                        {t('detail.performance.avgPerOrder', { defaultValue: 'Ticket promedio' })}
                      </span>
                      <span className="font-semibold tabular-nums">{formatCurrency(avgTicket)}</span>
                    </div>
                    <div className="flex justify-between items-center py-3">
                      <span className="text-sm text-muted-foreground">
                        {t('detail.performance.totalTips', { defaultValue: 'Propinas totales' })}
                      </span>
                      <span className="font-semibold tabular-nums">{formatCurrency(memberDetails.totalTips)}</span>
                    </div>
                    <div className="flex justify-between items-center py-3">
                      <span className="text-sm text-muted-foreground">
                        {t('detail.performance.tipsRate', { defaultValue: 'Tasa de propina' })}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {memberDetails.totalSales > 0 ? `${((memberDetails.totalTips / memberDetails.totalSales) * 100).toFixed(1)}%` : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-3">
                      <span className="text-sm text-muted-foreground">
                        {t('detail.performance.avgRating', { defaultValue: 'Calificación promedio' })}
                      </span>
                      <span className="font-semibold flex items-center gap-1">
                        {memberDetails.averageRating > 0 ? (
                          <>
                            <Star className="h-4 w-4 text-yellow-500 fill-yellow-500" />
                            {memberDetails.averageRating.toFixed(1)}
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-3">
                      <span className="text-sm text-muted-foreground">
                        {t('detail.performance.activeDays', { defaultValue: 'Días en equipo' })}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {(() => {
                          const d = new Date(memberDetails.startDate)
                          if (isNaN(d.getTime())) return tCommon('common.na')
                          const days = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24))
                          return days.toLocaleString(locale)
                        })()}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('detail.insights.title', { defaultValue: 'Resumen Rápido' })}</CardTitle>
                  <CardDescription>{t('detail.insights.desc', { defaultValue: 'Datos clave de un vistazo' })}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-5">
                    {/* Visual stat bars */}
                    <div>
                      <div className="flex justify-between text-sm mb-1.5">
                        <span className="text-muted-foreground">{t('detail.kpis.totalSales')}</span>
                        <span className="font-medium">{formatCurrency(memberDetails.totalSales)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: '100%' }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-sm mb-1.5">
                        <span className="text-muted-foreground">{t('detail.kpis.totalTips', { defaultValue: 'Propinas' })}</span>
                        <span className="font-medium">{formatCurrency(memberDetails.totalTips)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-purple-500 transition-all"
                          style={{
                            width:
                              memberDetails.totalSales > 0
                                ? `${Math.min((memberDetails.totalTips / memberDetails.totalSales) * 100, 100)}%`
                                : '0%',
                          }}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {memberDetails.totalSales > 0
                          ? `${((memberDetails.totalTips / memberDetails.totalSales) * 100).toFixed(1)}% ${t('detail.insights.ofSales', { defaultValue: 'de las ventas' })}`
                          : ''}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-4 pt-2 mt-2 border-t border-border/50">
                      <div className="text-center p-3 rounded-xl bg-muted/50">
                        <p className="text-2xl font-bold">{Number(memberDetails.totalOrders).toLocaleString(locale)}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{t('detail.kpis.totalOrders')}</p>
                      </div>
                      <div className="text-center p-3 rounded-xl bg-muted/50">
                        <p className="text-2xl font-bold">{formatCurrency(avgTicket)}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {t('detail.performance.avgPerOrder', { defaultValue: 'Ticket promedio' })}
                        </p>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card>
              <CardContent className="py-16 text-center">
                <ShoppingCart className="h-12 w-12 text-muted-foreground/40 mx-auto mb-4" />
                <h3 className="font-semibold text-lg">{t('detail.emptyState.title', { defaultValue: 'Sin actividad registrada' })}</h3>
                <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                  {t('detail.emptyState.desc', {
                    defaultValue:
                      'Este miembro aún no ha registrado ventas u órdenes. Los datos aparecerán aquí una vez que comience a operar.',
                  })}
                </p>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ─── Puesto y pago: puestos, relación y pago en vivo (fuera de marca blanca) + nivel y comisiones de siempre ─── */}
        <TabsContent value="positionAndPay">
          {rhApagado ? (
            <div className="space-y-6">{piezasDePago}</div>
          ) : (
            <PuestoYPagoTab
              staffId={memberDetails.staffId}
              vigentes={memberDetails.currentAssignments ?? []}
              lectura={memberQuery}
              sede={memberDetails.venue.name}
              rolActual={memberDetails.role}
              onCambiarRol={canEdit && can('teams:update') ? () => setShowEditDialog(true) : undefined}
            >
              {piezasDePago}
            </PuestoYPagoTab>
          )}
        </TabsContent>

        {/* Cuadrante laboral (fase 2). Opcional siempre; nunca en el alta. Oculto en WL y si el
            negocio apagó asistencia. */}
        <TabsContent value="attendance">
          {venueId && memberDetails.id && !isWhiteLabelMode && (attendanceOn ?? true) && (
            <PermissionGate permission="attendance:read">
              <WorkScheduleSection venueId={venueId} staffVenueId={memberDetails.id} />
            </PermissionGate>
          )}
        </TabsContent>

        {/* Recibos: hoy viven en Pago al personal › Periodos (esa página no preselecciona persona). El recibo unificado es 1b. */}
        <TabsContent value="receipts">
          <PermissionGate permission="staffpay:read">
            <Card className="border-input">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
                <p className="text-sm text-muted-foreground">{tRh('profile.receiptsText')}</p>
                <Button asChild variant="outline" className="h-11 cursor-pointer">
                  <Link to={`${fullBasePath}/servicio-pago#periodos`}>{tRh('profile.receiptsLink')}</Link>
                </Button>
              </CardContent>
            </Card>
          </PermissionGate>
        </TabsContent>

        {/* Expediente. Vive tras `staff-documents:read`: un gerente ve al equipo pero NO esto.
            En white-label NO: PT no usa expediente y el detalle de miembro es compartido.
            Sube por el SERVIDOR a un prefijo privado; se abre con URL firmada que caduca. */}
        <TabsContent value="documents">
          {STAFF_DOCUMENTS_ENABLED && venueId && venueSlug && memberDetails.staffId && !isWhiteLabelMode && (
            <PermissionGate permission="staff-documents:read">
              <StaffDocuments venueId={venueId} staffId={memberDetails.staffId} />
            </PermissionGate>
          )}
        </TabsContent>
      </Tabs>

      {/* ─── Edit Dialog ───────────────────────────────── */}
      {showEditDialog && (
        <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
          <DialogContent
            className="max-w-md"
            onCloseAutoFocus={e => {
              e.preventDefault()
              ;(document.getElementById('member-edit-button') as HTMLButtonElement | null)?.focus()
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('dialogs.editMemberTitle')}</DialogTitle>
              <DialogDescription>
                {t('dialogs.editMemberDesc', { firstName: memberDetails.firstName, lastName: memberDetails.lastName })}
              </DialogDescription>
            </DialogHeader>
            <EditTeamMemberForm venueId={venueId} teamMember={memberDetails} onSuccess={handleEditSuccess} />
          </DialogContent>
        </Dialog>
      )}

      {/* ─── Remove Dialog ─────────────────────────────── */}
      {showRemoveDialog && (
        <AlertDialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('dialogs.removeTitle')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('dialogs.removeDesc', { firstName: memberDetails.firstName, lastName: memberDetails.lastName })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AvisoDeCarga query={impactQuery} hayDatos={deactivationImpact !== undefined} />
            {hasDeactivationImpact && (
              <div className="flex items-start gap-3 rounded-lg border border-warning-border bg-warning-muted p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning-foreground" />
                <div className="space-y-1 text-warning-foreground">
                  <p className="font-medium">{t('dialogs.removeImpactTitle')}</p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {impactItemsInCustody > 0 && <li>{t('dialogs.removeImpactItems', { count: impactItemsInCustody })}</li>}
                    {impactPendingVerifications > 0 && (
                      <li>{t('dialogs.removeImpactVerifications', { count: impactPendingVerifications })}</li>
                    )}
                  </ul>
                  <p>{t('dialogs.removeImpactConsequence')}</p>
                </div>
              </div>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>{t('dialogs.removeCancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  removeTeamMemberMutation.mutate()
                  setShowRemoveDialog(false)
                }}
                disabled={removeTeamMemberMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700"
              >
                {removeTeamMemberMutation.isPending ? t('dialogs.deactivating') : t('dialogs.deactivateConfirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* ─── Quitar huella ─────────────────────────────── */}
      {huellaPorQuitar !== null && (
        <AlertDialog open onOpenChange={abierto => !abierto && !quitarHuellaMutation.isPending && setHuellaPorQuitar(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('detail.labels.huella')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('detail.labels.huellaQuitarConfirmar', { nombre: `${memberDetails.firstName} ${memberDetails.lastName}` })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={quitarHuellaMutation.isPending}>{t('dialogs.removeCancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={e => {
                  e.preventDefault() // el diálogo se cierra con la respuesta, no al tocar
                  if (quitandoHuella.current) return
                  quitandoHuella.current = true
                  quitarHuellaMutation.mutate(huellaPorQuitar)
                }}
                disabled={quitarHuellaMutation.isPending}
                className="bg-amber-600 hover:bg-amber-700"
              >
                {quitarHuellaMutation.isPending ? t('detail.labels.huellaQuitando') : t('detail.labels.huellaQuitar')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* ─── Hard Delete Dialog ────────────────────────── */}
      {showHardDeleteDialog && (
        <AlertDialog open={showHardDeleteDialog} onOpenChange={setShowHardDeleteDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-destructive">{t('dialogs.hardDeleteTitle')}</AlertDialogTitle>
              <AlertDialogDescription className="space-y-2">
                <span className="block">
                  {t('dialogs.hardDeleteDesc', { firstName: memberDetails.firstName, lastName: memberDetails.lastName })}
                </span>
                <span className="block font-semibold text-destructive">{t('dialogs.hardDeleteWarning')}</span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('dialogs.removeCancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  hardDeleteMutation.mutate()
                  setShowHardDeleteDialog(false)
                }}
                disabled={hardDeleteMutation.isPending}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {hardDeleteMutation.isPending ? t('dialogs.hardDeleting') : t('dialogs.hardDeleteConfirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}
