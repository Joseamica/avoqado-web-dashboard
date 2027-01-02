/**
 * OrganizationTeam - Organization-level team management with CRUD
 *
 * Layout:
 * - Header: Page title + member count + invite button
 * - Filters: Stripe-style FilterPill bar (Sucursal, Rol)
 * - Body: Full-width DataTable with pagination + search
 * - Detail: FullScreenModal for editing per-venue role/status
 *
 * Access: OWNER+ only (guarded by OwnerProtectedRoute in router)
 */

import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { type ColumnDef } from '@tanstack/react-table'
import { getOrganizationTeam, type OrganizationTeamMember } from '@/services/organization.service'
import {
  getOrgTeamMemberActivity,
  resetOrgTeamMemberPassword,
  updateOrgTeamMemberEmployeeCode,
  updateOrgTeamMemberRole,
} from '@/services/organizationConfig.service'
import { getTeam, adminResetPassword, getStaffActivityLog, type TeamMember as StoresTeamMember } from '@/services/storesAnalysis.service'
import { teamService } from '@/services/team.service'
import { Input } from '@/components/ui/input'
import { useIsOrgWhiteLabel } from '@/hooks/useIsOrgWhiteLabel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { GlassCard } from '@/components/ui/glass-card'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import DataTable from '@/components/data-table'
import { FilterPill, FilterPillBar, CheckboxFilterContent } from '@/components/filters'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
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
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useGuardandoFicha } from '@/hooks/useGuardandoFicha'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import InviteTeamMemberDialog from '@/pages/Team/components/InviteTeamMemberDialog'
import { AuditLogTerminal, type AuditLogEntry } from '@/pages/playtelecom/Users/components/AuditLogTerminal'
import { Users, Store, X, Search, UserPlus, Mail, Phone, KeyRound, UserCheck, UserCog, Ban, ShieldAlert } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useVenueDateTime } from '@/utils/datetime'
import { useRoleConfig } from '@/hooks/use-role-config'
import { getRoleBadgeColor } from '@/utils/role-permissions'
import { useToast } from '@/hooks/use-toast'
import { StaffRole } from '@/types'
import { canModifyRole, getModifiableRoles } from '@/lib/permissions/roleHierarchy'
import { esPropietarioDelNegocio, isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { cn, includesNormalized } from '@/lib/utils'
import { correoParaMostrar, esCorreoDeRelleno } from '@/utils/correoDeRelleno'

/** Max venue badges visible in the table before showing "+N" */
const MAX_VISIBLE_VENUES = 2

/** Lo que se le puede dejar a quien deja de ser Propietario del negocio. */
const ROLES_AL_BAJAR = getModifiableRoles(StaffRole.OWNER).filter(r => r !== StaffRole.OWNER)

/** Map backend action codes -> AuditLogTerminal action types */
const ACTION_TYPE_MAP: Record<string, AuditLogEntry['action']> = {
  ROLE_CHANGED: 'role_change',
  ROLE_UPDATED: 'role_change',
  USER_ACTIVATED: 'login',
  USER_DEACTIVATED: 'logout',
  PASSWORD_RESET: 'password_reset',
  VENUE_ASSIGNED: 'store_assignment',
  VENUE_REMOVED: 'store_assignment',
  MASTER_LOGIN_SUCCESS: 'login',
  MASTER_LOGIN_FAILED: 'warning',
}

const ACTION_MESSAGE_BUILDERS: Record<string, (data: Record<string, unknown> | null, by: string) => string> = {
  ROLE_CHANGED: (data, by) => `Rol cambiado de ${data?.oldRole || '?'} a ${data?.newRole || '?'} por ${by}`,
  ROLE_UPDATED: (data, by) => `Rol cambiado a ${data?.newRole || '?'} en todo el negocio por ${by}`,
  USER_ACTIVATED: (_data, by) => `Usuario activado por ${by}`,
  USER_DEACTIVATED: (_data, by) => `Usuario desactivado por ${by}`,
  PASSWORD_RESET: (_data, by) => `Contraseña restablecida por ${by}`,
  VENUE_ASSIGNED: (data, by) => `Asignado a ${data?.venueName || 'sucursal'} por ${by}`,
  VENUE_REMOVED: (data, by) => `Removido de ${data?.venueName || 'sucursal'} por ${by}`,
  MASTER_LOGIN_SUCCESS: (_data, by) => `Inicio de sesión master por ${by}`,
  MASTER_LOGIN_FAILED: (_data, by) => `Intento de login master fallido por ${by}`,
}

/** Row type for the DataTable */
interface TeamRow {
  id: string
  name: string
  email: string
  phone: string | null
  venues: OrganizationTeamMember['venues']
  createdAt: string
  employeeCode: string | null
  esPropietario: boolean
}

const OrganizationTeam: React.FC = () => {
  const { t, i18n } = useTranslation(['organization', 'common', 'team'])
  const { orgId } = useParams<{ orgId: string }>()
  const { allVenues, activeVenue, staffInfo, user } = useAuth()
  const { formatDate } = useVenueDateTime()
  const { getDisplayName } = useRoleConfig()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // Surface the org-specific employee code field only on white-label orgs.
  const isWhiteLabelOrg = useIsOrgWhiteLabel(orgId)
  // De dónde salen el enlace de contraseña y la actividad de la ficha (hz:720bed89:D1). Las rutas de la organización sirven sin
  // white-label pero son del dueño de la organización (o soporte); un dueño de una sola sucursal conserva las de white-label si
  // su organización lo tiene. Sin ninguna, no se ofrece el botón ni se pinta una actividad vacía (antes: 403 y «sin actividad»).
  const fuenteDeLaFicha: 'org' | 'wl' | null = isOrganizationOwner(user, orgId) ? 'org' : isWhiteLabelOrg ? 'wl' : null

  // Context venue for venue-scoped API calls — MUST belong to the organization
  // in the URL, otherwise invitations end up assigned to another org (production
  // bug: user at /organizations/A/team ended up inviting staff to org B because
  // their activeVenue belonged to B).
  const contextVenueId = useMemo(() => {
    const orgVenues = allVenues.filter(v => v.organizationId === orgId)
    // Prefer activeVenue if it belongs to THIS org; otherwise take the first
    // venue in this org the user has access to.
    if (activeVenue && orgVenues.some(v => v.id === activeVenue.id)) {
      return activeVenue.id
    }
    return orgVenues[0]?.id
  }, [allVenues, activeVenue, orgId])

  // Stripe-style filter state
  const [venueFilter, setVenueFilter] = useState<string[]>([])
  const [roleFilter, setRoleFilter] = useState<string[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  // Detail modal state
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)

  // Invite modal state
  const [showInviteDialog, setShowInviteDialog] = useState(false)

  // Reset password dialog

  // Employee-code editor (white-label only)
  const [editEmployeeCode, setEditEmployeeCode] = useState('')

  // ---------- Queries ----------

  const listQuery = useQuery({
    queryKey: ['organization', 'team', orgId],
    queryFn: () => getOrganizationTeam(orgId!),
    enabled: !!orgId,
  })
  const { data: orgTeam, isLoading } = listQuery
  const guardandoId = useGuardandoFicha(['organization', 'team', orgId])

  // Respaldo para un SERVIDOR que todavía no manda staffVenueId/active en el equipo de la org. Sólo en white-label: sin el
  // módulo esta ruta contesta 403 (hz:279511ec:D1).
  const { data: storesTeamData } = useQuery({
    queryKey: ['stores-analysis', contextVenueId, 'team'],
    queryFn: () => getTeam(contextVenueId!),
    enabled: !!contextVenueId && isWhiteLabelOrg,
  })
  const storesTeam = storesTeamData?.team

  // Activity log for selected member
  const {
    data: rawActivityLog = [],
    isError: actividadFallo,
    isPending: actividadCargando,
  } = useQuery({
    queryKey: ['team-member-activity', fuenteDeLaFicha, fuenteDeLaFicha === 'org' ? orgId : contextVenueId, selectedMemberId],
    queryFn: () =>
      fuenteDeLaFicha === 'org'
        ? getOrgTeamMemberActivity(orgId!, selectedMemberId!)
        : getStaffActivityLog(contextVenueId!, selectedMemberId!),
    enabled: !!selectedMemberId && (fuenteDeLaFicha === 'org' ? !!orgId : fuenteDeLaFicha === 'wl' && !!contextVenueId),
  })

  // ---------- Mutations ----------

  const updateRoleMutation = useMutation({
    mutationFn: ({ venueId, staffVenueId, role }: { venueId: string; staffVenueId: string; role: StaffRole }) =>
      teamService.updateTeamMember(venueId, staffVenueId, { role }),
    onSuccess: () => {
      toast({ title: t('organization:team.roleUpdated', { defaultValue: 'Rol actualizado' }) })
      queryClient.invalidateQueries({ queryKey: ['organization', 'team', orgId] })
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', contextVenueId, 'team'] })
      queryClient.invalidateQueries({ queryKey: ['team-member-activity'] })
    },
    onError: (error: any) => {
      toast({
        title: error?.response?.data?.message || t('organization:team.roleUpdateError', { defaultValue: 'Error al actualizar rol' }),
        variant: 'destructive',
      })
    },
  })

  // Quitarle el rol a otra dueña del negocio (hz:4ee4657b:D1): va por la ruta de TODO el negocio, que cambia su registro y sus sucursales
  // juntos. Por sucursal el SERVIDOR no lo deja. Repetirla deja lo mismo.
  const releerAlEquipo = () =>
    [['organization', 'team', orgId], ['org-config', orgId, 'team'], ['team-member-activity'], ['team-members'], ['team-member']].forEach(
      queryKey => void queryClient.invalidateQueries({ queryKey }),
    )
  const cambiarRolMutation = useMutation({
    mutationFn: ({ staffId, role }: { staffId: string; role: string }) => updateOrgTeamMemberRole(orgId!, staffId, role),
    onSuccess: () => {
      toast({ title: t('organization:team.roleUpdated', { defaultValue: 'Rol actualizado' }) })
      releerAlEquipo()
    },
    onError: (error: any) => {
      const enDuda = esRespuestaDudosa(error)
      toast({
        title: enDuda
          ? t('organization:team.roleUnknown', {
              defaultValue: 'No se supo si se guardó. Revisa su rol y, si sigue igual, vuelve a intentarlo.',
            })
          : error?.response?.data?.message || t('organization:team.roleUpdateError', { defaultValue: 'Error al actualizar rol' }),
        variant: 'destructive',
      })
      if (enDuda) {
        setRolNuevo(null)
        releerAlEquipo()
      }
    },
  })

  const updateStatusMutation = useMutation({
    mutationFn: ({ venueId, staffVenueId, active }: { venueId: string; staffVenueId: string; active: boolean }) =>
      teamService.updateTeamMember(venueId, staffVenueId, { active }),
    onSuccess: (_data, variables) => {
      toast({
        title: variables.active
          ? t('organization:team.userActivated', { defaultValue: 'Usuario activado' })
          : t('organization:team.userDeactivated', { defaultValue: 'Usuario desactivado' }),
      })
      queryClient.invalidateQueries({ queryKey: ['team-member-activity'] })
      queryClient.invalidateQueries({ queryKey: ['organization', 'team', orgId] })
      queryClient.invalidateQueries({ queryKey: ['stores-analysis', contextVenueId, 'team'] })
    },
    onError: (error: any) => {
      toast({
        title: error?.response?.data?.message || t('organization:team.statusUpdateError', { defaultValue: 'Error al cambiar estado' }),
        variant: 'destructive',
      })
    },
  })

  const resetPasswordMutation = useMutation({
    mutationFn: (userId: string) =>
      fuenteDeLaFicha === 'org' ? resetOrgTeamMemberPassword(orgId!, userId) : adminResetPassword(contextVenueId!, userId),
    // Decisión B (24-sep): ya no hay contraseña temporal; al empleado le llega un enlace a SU correo.
    onSuccess: data => {
      toast({
        title: t('organization:team.resetLinkSent', { defaultValue: 'Enlace enviado' }),
        description: data.message,
      })
      // El SERVIDOR anota el envío: la actividad abierta se vuelve a pedir (Codex D1 r1 #4).
      queryClient.invalidateQueries({ queryKey: ['team-member-activity'] })
    },
    onError: (error: any) => {
      toast({
        title: t('organization:team.resetPasswordError', { defaultValue: 'Error al restablecer contraseña' }),
        description: error?.response?.data?.message,
        variant: 'destructive',
      })
    },
  })

  const updateEmployeeCodeMutation = useMutation({
    mutationKey: ['organization', 'team', orgId],
    mutationFn: ({ staffId, employeeCode }: { staffId: string; employeeCode: string | null }) =>
      updateOrgTeamMemberEmployeeCode(orgId!, staffId, employeeCode),
    onSuccess: () => {
      toast({ title: t('organization:team.employeeCodeUpdated', { defaultValue: 'ID actualizado' }) })
      queryClient.invalidateQueries({ queryKey: ['team-member-activity'] })
      // Sigue «guardando» hasta releerlo: la lectura repone el campo y borraría lo que se escriba en medio.
      return queryClient.invalidateQueries({ queryKey: ['organization', 'team', orgId] })
    },
    onError: (error: any) => {
      toast({
        title: error?.response?.data?.message || t('organization:team.employeeCodeUpdateError', { defaultValue: 'Error al actualizar ID' }),
        variant: 'destructive',
      })
    },
  })

  // ---------- Data Mapping ----------

  const rows: TeamRow[] = useMemo(
    () =>
      (orgTeam || []).map(member => ({
        id: member.id,
        name: `${member.firstName} ${member.lastName}`.trim(),
        email: member.email,
        phone: member.phone,
        venues: member.venues,
        createdAt: member.createdAt,
        employeeCode: member.employeeCode,
        esPropietario: esPropietarioDelNegocio(member),
      })),
    [orgTeam],
  )

  // Lookup: staffId → storesAnalysis member (has staffVenueId)
  const storesTeamMap = useMemo(() => {
    if (!storesTeam) return new Map<string, StoresTeamMember>()
    return new Map(storesTeam.map(m => [m.id, m]))
  }, [storesTeam])

  const nombreDeAccion = useCallback((a: string) => t(`organization:activityLog.actions.${a}`, { defaultValue: a }), [t])
  const auditLogEntries: AuditLogEntry[] = useMemo(
    () =>
      rawActivityLog.map(log => ({
        id: log.id,
        timestamp: log.createdAt,
        action: ACTION_TYPE_MAP[log.action] || 'warning',
        // Ni «CASHIER» ni «STAFF_LOGIN»: el nombre del rol y el de la acción, como en el Registro de Actividad.
        message: (ACTION_MESSAGE_BUILDERS[log.action] || ((_d, by) => `${nombreDeAccion(log.action)} por ${by}`))(
          log.data && {
            ...log.data,
            oldRole: log.data.oldRole && getDisplayName(log.data.oldRole as StaffRole),
            newRole: log.data.newRole && getDisplayName(log.data.newRole as StaffRole),
          },
          log.performedBy,
        ),
      })),
    [rawActivityLog, nombreDeAccion, getDisplayName],
  )

  // ---------- Selected member data ----------

  const selectedOrgMember = useMemo(() => orgTeam?.find(m => m.id === selectedMemberId) || null, [orgTeam, selectedMemberId])

  // Re-sync the editable code field whenever we open or switch members. Avoids
  // showing the previous user's code on a fresh selection.
  useEffect(() => {
    setEditEmployeeCode(selectedOrgMember?.employeeCode ?? '')
  }, [selectedOrgMember?.id, selectedOrgMember?.employeeCode])

  const selectedStoresMember = useMemo(
    () => (selectedMemberId ? storesTeamMap.get(selectedMemberId) || null : null),
    [selectedMemberId, storesTeamMap],
  )

  const selectedMemberName = selectedOrgMember ? `${selectedOrgMember.firstName} ${selectedOrgMember.lastName}`.trim() : ''

  // La asignación (staffVenueId) y si está activa vienen del equipo de la org; el reporte de white-label sólo es respaldo
  // para un SERVIDOR anterior (hz:279511ec:D1).
  const selectedMemberVenues = useMemo(() => {
    if (!selectedOrgMember) return []
    return selectedOrgMember.venues.map(orgVenue => {
      const storesVenue = selectedStoresMember?.venues.find(sv => sv.id === orgVenue.venueId)
      return {
        venueId: orgVenue.venueId,
        venueName: orgVenue.venueName,
        role: orgVenue.role,
        active: orgVenue.active ?? storesVenue?.active ?? true,
        staffVenueId: orgVenue.staffVenueId ?? storesVenue?.staffVenueId ?? null,
        puedeCambiarPuesto: orgVenue.puedeCambiarPuesto,
        puedeDesactivar: orgVenue.puedeDesactivar,
        puedeActivar: orgVenue.puedeActivar,
        puestosAsignables: orgVenue.puestosAsignables,
      }
    })
  }, [selectedOrgMember, selectedStoresMember])

  // ---------- Role Hierarchy ----------

  // Los botones de puesto y estado los dice el SERVIDOR por sucursal, con las reglas del guardado (hz:720bed89:D4). Si no los
  // manda (SERVIDOR anterior), la regla de siempre: el puesto de quien mira en la sucursal activa.
  const currentUserRole = staffInfo?.role as StaffRole | undefined

  const assignableRoles = useMemo(() => {
    if (!currentUserRole) return []
    return getModifiableRoles(currentUserRole).filter(r => r !== StaffRole.SUPERADMIN)
  }, [currentUserRole])

  const canEditMember = useCallback(
    (memberRole: string) => {
      if (!currentUserRole) return false
      return canModifyRole(currentUserRole, memberRole as StaffRole)
    },
    [currentUserRole],
  )

  // ---------- Filter Options ----------

  const venueOptions = useMemo(() => allVenues.map(v => ({ value: v.id, label: v.name })), [allVenues])

  const roleOptions = useMemo(() => {
    if (!orgTeam) return []
    const roles = new Set<string>()
    for (const m of orgTeam) {
      if (esPropietarioDelNegocio(m)) roles.add(StaffRole.OWNER)
      for (const v of m.venues) {
        roles.add(v.role)
      }
    }
    return Array.from(roles)
      .sort()
      .map(r => ({ value: r, label: getDisplayName(r) }))
  }, [orgTeam, getDisplayName])

  const getFilterLabel = useCallback((values: string[], options: { value: string; label: string }[]) => {
    if (values.length === 0) return null
    if (values.length === 1) return options.find(o => o.value === values[0])?.label || values[0]
    return `${values.length} seleccionados`
  }, [])

  const resetFilters = useCallback(() => {
    setVenueFilter([])
    setRoleFilter([])
    setSearchTerm('')
    setIsSearchOpen(false)
  }, [])

  const filteredRows = useMemo(() => {
    let result = rows
    if (venueFilter.length > 0) {
      result = result.filter(r => r.venues.some(v => venueFilter.includes(v.venueId)))
    }
    if (roleFilter.length > 0) {
      result = result.filter(
        r => (r.esPropietario && roleFilter.includes(StaffRole.OWNER)) || r.venues.some(v => roleFilter.includes(v.role)),
      )
    }
    if (searchTerm) {
      result = result.filter(
        r =>
          includesNormalized(r.name ?? '', searchTerm) ||
          includesNormalized(r.email ?? '', searchTerm) ||
          r.venues.some(v => includesNormalized(v.venueName ?? '', searchTerm)),
      )
    }
    return result
  }, [rows, venueFilter, roleFilter, searchTerm])

  // ---------- Handlers ----------

  const handleRoleChange = useCallback(
    (venueId: string, staffVenueId: string | null, newRole: string) => {
      if (!staffVenueId) return
      updateRoleMutation.mutate({ venueId, staffVenueId, role: newRole as StaffRole })
    },
    [updateRoleMutation],
  )

  // Doble clic en «Desactivar»/«Activar» de una sucursal (hz:4f44541a:D10, mismo defecto que D8 en «Usuarios»): `isPending` llega en
  // el siguiente tick y salían dos PATCH; y si el primero ya había vuelto, el mismo botón decía «Activar» y el segundo clic volvía a
  // prender a la persona. «Desactivar» pide confirmación (un doble clic sólo abre la ventana) y el candado frena el clic del mismo
  // instante. Tras guardar bien se queda medio segundo: la respuesta puede llegar entre los dos clics del doble clic.
  const [confirmarDesactivar, setConfirmarDesactivar] = useState<{ venueId: string; staffVenueId: string; venueName: string } | null>(null)
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const cambioBienEn = useRef(0)
  const cambiarEstado = useCallback(
    (venueId: string, staffVenueId: string, active: boolean) => {
      // El aviso del error ya lo da onError; se atrapa fuera del candado para que, si falla, se abra al momento.
      void conCandado(() =>
        updateStatusMutation.mutateAsync({ venueId, staffVenueId, active }).then(() => {
          cambioBienEn.current = Date.now()
          setConfirmarDesactivar(null)
        }),
      ).catch(() => undefined)
    },
    [updateStatusMutation, conCandado],
  )
  const handleStatusToggle = useCallback(
    (venueId: string, staffVenueId: string | null, currentActive: boolean, venueName: string) => {
      if (!staffVenueId) return
      if (Date.now() - cambioBienEn.current < RATO_DEL_DOBLE_CLIC_MS) return // el segundo clic de un doble clic
      if (currentActive) setConfirmarDesactivar({ venueId, staffVenueId, venueName })
      else cambiarEstado(venueId, staffVenueId, true)
    },
    [cambiarEstado],
  )

  // Sin correo (entra sólo con PIN) o sin ninguna sucursal activa, el SERVIDOR no manda el enlace: no se ofrece (Codex D1 r1 #1 y r2 #1).
  const puedeMandarEnlace =
    !!fuenteDeLaFicha && !!selectedOrgMember && !esCorreoDeRelleno(selectedOrgMember.email) && selectedMemberVenues.some(v => v.active)

  /** `null` = ventana cerrada; '' = abierta y sin elegir. */
  const [rolNuevo, setRolNuevo] = useState<string | null>(null)
  const puedeCambiarleElRol =
    !!selectedOrgMember &&
    esPropietarioDelNegocio(selectedOrgMember) &&
    selectedOrgMember.id !== user?.id &&
    isOrganizationOwner(user, orgId)
  const confirmarRol = () => {
    if (!selectedMemberId || !rolNuevo) return
    void conCandado(() =>
      cambiarRolMutation.mutateAsync({ staffId: selectedMemberId, role: rolNuevo }).then(() => setRolNuevo(null)),
    ).catch(() => undefined) // el aviso ya lo da onError
  }
  const sucursalesQueLeQuedan = selectedMemberVenues.filter(v => v.active).map(v => v.venueName)
  const nombresQueLeQuedan = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
    sucursalesQueLeQuedan.length > 4
      ? [
          ...sucursalesQueLeQuedan.slice(0, 3),
          t('organization:team.andMoreVenues', { defaultValue: '{{n}} más', n: sucursalesQueLeQuedan.length - 3 }),
        ]
      : sucursalesQueLeQuedan,
  )

  const handleResetPassword = useCallback(() => {
    if (selectedMemberId) {
      resetPasswordMutation.mutate(selectedMemberId)
    }
  }, [selectedMemberId, resetPasswordMutation])

  const handleInviteSuccess = useCallback(() => {
    setShowInviteDialog(false)
    queryClient.invalidateQueries({ queryKey: ['organization', 'team', orgId] })
    queryClient.invalidateQueries({ queryKey: ['stores-analysis', contextVenueId, 'team'] })
    queryClient.invalidateQueries({ queryKey: ['team-members'] })
    queryClient.invalidateQueries({ queryKey: ['team-invitations'] })
  }, [orgId, contextVenueId, queryClient])

  const isMutating = updateRoleMutation.isPending || updateStatusMutation.isPending

  // ---------- Column Definitions ----------

  const columns: ColumnDef<TeamRow>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: t('organization:team.member', { defaultValue: 'Miembro' }),
        cell: ({ row }) => {
          const initials = row.original.name
            .split(' ')
            .map(w => w.charAt(0))
            .join('')
            .slice(0, 2)
            .toUpperCase()
          return (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center bg-muted text-xs font-medium text-muted-foreground">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{row.original.name}</p>
                {row.original.esPropietario && (
                  <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                    {t('organization:team.businessOwner', { defaultValue: 'Propietario del negocio' })}
                  </Badge>
                )}
                <p className="text-xs text-muted-foreground truncate">{correoParaMostrar(row.original.email)}</p>
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'phone',
        header: t('organization:team.phone', { defaultValue: 'Teléfono' }),
        cell: ({ row }) => <span className="text-sm text-muted-foreground">{row.original.phone || '—'}</span>,
      },
      {
        id: 'venues',
        header: t('organization:team.venues', { defaultValue: 'Sucursales' }),
        cell: ({ row }) => {
          const venues = row.original.venues
          if (venues.length === 0) {
            return <span className="text-muted-foreground">—</span>
          }

          const visible = venues.slice(0, MAX_VISIBLE_VENUES)
          const remaining = venues.length - MAX_VISIBLE_VENUES

          return (
            <div className="flex flex-wrap items-center gap-1">
              {visible.map(v => (
                <span
                  key={v.venueId}
                  className={cn(
                    'inline-flex items-center h-5 px-2 text-[10px] font-medium rounded-full leading-none gap-1',
                    getRoleBadgeColor(v.role as StaffRole),
                  )}
                >
                  <span className="truncate max-w-[100px]">{v.venueName}</span>
                  <span className="opacity-60">{getDisplayName(v.role)}</span>
                </span>
              ))}
              {remaining > 0 && (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge variant="outline" className="text-[10px] h-5 px-1.5 cursor-default">
                        +{remaining}
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-xs">
                      <div className="space-y-1">
                        {venues.slice(MAX_VISIBLE_VENUES).map(v => (
                          <div key={v.venueId} className="text-xs">
                            <span className="font-medium">{v.venueName}</span>
                            <span className="text-muted-foreground ml-1">({getDisplayName(v.role)})</span>
                          </div>
                        ))}
                      </div>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'createdAt',
        header: t('organization:team.joined', { defaultValue: 'Se unió' }),
        cell: ({ row }) => <span className="text-sm text-muted-foreground whitespace-nowrap">{formatDate(row.original.createdAt)}</span>,
      },
      // Employee code column appended only for white-label orgs.
      ...(isWhiteLabelOrg
        ? [
            {
              accessorKey: 'employeeCode',
              header: t('organization:team.employeeCode', { defaultValue: 'ID' }),
              cell: ({ row }: { row: { original: TeamRow } }) =>
                row.original.employeeCode ? (
                  <span className="font-mono text-xs">{row.original.employeeCode}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                ),
            } as ColumnDef<TeamRow>,
          ]
        : []),
    ],
    [t, formatDate, getDisplayName, isWhiteLabelOrg],
  )

  // ---------- Render ----------

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <PageTitleWithInfo
            title={
              <>
                <Users className="h-8 w-8 text-primary" />
                <span>{t('organization:team.title')}</span>
              </>
            }
            className="text-3xl font-bold text-foreground flex items-center gap-2"
            tooltip={t('organization:info.team', {
              defaultValue: 'Gestiona miembros y roles a nivel organizacion.',
            })}
          />
          {orgTeam !== undefined && (
            <p className="text-muted-foreground mt-1">{t('organization:team.subtitle', { count: orgTeam.length })}</p>
          )}
        </div>

        {/* Invite button — header right */}
        {contextVenueId && (
          <Button onClick={() => setShowInviteDialog(true)} className="h-9 gap-1.5 shrink-0 cursor-pointer px-4">
            <UserPlus className="w-4 h-4" />
            {t('organization:team.invite', { defaultValue: 'Agregar al equipo' })}
          </Button>
        )}
      </div>

      {/* Team Table */}
      <DataTable
        query={listQuery}
        data={filteredRows}
        columns={columns}
        rowCount={filteredRows.length}
        isLoading={isLoading}
        onRowClick={row => setSelectedMemberId(row.id)}
        tableId="org:team"
        enableSearch={false}
        tableTabLeft={
          <>
            {/* Expandable Search */}
            <div className="relative flex items-center">
              {isSearchOpen ? (
                <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder={t('organization:team.searchPlaceholder', { defaultValue: 'Buscar miembros del equipo...' })}
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="h-7 w-[180px] pl-8 pr-7 text-xs rounded-full"
                      autoFocus
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-full"
                    onClick={() => {
                      setSearchTerm('')
                      setIsSearchOpen(false)
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <Button
                  variant={searchTerm ? 'secondary' : 'ghost'}
                  size="icon"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setIsSearchOpen(true)}
                >
                  <Search className="h-3.5 w-3.5" />
                </Button>
              )}
              {searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
            </div>

            <FilterPillBar onReset={resetFilters} resetLabel={t('organization:team.clearFilters', { defaultValue: 'Borrar filtros' })}>
              <FilterPill
                label={t('organization:team.venues', { defaultValue: 'Sucursales' })}
                activeValue={getFilterLabel(venueFilter, venueOptions)}
                isActive={venueFilter.length > 0}
                onClear={() => setVenueFilter([])}
              >
                <CheckboxFilterContent
                  title={t('organization:team.filterByVenue', { defaultValue: 'Filtrar por Sucursal' })}
                  options={venueOptions}
                  selectedValues={venueFilter}
                  searchable={venueOptions.length > 5}
                  onApply={setVenueFilter}
                />
              </FilterPill>
              <FilterPill
                label="Rol"
                activeValue={getFilterLabel(roleFilter, roleOptions)}
                isActive={roleFilter.length > 0}
                onClear={() => setRoleFilter([])}
              >
                <CheckboxFilterContent
                  title={t('organization:team.filterByRole', { defaultValue: 'Filtrar por Rol' })}
                  options={roleOptions}
                  fuente={listQuery}
                  selectedValues={roleFilter}
                  onApply={setRoleFilter}
                />
              </FilterPill>
            </FilterPillBar>
          </>
        }
      />

      {/* Member Detail Modal */}
      <FullScreenModal
        open={!!selectedMemberId}
        onClose={() => setSelectedMemberId(null)}
        title={selectedMemberName}
        contentClassName="bg-muted/30"
      >
        <NoCerrarMientras guarda={guardandoId} sePuedeSalir tambienAlAbrir />
        {selectedOrgMember && (
          <div className="max-w-3xl mx-auto px-6 py-6 space-y-6">
            {/* Member Header */}
            <GlassCard className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full flex items-center justify-center bg-gradient-to-br from-primary/20 to-primary/5 text-sm font-semibold text-primary">
                    {selectedOrgMember.firstName.charAt(0).toUpperCase()}
                    {selectedOrgMember.lastName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h2 className="text-base font-semibold">{selectedMemberName}</h2>
                      {esPropietarioDelNegocio(selectedOrgMember) && (
                        <Badge variant="outline" className="text-[10px]">
                          {t('organization:team.businessOwner', { defaultValue: 'Propietario del negocio' })}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3 h-3 shrink-0" />
                        <span className="truncate">{correoParaMostrar(selectedOrgMember.email)}</span>
                      </span>
                      {selectedOrgMember.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 shrink-0" />
                          {selectedOrgMember.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Actions */}
              {(puedeCambiarleElRol || puedeMandarEnlace) && (
                <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-border/50">
                  {puedeCambiarleElRol && (
                    <Button variant="outline" size="sm" onClick={() => setRolNuevo('')} className="h-7 text-xs cursor-pointer">
                      <UserCog className="w-3 h-3 mr-1" />
                      {t('organization:team.changeRole', { defaultValue: 'Cambiar rol' })}
                    </Button>
                  )}
                  {puedeMandarEnlace && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleResetPassword}
                      disabled={resetPasswordMutation.isPending}
                      className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-500/10 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3 mr-1" />
                      {t('organization:team.resetPassword', { defaultValue: 'Enviar enlace de contraseña' })}
                    </Button>
                  )}
                </div>
              )}
            </GlassCard>

            {/* Employee Code (white-label only — used by orgs like PlayTelecom
                to assign internal IDs to staff) */}
            {isWhiteLabelOrg && (
              <GlassCard className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <KeyRound className="w-4 h-4 text-muted-foreground" />
                  <h4 className="text-sm font-medium">{t('organization:team.employeeCodeLabel', { defaultValue: 'ID Interno' })}</h4>
                </div>
                <div className="flex items-center gap-3">
                  <Input
                    type="text"
                    maxLength={64}
                    placeholder={t('organization:team.employeeCodePlaceholder', { defaultValue: 'Ej. PT-001' })}
                    value={editEmployeeCode}
                    onChange={e => setEditEmployeeCode(e.target.value)}
                    className="h-10 max-w-[260px] font-mono"
                  />
                  <Button
                    size="sm"
                    onClick={() => {
                      if (!selectedMemberId) return
                      const next = editEmployeeCode.trim()
                      const current = selectedOrgMember?.employeeCode ?? ''
                      if (next === current) return
                      updateEmployeeCodeMutation.mutate({
                        staffId: selectedMemberId,
                        employeeCode: next.length > 0 ? next : null,
                      })
                    }}
                    disabled={guardandoId || editEmployeeCode.trim() === (selectedOrgMember?.employeeCode ?? '')}
                    className="h-9 cursor-pointer"
                  >
                    {guardandoId ? t('common:saving', { defaultValue: 'Guardando...' }) : t('common:save', { defaultValue: 'Guardar' })}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t('organization:team.employeeCodeDescription', {
                    defaultValue: 'ID interno para identificar al colaborador (opcional).',
                  })}
                </p>
              </GlassCard>
            )}

            {/* Venue Assignments */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-muted-foreground" />
                <h4 className="text-sm font-medium">{t('organization:team.venueAssignments', { defaultValue: 'Sucursales Asignadas' })}</h4>
                <Badge variant="secondary" className="ml-auto text-xs">
                  {selectedMemberVenues.length} {selectedMemberVenues.length === 1 ? 'sucursal' : 'sucursales'}
                </Badge>
              </div>

              <GlassCard className="p-0 overflow-hidden divide-y divide-border/50">
                {selectedMemberVenues.map(venue => {
                  // Sólo si llegan los cuatro campos; con uno suelto, la regla de siempre (Codex d4-r1 #5).
                  const delServidor =
                    venue.puedeCambiarPuesto !== undefined &&
                    venue.puedeDesactivar !== undefined &&
                    venue.puedeActivar !== undefined &&
                    Array.isArray(venue.puestosAsignables)
                  const puedePuesto = !!venue.staffVenueId && (delServidor ? !!venue.puedeCambiarPuesto : canEditMember(venue.role))
                  const puedeEstado =
                    !!venue.staffVenueId &&
                    (delServidor ? !!(venue.active ? venue.puedeDesactivar : venue.puedeActivar) : canEditMember(venue.role))
                  const puestos = delServidor ? (venue.puestosAsignables ?? []) : assignableRoles
                  // El aviso «No puedes modificar» sólo cuando es por permisos (no cuando falta la asignación).
                  const sinPermiso = delServidor ? !puedePuesto && !puedeEstado : !canEditMember(venue.role)
                  return (
                    <div key={venue.venueId} className="flex items-center justify-between gap-3 px-4 py-3">
                      {/* Venue name + status dot */}
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={cn('w-2 h-2 rounded-full shrink-0', venue.active ? 'bg-green-500' : 'bg-muted-foreground/40')} />
                        <p className="text-sm font-medium truncate">{venue.venueName}</p>
                      </div>

                      {/* Role + status actions */}
                      <div className="flex items-center gap-2 shrink-0">
                        {puedePuesto ? (
                          <Select
                            value={venue.role}
                            onValueChange={newRole => handleRoleChange(venue.venueId, venue.staffVenueId, newRole)}
                            disabled={isMutating}
                          >
                            <SelectTrigger className="w-36 h-7 text-xs">
                              <SelectValue>{getDisplayName(venue.role)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {puestos.map(r => (
                                <SelectItem key={r} value={r}>
                                  {getDisplayName(r)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center h-5 px-2 text-[10px] font-medium rounded-full leading-none',
                              getRoleBadgeColor(venue.role as StaffRole),
                            )}
                          >
                            {getDisplayName(venue.role)}
                          </span>
                        )}

                        {puedeEstado && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleStatusToggle(venue.venueId, venue.staffVenueId, venue.active, venue.venueName)}
                            disabled={isMutating}
                            className={cn(
                              'h-7 text-xs cursor-pointer',
                              venue.active
                                ? 'text-yellow-600 hover:text-yellow-700 hover:bg-yellow-500/10 dark:text-yellow-400 dark:hover:text-yellow-300'
                                : 'text-green-600 hover:text-green-700 hover:bg-green-500/10 dark:text-green-400 dark:hover:text-green-300',
                            )}
                          >
                            {venue.active ? (
                              <>
                                <Ban className="w-3 h-3 mr-1" />
                                {t('organization:team.deactivate', { defaultValue: 'Desactivar' })}
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3 mr-1" />
                                {t('organization:team.activate', { defaultValue: 'Activar' })}
                              </>
                            )}
                          </Button>
                        )}

                        {sinPermiso && (
                          <TooltipProvider delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <ShieldAlert className="w-4 h-4 text-yellow-500/60" />
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-xs">
                                  {t('organization:team.cannotEditHigherRole', {
                                    defaultValue: 'No puedes modificar este rol',
                                  })}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>
                    </div>
                  )
                })}
              </GlassCard>
            </div>

            {/* Activity Log */}
            {fuenteDeLaFicha &&
              (actividadFallo ? (
                <p className="text-sm text-muted-foreground">
                  {t('organization:team.activityLoadError', { defaultValue: 'No se pudo cargar la actividad de esta persona.' })}
                </p>
              ) : (
                <AuditLogTerminal entries={auditLogEntries} isLoading={actividadCargando} maxHeight={240} />
              ))}
          </div>
        )}
      </FullScreenModal>

      {/* Confirmación de «Desactivar» (hz:4f44541a:D10): queda abierta, con el botón apagado, hasta que el servidor contesta. */}
      {/* Mientras guarda no se cancela: cerrarla no detiene la baja y la dueña creería haberla cancelado. */}
      <AlertDialog
        open={!!confirmarDesactivar}
        onOpenChange={abierta => !updateStatusMutation.isPending && !abierta && setConfirmarDesactivar(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('team:dialogs.removeTitle', { defaultValue: '¿Desactivar miembro del equipo?' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('organization:team.deactivateVenueDesc', {
                name: selectedMemberName,
                venue: confirmarDesactivar?.venueName ?? '',
                defaultValue:
                  '¿Desactivar a {{name}} en «{{venue}}»? Perderá acceso a esa sucursal; su historial de ventas, propinas y comisiones se conserva.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateStatusMutation.isPending}>
              {t('team:dialogs.removeCancel', { defaultValue: 'Cancelar' })}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault() // se cierra cuando el servidor contesta bien, no al tocar
                if (confirmarDesactivar) cambiarEstado(confirmarDesactivar.venueId, confirmarDesactivar.staffVenueId, false)
              }}
              disabled={updateStatusMutation.isPending}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {updateStatusMutation.isPending
                ? t('team:dialogs.deactivating', { defaultValue: 'Desactivando...' })
                : t('team:dialogs.deactivateConfirm', { defaultValue: 'Desactivar' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* «Cambiar rol» a otra dueña del negocio (hz:4ee4657b:D1). Como «Desactivar»: queda abierta hasta que el servidor contesta. */}
      <AlertDialog open={rolNuevo !== null} onOpenChange={abierta => !cambiarRolMutation.isPending && !abierta && setRolNuevo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('organization:team.changeOwnerRoleTitle', { defaultValue: '¿Cambiar el rol de {{name}}?', name: selectedMemberName })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('organization:team.changeOwnerRoleDesc', {
                defaultValue: 'Dejará de ser Propietario del negocio: ya no verá los números ni los ajustes de todo el negocio.',
              })}{' '}
              {sucursalesQueLeQuedan.length > 0
                ? t('organization:team.changeOwnerRoleVenues', {
                    defaultValue: 'Con el rol nuevo sólo entrará a {{venues}}.',
                    venues: nombresQueLeQuedan,
                  })
                : t('organization:team.changeOwnerRoleNoVenues', {
                    defaultValue: 'No tiene ninguna sucursal activa, así que dejará de entrar al negocio.',
                  })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Select name="rol-nuevo" value={rolNuevo ?? ''} onValueChange={setRolNuevo} disabled={cambiarRolMutation.isPending}>
            <SelectTrigger
              className="h-12 text-base cursor-pointer"
              aria-label={t('organization:team.newRole', { defaultValue: 'Rol nuevo' })}
            >
              <SelectValue placeholder={t('organization:team.chooseNewRole', { defaultValue: 'Elige el rol nuevo' })} />
            </SelectTrigger>
            <SelectContent>
              {ROLES_AL_BAJAR.map(r => (
                <SelectItem key={r} value={r}>
                  {getDisplayName(r)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cambiarRolMutation.isPending}>
              {t('common:cancel', { defaultValue: 'Cancelar' })}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault() // se cierra cuando el servidor contesta, no al tocar
                confirmarRol()
              }}
              disabled={!rolNuevo || cambiarRolMutation.isPending}
            >
              {cambiarRolMutation.isPending
                ? t('common:saving', { defaultValue: 'Guardando...' })
                : t('organization:team.changeRole', { defaultValue: 'Cambiar rol' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Invite Modal */}
      {contextVenueId && (
        <InviteTeamMemberDialog
          open={showInviteDialog}
          onClose={() => setShowInviteDialog(false)}
          venueId={contextVenueId}
          onSuccess={handleInviteSuccess}
        />
      )}
    </div>
  )
}

export default OrganizationTeam
