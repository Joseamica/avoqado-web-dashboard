/**
 * OrgUsersPage - Organization-level user management
 *
 * Shows ALL staff across the organization with their venue assignments.
 * Uses org-level endpoints via useCurrentOrganization().
 *
 * Layout:
 * - Header: PageTitleWithInfo + filter bar
 * - Body: DataTable with user list
 * - Detail: FullScreenModal with user info, role, venue assignment, PIN, activity
 */

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import DataTable from '@/components/data-table'
import { CheckboxFilterContent, FilterPill, FilterPillBar } from '@/components/filters'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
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
import { Checkbox } from '@/components/ui/checkbox'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { GlassCard } from '@/components/ui/glass-card'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/context/AuthContext'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useIsOrgWhiteLabel } from '@/hooks/useIsOrgWhiteLabel'
import { useRoleConfig } from '@/hooks/use-role-config'
import { useToast } from '@/hooks/use-toast'
import { useOrgTeam, useOrgZones } from '@/hooks/useOrganizationConfig'
import { esPropietarioDelNegocio } from '@/lib/permissions/organizationOwner'
import { canModifyRole, getModifiableRoles } from '@/lib/permissions/roleHierarchy'
import { falloDeCarga, reintentarSirve } from '@/lib/falloDeCarga'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { cn, includesNormalized } from '@/lib/utils'
import {
  getOrgTeamMemberActivity,
  resetOrgTeamMemberPassword,
  syncOrgTeamMemberVenues,
  updateOrgTeamMemberEmployeeCode,
  updateOrgTeamMemberPin,
  revealOrgTeamMemberPin,
  updateOrgTeamMemberRole,
  updateOrgTeamMemberStatus,
  type OrgTeamMember,
} from '@/services/organizationConfig.service'
import { StaffRole } from '@/types'
import { getRoleBadgeColor } from '@/utils/role-permissions'
import { mensajeDelServidor4xx } from '@/utils/apiError'
import { correoParaMostrar } from '@/utils/correoDeRelleno'
import { useVenueDateTime } from '@/utils/datetime'
import { motivoPinInvalido, PIN_DE_8_MOTIVO, PIN_FORMATO_MOTIVO, soloDigitosDePin } from '@/utils/pin'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import {
  Ban,
  Calendar,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RotateCcw,
  Save,
  Search,
  Store,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AuditLogTerminal, type AuditLogEntry } from '../Users/components/AuditLogTerminal'
import OrgInviteForm, { type OrgInviteFormRef } from './components/OrgInviteForm'

// ---------- Types ----------

interface OrgUserRow {
  id: string
  name: string
  email: string
  role: string
  status: 'active' | 'inactive'
  avatarUrl?: string
  venueCount: number
  venueNames: string[]
  // La lista sólo sabe si tiene PIN; el número se pide con «Mostrar» en la ficha (hz:4f44541a:D2).
  tienePin: boolean
  employeeCode?: string | null
}

// ---------- Constants ----------

const ACTION_TYPE_MAP: Record<string, AuditLogEntry['action']> = {
  ROLE_CHANGED: 'role_change',
  ROLE_UPDATED: 'role_change',
  USER_ACTIVATED: 'login',
  USER_DEACTIVATED: 'logout',
  PASSWORD_RESET: 'password_reset',
  VENUE_ASSIGNED: 'store_assignment',
  VENUE_REMOVED: 'store_assignment',
}

const ACTION_MESSAGE_BUILDERS: Record<string, (data: Record<string, unknown> | null, by: string) => string> = {
  ROLE_CHANGED: (data, by) => `Rol cambiado de ${data?.oldRole || '?'} a ${data?.newRole || '?'} por ${by}`,
  ROLE_UPDATED: (data, by) => `Rol cambiado a ${data?.newRole || '?'} en todas sus tiendas por ${by}`,
  USER_ACTIVATED: (_data, by) => `Usuario activado por ${by}`,
  USER_DEACTIVATED: (_data, by) => `Usuario desactivado por ${by}`,
  PASSWORD_RESET: (_data, by) => `Contraseña restablecida por ${by}`,
  VENUE_ASSIGNED: (data, by) => `Asignado a ${data?.venueName || 'tienda'} por ${by}`,
  VENUE_REMOVED: (data, by) => `Removido de ${data?.venueName || 'tienda'} por ${by}`,
  PIN_UPDATED: (_data, by) => `PIN cambiado por ${by}`,
  PIN_REVEALED: (data, by) => `PIN consultado en ${data?.venueName || 'tienda'} por ${by}`,
}

// ---------- «Mostrar» el PIN ----------

/** Las tiendas cuyo PIN cuenta: las activas (en las apagadas no entra a la terminal); si no tiene ninguna, todas. */
const tiendasDelPin = (member: OrgTeamMember) => {
  const activas = member.venues.filter(v => v.active)
  return activas.length > 0 ? activas : member.venues
}

/** Su rol: Propietario si lo es del negocio, aunque su primera tienda diga otro; si no, el de esa tienda (hz:4ee4657b:D1). */
const rolDe = (member: OrgTeamMember) => (esPropietarioDelNegocio(member) ? StaffRole.OWNER : member.venues[0]?.role)

const PIN_A_LA_VISTA_MS = 30_000

/**
 * «•••• Mostrar» de UNA persona en UNA tienda, sólo en su ficha (como Square: la lista no lo enseña). El número no viaja en la lista;
 * «Mostrar» se lo pide al SERVIDOR, que deja la vista en la bitácora (hz:4f44541a:D2). Se tapa solo: a los 30 s y cuando la lista se
 * vuelve a leer (`lectura`), porque alguien más pudo cambiarlo. Quien lo usa lo monta con `key` de la persona, la tienda y el
 * último guardado, así una respuesta lenta de otra persona o de antes de guardar nunca se pinta aquí (Codex r1 #1 y #5); y mientras
 * se guarda está apagado, porque leería el número anterior (Codex r3 #2).
 */
function MostrarPin(props: {
  orgId: string
  staffId: string
  persona: string
  venueId: string
  tienda: string
  lectura: number
  guardando: boolean
}) {
  const { orgId, staffId, persona, venueId, tienda, lectura, guardando } = props
  const { t } = useTranslation(['playtelecom', 'common'])
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [pin, setPin] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const conCandado = useCandado()
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])
  useEffect(() => setPin(null), [lectura])
  useEffect(() => {
    if (!pin) return
    const reloj = setTimeout(() => setPin(null), PIN_A_LA_VISTA_MS)
    return () => clearTimeout(reloj)
  }, [pin])

  const alternar = () => {
    if (pin) return setPin(null)
    void conCandado(async () => {
      setCargando(true)
      try {
        const valor = await revealOrgTeamMemberPin(orgId, staffId, venueId)
        // La vista quedó en la bitácora: «Actividad» de esa persona se vuelve a leer (Codex r1 #3). Si su primera lectura
        // sigue en camino, se cancela antes: si no, TanStack la reusaría y llegaría sin la vista (Codex r2 #3).
        if (valor) {
          const actividad = ['org-config', orgId, 'activity', staffId]
          void queryClient.cancelQueries({ queryKey: actividad }).then(() => queryClient.invalidateQueries({ queryKey: actividad }))
        }
        if (!montado.current) return
        if (valor) setPin(valor)
        else {
          toast({
            title: t('playtelecom:users.pinYaNoHay', { defaultValue: '{{persona}} ya no tiene PIN en {{tienda}}.', persona, tienda }),
          })
          void queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
        }
      } catch (error) {
        if (!montado.current) return
        toast({
          title:
            mensajeDelServidor4xx(error) ??
            t('playtelecom:users.pinNoSeMostro', { defaultValue: 'No se pudo mostrar el PIN. Intenta de nuevo.' }),
          variant: 'destructive',
        })
      } finally {
        if (montado.current) setCargando(false)
      }
    })
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="font-mono text-sm tracking-widest">{pin ?? '••••'}</span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-7 w-16 p-0 underline cursor-pointer"
        onClick={alternar}
        disabled={cargando || guardando}
        aria-label={
          pin
            ? t('playtelecom:users.pinOcultarDe', { defaultValue: 'Ocultar PIN de {{tienda}}', tienda })
            : t('playtelecom:users.pinMostrarDe', { defaultValue: 'Mostrar PIN de {{tienda}}', tienda })
        }
      >
        {cargando ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : pin ? (
          t('playtelecom:users.pinOcultar', { defaultValue: 'Ocultar' })
        ) : (
          t('playtelecom:users.pinMostrar', { defaultValue: 'Mostrar' })
        )}
      </Button>
    </div>
  )
}

// ---------- Component ----------

export default function OrgUsersPage() {
  const { t } = useTranslation(['playtelecom', 'common', 'team', 'organization'])
  const { orgId, venues: orgVenues } = useCurrentOrganization()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { staffInfo, user } = useAuth()
  const { formatDate } = useVenueDateTime()
  const { getDisplayName, getColor } = useRoleConfig()
  // Surface the org-specific employee code field only on white-label orgs
  // (e.g. PlayTelecom). Avoids leaking PT terminology to other orgs.
  const isWhiteLabelOrg = useIsOrgWhiteLabel(orgId)

  // State
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  // La ficha abierta AHORA (no la de cuando se mandó un guardado): un «PIN actualizado» tardío no toca otra ficha (Codex r2 #2).
  const fichaAbierta = useRef(selectedUserId)
  fichaAbierta.current = selectedUserId
  const [roleFilter, setRoleFilter] = useState<string[]>([])
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [storesFilter, setStoresFilter] = useState<string[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  // Invite dialog
  const [showInviteDialog, setShowInviteDialog] = useState(false)
  const [isInviteSubmitting, setIsInviteSubmitting] = useState(false)
  const [isInviteFormValid, setIsInviteFormValid] = useState(false)
  const inviteFormRef = useRef<OrgInviteFormRef>(null)

  // Detail panel local state
  const [editRole, setEditRole] = useState<string>('')
  const [rolTocado, setRolTocado] = useState(false)
  const [editVenueIds, setEditVenueIds] = useState<string[]>([])
  const [editPin, setEditPin] = useState('')
  const [editEmployeeCode, setEditEmployeeCode] = useState('')
  const [hasChanges, setHasChanges] = useState(false)

  // PIN visibility toggle (detail modal)
  const [showPin, setShowPin] = useState(false)

  // Temp password dialog

  // Fetch team
  const listQuery = useOrgTeam()
  const { data: teamData, isLoading, dataUpdatedAt: lecturaDeLaLista } = listQuery
  const teamMembers = useMemo(() => teamData?.team ?? [], [teamData?.team])

  // Fetch zones
  const { data: orgZonesData = [] } = useOrgZones()

  // Fetch activity log for selected user
  const selectedMember = teamMembers.find(m => m.id === selectedUserId)
  // Fecha de alta en la zona del negocio; un SERVIDOR viejo no la manda y entonces no se pinta (hz:f65dda20:D6).
  const fechaDeAlta =
    selectedMember?.createdAt && !Number.isNaN(Date.parse(selectedMember.createdAt)) ? formatDate(selectedMember.createdAt) : null
  const activityQuery = useQuery({
    queryKey: ['org-config', orgId, 'activity', selectedUserId],
    queryFn: () => getOrgTeamMemberActivity(orgId!, selectedUserId!),
    enabled: !!orgId && !!selectedUserId,
    // Un 403 (no es dueña de la organización) o un 404 (la persona ya no es parte de ella) no se arreglan reintentando.
    retry: (fallas, error) => reintentarSirve(error) && fallas < 3,
  })

  // ---------- Mutations ----------

  const updateRoleMutation = useMutation({
    mutationFn: ({ staffId, role }: { staffId: string; role: string }) => updateOrgTeamMemberRole(orgId!, staffId, role),
    onSuccess: () => {
      toast({ title: t('playtelecom:users.roleUpdated', { defaultValue: 'Rol actualizado' }) })
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'activity'] })
    },
    onError: (error: any) => {
      const enDuda = esRespuestaDudosa(error)
      const msg = enDuda
        ? t('playtelecom:users.roleUnknown', {
            defaultValue: 'No se supo si se guardó el rol. Revísalo y toca «Guardar cambios» otra vez para terminar.',
          })
        : error?.response?.data?.message || t('playtelecom:users.roleUpdateError', { defaultValue: 'Error al actualizar rol' })
      toast({ title: msg, variant: 'destructive' })
      if (enDuda) queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
    },
  })

  const updateStatusMutation = useMutation({
    mutationFn: ({ staffId, active }: { staffId: string; active: boolean }) => updateOrgTeamMemberStatus(orgId!, staffId, active),
    onSuccess: (data, variables) => {
      // 🔴 El backend responde 200 aunque encender las tiendas NO alcance (cuenta apagada a
      // nivel plataforma). Un "Usuario activado" a secas ahí es un éxito falso: se muestra
      // su advertencia, y en rojo, porque el usuario sigue sin poder entrar a la terminal.
      if (data?.warning) {
        toast({ title: data.warning, variant: 'destructive' })
      } else {
        toast({
          title: variables.active
            ? t('playtelecom:users.userActivated', { defaultValue: 'Usuario activado' })
            : t('playtelecom:users.userDeactivated', { defaultValue: 'Usuario desactivado' }),
        })
      }
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'activity'] })
    },
    onError: (error: any) => {
      const msg = error?.response?.data?.message || t('playtelecom:users.statusUpdateError', { defaultValue: 'Error al cambiar estado' })
      toast({ title: msg, variant: 'destructive' })
    },
  })

  const syncVenuesMutation = useMutation({
    mutationFn: ({ staffId, venueIds }: { staffId: string; venueIds: string[] }) => syncOrgTeamMemberVenues(orgId!, staffId, venueIds),
    onSuccess: data => {
      // Una tienda recién asignada nace SIN PIN, y sin PIN no se puede entrar a su terminal.
      // El backend dice cuáles quedaron así; callarlo deja una membresía muda.
      if (data.warning) {
        toast({ title: data.warning, variant: 'destructive' })
      } else if (data.added > 0 || data.removed > 0) {
        toast({ title: t('playtelecom:users.venuesUpdated', { defaultValue: 'Tiendas actualizadas' }) })
      }
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
    },
    onError: (error: any, variables) => {
      // Sin respuesta no se sabe si quedó: ni «falló» ni las tiendas de antes. Se vuelve a leer y se cierra la ficha.
      if (esRespuestaDudosa(error)) {
        toast({
          title: t('playtelecom:users.venuesUnknown', {
            defaultValue: 'No se supo si se guardaron las tiendas. Abre otra vez su ficha y revisa sus tiendas y su rol.',
          }),
          variant: 'destructive',
        })
        queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
        if (fichaAbierta.current === variables.staffId) setSelectedUserId(null)
        return
      }
      const msg =
        error?.response?.data?.message || t('playtelecom:users.venuesUpdateError', { defaultValue: 'Error al actualizar tiendas' })
      toast({ title: msg, variant: 'destructive' })
      // No se guardó nada (p. ej. la tienda está llena por el tope del plan): la ficha vuelve a las tiendas guardadas, en
      // vez de seguir marcando la rechazada con «Guardar» apagado (hz:6aeee04e:D1).
      const member = teamMembers.find(mm => mm.id === variables.staffId)
      if (member && selectedUserId === variables.staffId) setEditVenueIds(member.venues.filter(v => v.active).map(v => v.id))
    },
  })

  const updatePinMutation = useMutation({
    mutationFn: ({ staffId, pin }: { staffId: string; pin: string }) => updateOrgTeamMemberPin(orgId!, staffId, pin),
    onSuccess: (data, guardado) => {
      // 🔴 El PIN sólo se escribe en las tiendas YA asignadas: sin ninguna, esto tocó CERO
      // filas y el 200 se veía idéntico al éxito. Ése fue el silencio que dejó a un operador
      // cambiando el PIN dos veces sin que llegara a la tienda de la terminal.
      if (data?.warning) {
        toast({ title: data.warning, variant: 'destructive' })
      } else {
        toast({ title: t('playtelecom:users.pinUpdated', { defaultValue: 'PIN actualizado' }) })
        // Ya se guardó: el siguiente «Guardar» no debe volver a mandarlo (Codex p1 #6). Sólo si el campo sigue diciendo ESE
        // PIN y la ficha sigue siendo la de esa persona: lo que se escribió mientras se guardaba, o en otra ficha, no se
        // borra (Codex r1 #2 y r2 #2).
        setEditPin(actual => (fichaAbierta.current === guardado.staffId && actual === guardado.pin ? '' : actual))
      }
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
    },
    onError: (error: any) => {
      const msg = error?.response?.data?.message || t('playtelecom:users.pinUpdateError', { defaultValue: 'Error al actualizar PIN' })
      toast({ title: msg, variant: 'destructive' })
    },
  })

  const updateEmployeeCodeMutation = useMutation({
    mutationFn: ({ staffId, employeeCode }: { staffId: string; employeeCode: string | null }) =>
      updateOrgTeamMemberEmployeeCode(orgId!, staffId, employeeCode),
    onSuccess: () => {
      toast({ title: t('playtelecom:users.employeeCodeUpdated', { defaultValue: 'ID Playtelecom actualizado' }) })
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
    },
    onError: (error: any) => {
      const msg =
        error?.response?.data?.message || t('playtelecom:users.employeeCodeUpdateError', { defaultValue: 'Error al actualizar ID' })
      toast({ title: msg, variant: 'destructive' })
    },
  })

  const resetPasswordMutation = useMutation({
    mutationFn: (staffId: string) => resetOrgTeamMemberPassword(orgId!, staffId),
    // Decisión B (24-sep): ya no hay contraseña temporal; al empleado le llega un enlace a SU correo.
    onSuccess: data => {
      toast({
        title: t('playtelecom:users.resetLinkSent', { defaultValue: 'Enlace enviado' }),
        description: data.message,
      })
      queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'activity'] })
    },
    onError: (error: any) => {
      toast({
        title: t('playtelecom:users.resetPasswordError', { defaultValue: 'Error al restablecer contraseña' }),
        description: error?.response?.data?.message,
        variant: 'destructive',
      })
    },
  })

  // ---------- Data Mapping ----------

  const nombreDeAccion = useCallback((a: string) => t(`organization:activityLog.actions.${a}`, { defaultValue: a }), [t])
  const auditLogEntries: AuditLogEntry[] = useMemo(
    () =>
      (activityQuery.data ?? []).map((log: any) => ({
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
    [activityQuery.data, nombreDeAccion, getDisplayName],
  )

  // All venues from the org context
  const allVenueOptions = useMemo(() => {
    // First try from zones
    const zonesArray = Array.isArray(orgZonesData) ? orgZonesData : []
    const fromZones = zonesArray.flatMap((z: any) => z.venues?.map((v: any) => ({ id: v.id, name: v.name })) ?? [])
    if (fromZones.length > 0) return fromZones

    // Fallback to orgVenues
    return orgVenues.map(v => ({ id: v.id, name: v.name }))
  }, [orgZonesData, orgVenues])

  // Table rows
  const userRows: OrgUserRow[] = useMemo(
    () =>
      teamMembers.map(member => {
        const activeVenues = member.venues.filter(v => v.active)
        const primaryRole = rolDe(member) || 'VIEWER'
        // 🔴 La CUENTA manda. Tener una tienda asignada no basta: con `accountActive:false`
        // la terminal contesta «Pin Incorrecto» pase lo que pase, y este badge en verde fue
        // exactamente lo que mandó a perseguir el PIN durante dos días (Asana 1218125347443126).
        // `!== false` y no `=== true`: un backend anterior al campo no debe volverse "inactivo".
        const cuentaViva = member.accountActive !== false
        const isActive = cuentaViva && activeVenues.length > 0

        return {
          id: member.id,
          name: `${member.firstName} ${member.lastName}`.trim(),
          email: member.email,
          role: primaryRole,
          status: (isActive ? 'active' : 'inactive') as 'active' | 'inactive',
          avatarUrl: member.photoUrl || undefined,
          venueCount: activeVenues.length,
          venueNames: activeVenues.map(v => v.venueName),
          tienePin: tiendasDelPin(member).some(v => v.pin),
          employeeCode: member.employeeCode ?? null,
        }
      }),
    [teamMembers],
  )

  // ---------- Filter Options ----------

  const roleOptions = useMemo(() => {
    const uniqueRoles = [...new Set(teamMembers.flatMap(m => [rolDe(m) || 'VIEWER', ...m.venues.map(v => v.role)]))]
    return uniqueRoles.map(role => ({
      value: role,
      label: getDisplayName(role as any) || role,
    }))
  }, [teamMembers, getDisplayName])

  const statusOptions = useMemo(
    () => [
      { value: 'active', label: t('playtelecom:users.status.active', { defaultValue: 'Activo' }) },
      { value: 'inactive', label: t('playtelecom:users.status.inactive', { defaultValue: 'Inactivo' }) },
    ],
    [t],
  )

  const storeOptions = useMemo(() => {
    return allVenueOptions.map(v => ({ value: v.id, label: v.name }))
  }, [allVenueOptions])

  const getFilterLabel = useCallback((values: string[], options: { value: string; label: string }[]) => {
    if (values.length === 0) return null
    if (values.length === 1) return options.find(o => o.value === values[0])?.label || values[0]
    return `${values.length} seleccionados`
  }, [])

  const resetFilters = useCallback(() => {
    setRoleFilter([])
    setStatusFilter([])
    setStoresFilter([])
    setSearchTerm('')
    setIsSearchOpen(false)
  }, [])

  // Apply filters
  const filteredRows = useMemo(() => {
    let rows = userRows
    if (roleFilter.length > 0) {
      rows = rows.filter(u => roleFilter.includes(u.role))
    }
    if (statusFilter.length > 0) {
      rows = rows.filter(u => statusFilter.includes(u.status))
    }
    if (storesFilter.length > 0) {
      rows = rows.filter(u => {
        const member = teamMembers.find(m => m.id === u.id)
        return member?.venues.some(v => v.active && storesFilter.includes(v.id))
      })
    }
    if (searchTerm) {
      rows = rows.filter(u => includesNormalized(u.name ?? '', searchTerm) || includesNormalized(u.email ?? '', searchTerm))
    }
    return rows
  }, [userRows, roleFilter, statusFilter, storesFilter, teamMembers, searchTerm])

  // ---------- Role Hierarchy ----------

  // staffInfo.role is venue-scoped — null in org context. Fallback to user.role (global highest role).
  const currentUserRole = (staffInfo?.role || user?.role) as StaffRole | undefined

  const esDeSoporte = selectedMember?.venues.some(v => v.role === StaffRole.SUPERADMIN) ?? false

  const canEditSelectedUser = useMemo(() => {
    if (!currentUserRole || !selectedMember) return false
    const targetRole = (esDeSoporte ? StaffRole.SUPERADMIN : rolDe(selectedMember)) as StaffRole | undefined
    if (!targetRole) return false
    return canModifyRole(currentUserRole, targetRole)
  }, [currentUserRole, selectedMember, esDeSoporte])

  const _assignableRoles = useMemo(() => {
    if (!currentUserRole) return []
    return getModifiableRoles(currentUserRole).filter(r => r !== StaffRole.SUPERADMIN && r !== StaffRole.OWNER)
  }, [currentUserRole])

  // ---------- Detail Init ----------

  const initDetailState = useCallback((member: OrgTeamMember) => {
    const primaryRole = rolDe(member) || 'VIEWER'
    const activeVenueIds = member.venues.filter(v => v.active).map(v => v.id)
    setEditRole(primaryRole)
    setRolTocado(false)
    setEditVenueIds(activeVenueIds)
    // «Nuevo PIN» empieza vacío: el PIN actual ya no viaja en la lista y se ve con «Mostrar» (hz:4f44541a:D2).
    setEditPin('')
    setEditEmployeeCode(member.employeeCode ?? '')
    setHasChanges(false)
    setShowPin(false)
  }, [])

  // ---------- Handlers ----------

  const handleRowClick = useCallback(
    (row: OrgUserRow) => {
      setSelectedUserId(row.id)
      const member = teamMembers.find(m => m.id === row.id)
      if (member) initDetailState(member)
    },
    [teamMembers, initDetailState],
  )

  const handleCloseModal = useCallback(() => {
    setSelectedUserId(null)
    setHasChanges(false)
  }, [])

  const handleSave = useCallback(() => {
    if (!selectedUserId || !canEditSelectedUser) return

    const member = teamMembers.find(m => m.id === selectedUserId)
    if (!member) return

    // El rol y las tiendas, uno DESPUÉS del otro (hz:4ee4657b:D1). Juntos, el SERVIDOR rechazaba quitarle una tienda a quien todavía era
    // Propietario, y la tienda nueva nacía con el rol de antes. Sin ninguna tienda activa van al revés: la nueva nace en «Sólo lectura» y
    // el rol se escribe después sobre ella. Si uno falla, el que sigue no se manda y «Guardar» se vuelve a prender con el rol elegido.
    const currentVenueIds = member.venues.filter(v => v.active).map(v => v.id)
    // El rol se manda si lo tocaron y alguna ficha dice otro, o si le dan su primera tienda activa (la ficha enseña su rol de antes y el
    // SERVIDOR la crearía en «Sólo lectura»). Si no lo tocaron y ya tenía tiendas, no: emparejaría roles distintos a propósito. Y
    // Propietario nunca se le manda a quien no lo es del negocio: era dueña de UNA tienda y la haría dueña de todas.
    const otroRol = editRole !== (rolDe(member) || 'VIEWER') || member.venues.some(v => v.role !== editRole)
    const primeraTienda = currentVenueIds.length === 0 && editVenueIds.length > 0
    const cambiaRol =
      (primeraTienda ? otroRol || editRole !== 'VIEWER' : rolTocado && otroRol) &&
      (editRole !== StaffRole.OWNER || esPropietarioDelNegocio(member))
    const hasVenueChanges = currentVenueIds.length !== editVenueIds.length || currentVenueIds.some(id => !editVenueIds.includes(id))
    // «Guardar» prendido y nada distinto (el plan no dejó agregar la tienda, o lo dudoso sí había quedado): se dice, no se calla.
    const cambiaCodigo = isWhiteLabelOrg && editEmployeeCode.trim() !== (member.employeeCode ?? '')
    if (!cambiaRol && !hasVenueChanges && !editPin && !cambiaCodigo) {
      toast({ title: t('playtelecom:users.nothingToSave', { defaultValue: 'No hay cambios por guardar' }) })
    }
    const guardarRol = async () => {
      if (cambiaRol) await updateRoleMutation.mutateAsync({ staffId: selectedUserId, role: editRole })
    }
    const guardarTiendas = async () => {
      if (hasVenueChanges) await syncVenuesMutation.mutateAsync({ staffId: selectedUserId, venueIds: editVenueIds })
    }
    void (async () => {
      let rolGuardado = !cambiaRol
      try {
        if (currentVenueIds.length === 0) await guardarTiendas()
        await guardarRol()
        rolGuardado = true
        if (currentVenueIds.length > 0) await guardarTiendas()
      } catch {
        // El motivo ya lo dijo el `onError` de cada uno.
        if (!rolGuardado && fichaAbierta.current === selectedUserId) {
          setRolTocado(true)
          setHasChanges(true)
        }
      }
    })()

    // PIN change
    // Sólo si escribieron un PIN nuevo: vacío no cambia nada.
    if (editPin) {
      updatePinMutation.mutate({ staffId: selectedUserId, pin: editPin })
    }

    // Employee code change (white-label orgs only — UI is hidden otherwise)
    if (isWhiteLabelOrg) {
      const currentCode = member.employeeCode ?? ''
      const nextCode = editEmployeeCode.trim()
      if (nextCode !== currentCode) {
        updateEmployeeCodeMutation.mutate({
          staffId: selectedUserId,
          employeeCode: nextCode.length > 0 ? nextCode : null,
        })
      }
    }

    setHasChanges(false)
    setRolTocado(false)
  }, [
    selectedUserId,
    canEditSelectedUser,
    teamMembers,
    editRole,
    rolTocado,
    editVenueIds,
    editPin,
    editEmployeeCode,
    isWhiteLabelOrg,
    toast,
    t,
    updateRoleMutation,
    syncVenuesMutation,
    updatePinMutation,
    updateEmployeeCodeMutation,
  ])

  const handleReset = useCallback(() => {
    if (!selectedMember) return
    initDetailState(selectedMember)
  }, [selectedMember, initDetailState])

  // Doble clic en «Desactivar»/«Activar» (hz:4f44541a:D8): `isPending` llega en el siguiente tick y salían dos PATCH; y si el
  // primero ya había vuelto, el mismo botón decía «Activar» y el segundo clic volvía a prender a la persona. «Desactivar» pide
  // confirmación, como «Equipo» de la sucursal (un doble clic sólo abre la ventana), y el candado frena el clic del mismo instante.
  // Tras guardar bien se queda medio segundo: la ventana tarda en irse y su botón todavía recibía el segundo clic (medido).
  const [confirmarDesactivar, setConfirmarDesactivar] = useState(false)
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  // Un doble clic en «Activar»: tras la respuesta el botón ya dice «Desactivar» y el segundo clic abría su confirmación (medido en
  // el navegador). Ese clic no cuenta si llega medio segundo después de un cambio que salió bien.
  const cambioBienEn = useRef(0)
  const handleStatusChange = useCallback(
    (active: boolean) => {
      if (!selectedUserId || !canEditSelectedUser) return
      // El aviso del error ya lo da onError; se atrapa fuera del candado para que, si falla, se abra al momento.
      void conCandado(() =>
        updateStatusMutation.mutateAsync({ staffId: selectedUserId, active }).then(() => {
          cambioBienEn.current = Date.now()
          setConfirmarDesactivar(false)
        }),
      ).catch(() => undefined)
    },
    [selectedUserId, canEditSelectedUser, updateStatusMutation, conCandado],
  )
  const abrirConfirmarDesactivar = useCallback(() => {
    if (Date.now() - cambioBienEn.current < RATO_DEL_DOBLE_CLIC_MS) return
    setConfirmarDesactivar(true)
  }, [])

  const handleResetPassword = useCallback(() => {
    if (selectedUserId) {
      resetPasswordMutation.mutate(selectedUserId)
    }
  }, [selectedUserId, resetPasswordMutation])

  const handleInviteSuccess = useCallback(() => {
    setShowInviteDialog(false)
    queryClient.invalidateQueries({ queryKey: ['org-config', orgId, 'team'] })
    toast({ title: t('team:invite.success', { defaultValue: 'Invitación enviada' }) })
  }, [orgId, queryClient, toast, t])

  const handleVenueToggle = useCallback((venueId: string) => {
    setEditVenueIds(prev => {
      const next = prev.includes(venueId) ? prev.filter(id => id !== venueId) : [...prev, venueId]
      setHasChanges(true)
      return next
    })
  }, [])

  // Mismo PIN que acepta el SERVIDOR (4 a 10 números, nunca 8). Sólo se revisa uno nuevo: vacío o el mismo no se guarda.
  const motivoPin = editPin
    ? motivoPinInvalido(editPin, {
        formato: t('team:invite.validation.pinFormat', { defaultValue: PIN_FORMATO_MOTIVO }),
        ocho: t('team:invite.validation.pinOcho', { defaultValue: PIN_DE_8_MOTIVO }),
      })
    : null

  const isSaving =
    updateRoleMutation.isPending ||
    updateStatusMutation.isPending ||
    syncVenuesMutation.isPending ||
    updatePinMutation.isPending ||
    updateEmployeeCodeMutation.isPending

  // ---------- Computed for detail ----------

  const selectedUserStatus = useMemo(() => {
    if (!selectedMember) return 'inactive'
    // Misma regla que la tabla: cuenta viva Y al menos una tienda asignada.
    if (selectedMember.accountActive === false) return 'inactive'
    return selectedMember.venues.some(v => v.active) ? 'active' : 'inactive'
  }, [selectedMember])

  // ---------- Column Definitions ----------

  const columns: ColumnDef<OrgUserRow>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: t('playtelecom:users.columns.user', { defaultValue: 'Usuario' }),
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="relative shrink-0">
              <div className="w-8 h-8 rounded-full flex items-center justify-center bg-muted text-sm font-medium text-muted-foreground">
                {row.original.avatarUrl ? (
                  <img src={row.original.avatarUrl} alt={row.original.name} className="w-full h-full rounded-full object-cover" />
                ) : (
                  <span>{row.original.name.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <span
                className={cn(
                  'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-[1.5px] border-background',
                  row.original.status === 'active' ? 'bg-green-500' : 'bg-muted-foreground/40',
                )}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="font-medium text-sm truncate">{row.original.name}</p>
                {row.original.email.includes('@internal.avoqado.io') && (
                  <Badge variant="outline" className="text-[9px] h-4 px-1 shrink-0 border-amber-500/40 text-amber-500">
                    Solo TPV
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground truncate">{correoParaMostrar(row.original.email)}</p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'role',
        header: t('playtelecom:users.columns.role', { defaultValue: 'Rol' }),
        cell: ({ row }) => {
          const role = row.original.role
          const customColor = getColor(role)
          const fallbackClasses = getRoleBadgeColor(role as StaffRole)
          return (
            <span
              className={cn(
                'inline-flex items-center h-5 px-2 text-[10px] font-medium rounded-full leading-none',
                customColor ? 'border border-current/20' : fallbackClasses,
              )}
              style={customColor ? { backgroundColor: `${customColor}20`, color: customColor, borderColor: `${customColor}40` } : undefined}
            >
              {getDisplayName(role)}
            </span>
          )
        },
      },
      {
        accessorKey: 'venueCount',
        header: t('playtelecom:users.columns.stores', { defaultValue: 'Tiendas' }),
        cell: ({ row }) => {
          const count = row.original.venueCount
          if (count === 0) return <span className="text-muted-foreground">—</span>
          return (
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Store className="w-3.5 h-3.5" />
              <span>{count}</span>
            </div>
          )
        },
      },
      {
        accessorKey: 'status',
        header: t('playtelecom:users.columns.status', { defaultValue: 'Estado' }),
        cell: ({ row }) => {
          const isActive = row.original.status === 'active'
          return (
            <Badge variant={isActive ? 'default' : 'secondary'} className="text-[11px] h-5 px-2">
              {isActive ? (
                <>
                  <UserCheck className="w-3 h-3 mr-1" />
                  {t('playtelecom:users.status.active', { defaultValue: 'Activo' })}
                </>
              ) : (
                <>
                  <UserX className="w-3 h-3 mr-1" />
                  {t('playtelecom:users.status.inactive', { defaultValue: 'Inactivo' })}
                </>
              )}
            </Badge>
          )
        },
      },
      {
        id: 'pin',
        header: 'PIN',
        // Sólo dice si tiene: el número se ve en la ficha, con «Mostrar» (hz:4f44541a:D2).
        cell: ({ row }) =>
          row.original.tienePin ? (
            <span className="font-mono text-xs tracking-widest">••••</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      // Employee code column appended only for white-label orgs so plain
      // Avoqado tenants don't see a PlayTelecom-specific concept.
      ...(isWhiteLabelOrg
        ? [
            {
              accessorKey: 'employeeCode',
              header: t('playtelecom:users.columns.employeeCode', { defaultValue: 'ID Playtelecom' }),
              cell: ({ row }: { row: { original: OrgUserRow } }) =>
                row.original.employeeCode ? (
                  <span className="font-mono text-xs">{row.original.employeeCode}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                ),
            } as ColumnDef<OrgUserRow>,
          ]
        : []),
    ],
    [t, getDisplayName, getColor, isWhiteLabelOrg],
  )

  // ---------- Render ----------

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <PageTitleWithInfo
            title={t('playtelecom:users.orgTitle', { defaultValue: 'Gestión de Personal' })}
            tooltip={t('playtelecom:users.orgTooltip', {
              defaultValue: 'Administra los roles, tiendas asignadas y PIN de todo el personal de tu organización.',
            })}
          />
          <Button onClick={() => setShowInviteDialog(true)} className="gap-2 cursor-pointer">
            <UserPlus className="h-4 w-4" />
            {t('playtelecom:users.invite', { defaultValue: 'Invitar' })}
          </Button>
        </div>

        {/* Table */}
        <DataTable
          query={listQuery}
          // El 403 del SERVIDOR dice por qué y a quién pedírselo («Sólo el dueño de la organización…», hz:f65dda20:D5).
          motivoDelServidor={mensajeDelServidor4xx(listQuery.error)}
          data={filteredRows}
          columns={columns}
          rowCount={filteredRows.length}
          isLoading={isLoading}
          onRowClick={handleRowClick}
          tableId="org:users"
          enableSearch={false}
          tableTabLeft={
            <>
              {/* Search */}
              <div className="relative flex items-center">
                {isSearchOpen ? (
                  <div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        placeholder={t('playtelecom:users.searchPlaceholder', { defaultValue: 'Buscar usuario...' })}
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

              <FilterPillBar onReset={resetFilters} resetLabel={t('playtelecom:users.clearFilters', { defaultValue: 'Borrar filtros' })}>
                <FilterPill
                  label={t('playtelecom:users.columns.role', { defaultValue: 'Rol' })}
                  activeValue={getFilterLabel(roleFilter, roleOptions)}
                  isActive={roleFilter.length > 0}
                  onClear={() => setRoleFilter([])}
                >
                  <CheckboxFilterContent
                    title={t('playtelecom:users.filterByRole', { defaultValue: 'Filtrar por Rol' })}
                    options={roleOptions}
                    fuente={listQuery}
                    selectedValues={roleFilter}
                    onApply={setRoleFilter}
                  />
                </FilterPill>
                <FilterPill
                  label={t('playtelecom:users.columns.status', { defaultValue: 'Estado' })}
                  activeValue={getFilterLabel(statusFilter, statusOptions)}
                  isActive={statusFilter.length > 0}
                  onClear={() => setStatusFilter([])}
                >
                  <CheckboxFilterContent
                    title={t('playtelecom:users.filterByStatus', { defaultValue: 'Filtrar por Estado' })}
                    options={statusOptions}
                    selectedValues={statusFilter}
                    onApply={setStatusFilter}
                  />
                </FilterPill>
                <FilterPill
                  label={t('playtelecom:users.filters.stores', { defaultValue: 'Tiendas' })}
                  activeValue={getFilterLabel(storesFilter, storeOptions)}
                  isActive={storesFilter.length > 0}
                  onClear={() => setStoresFilter([])}
                >
                  <CheckboxFilterContent
                    title={t('playtelecom:users.filters.filterByStore', { defaultValue: 'Filtrar por Tienda' })}
                    options={storeOptions}
                    selectedValues={storesFilter}
                    onApply={setStoresFilter}
                    searchable
                    searchPlaceholder={t('playtelecom:users.filters.searchStores', { defaultValue: 'Buscar tienda...' })}
                  />
                </FilterPill>
              </FilterPillBar>
            </>
          }
        />
      </div>

      {/* User Detail Modal */}
      <FullScreenModal
        open={!!selectedUserId}
        onClose={handleCloseModal}
        title={selectedMember ? `${selectedMember.firstName} ${selectedMember.lastName}`.trim() : ''}
        contentClassName="bg-muted/30"
        actions={
          canEditSelectedUser ? (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={!hasChanges || isSaving}
                className="h-8 text-xs cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 mr-1" />
                {t('common:reset', { defaultValue: 'Restablecer' })}
              </Button>
              <Button
                size="sm"
                onClick={handleSave}
                disabled={!hasChanges || isSaving || !!motivoPin}
                className="h-8 text-xs cursor-pointer"
              >
                <Save className="w-3 h-3 mr-1" />
                {isSaving
                  ? t('common:saving', { defaultValue: 'Guardando...' })
                  : t('common:saveChanges', { defaultValue: 'Guardar Cambios' })}
              </Button>
            </div>
          ) : undefined
        }
      >
        {selectedMember && (
          <div className="max-w-3xl mx-auto px-6 py-6 space-y-4">
            {/* User Info Card */}
            <GlassCard className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <div className="w-11 h-11 rounded-full flex items-center justify-center bg-linear-to-br from-primary/20 to-primary/5 text-sm font-semibold text-primary">
                      {selectedMember.photoUrl ? (
                        <img
                          src={selectedMember.photoUrl}
                          alt={selectedMember.firstName}
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <span>{selectedMember.firstName.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <span
                      className={cn(
                        'absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-card',
                        selectedUserStatus === 'active' ? 'bg-green-500' : 'bg-muted-foreground/40',
                      )}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h2 className="text-base font-semibold truncate">
                        {`${selectedMember.firstName} ${selectedMember.lastName}`.trim()}
                      </h2>
                      <Badge variant="outline" className="text-[10px] shrink-0">
                        {getDisplayName(rolDe(selectedMember) || 'VIEWER')}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Mail className="w-3 h-3 shrink-0" />
                        <span className="truncate">{correoParaMostrar(selectedMember.email)}</span>
                      </span>
                      {selectedMember.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 shrink-0" />
                          {selectedMember.phone}
                        </span>
                      )}
                      {fechaDeAlta && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 shrink-0" />
                          {fechaDeAlta}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <Badge variant={selectedUserStatus === 'active' ? 'default' : 'secondary'} className="shrink-0 text-xs">
                  {selectedUserStatus === 'active' ? <UserCheck className="w-3 h-3 mr-1" /> : <Ban className="w-3 h-3 mr-1" />}
                  {selectedUserStatus === 'active'
                    ? t('playtelecom:users.status.active', { defaultValue: 'Activo' })
                    : t('playtelecom:users.status.inactive', { defaultValue: 'Inactivo' })}
                </Badge>
              </div>

              {/* Quick Actions */}
              {canEditSelectedUser && (
                <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-border/50">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetPassword}
                    className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-500/10 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                  >
                    <KeyRound className="w-3 h-3 mr-1" />
                    {t('playtelecom:users.resetPassword', { defaultValue: 'Enviar enlace de contraseña' })}
                  </Button>
                  {selectedMember.venues.length === 0 ? null : selectedUserStatus === 'active' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={abrirConfirmarDesactivar}
                      disabled={isSaving}
                      className="h-7 text-xs text-yellow-600 hover:text-yellow-700 hover:bg-yellow-500/10 dark:text-yellow-400 dark:hover:text-yellow-300 cursor-pointer"
                    >
                      <Ban className="w-3 h-3 mr-1" />
                      {t('playtelecom:users.deactivate', { defaultValue: 'Desactivar' })}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleStatusChange(true)}
                      disabled={isSaving}
                      className="h-7 text-xs text-green-600 hover:text-green-700 hover:bg-green-500/10 dark:text-green-400 dark:hover:text-green-300 cursor-pointer"
                    >
                      <UserCheck className="w-3 h-3 mr-1" />
                      {t('playtelecom:users.activate', { defaultValue: 'Activar' })}
                    </Button>
                  )}
                </div>
              )}
            </GlassCard>

            {/* Role Selection */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold">{t('playtelecom:users.detail.role', { defaultValue: 'Rol del Usuario' })}</h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    StaffRole.ADMIN,
                    StaffRole.MANAGER,
                    StaffRole.CASHIER,
                    StaffRole.WAITER,
                    StaffRole.KITCHEN,
                    StaffRole.HOST,
                    StaffRole.VIEWER,
                  ] as StaffRole[]
                ).map(role => {
                  const isSelected = editRole === role
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => {
                        if (!canEditSelectedUser) return
                        setEditRole(role)
                        setRolTocado(true)
                        setHasChanges(true)
                      }}
                      disabled={!canEditSelectedUser}
                      className={cn(
                        'relative flex flex-col items-center gap-1.5 p-3 rounded-xl border transition-all text-center cursor-pointer',
                        isSelected
                          ? 'border-primary bg-primary/10 ring-1 ring-primary'
                          : 'border-border/50 bg-card hover:border-border hover:bg-muted/30',
                        !canEditSelectedUser && 'opacity-50 cursor-not-allowed',
                      )}
                    >
                      {isSelected && (
                        <div className="absolute top-1.5 right-1.5">
                          <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                            <svg
                              className="w-2.5 h-2.5 text-primary-foreground"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={3}
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          </div>
                        </div>
                      )}
                      <span className={cn('text-xs font-medium', isSelected ? 'text-primary' : 'text-muted-foreground')}>
                        {getDisplayName(role)}
                      </span>
                    </button>
                  )
                })}
              </div>
              {canEditSelectedUser && esPropietarioDelNegocio(selectedMember) && (
                <p className="text-xs text-muted-foreground">
                  {t('playtelecom:users.ownerRoleHint', {
                    defaultValue:
                      'Es Propietario del negocio y entra a todas las tiendas. Con otro rol sólo entrará a las tiendas marcadas abajo.',
                  })}
                </p>
              )}
            </div>

            {/* Venue Assignment */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-muted-foreground" />
                <h4 className="text-sm font-medium">{t('playtelecom:users.venueAssignment', { defaultValue: 'Tiendas Asignadas' })}</h4>
                <Badge variant="secondary" className="ml-auto">
                  {editVenueIds.length}{' '}
                  {editVenueIds.length === 1
                    ? t('playtelecom:users.venueSingular', { defaultValue: 'tienda' })
                    : t('playtelecom:users.venuePlural', { defaultValue: 'tiendas' })}
                </Badge>
              </div>
              <GlassCard className="p-4">
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {allVenueOptions.length === 0 ? (
                    <div className="text-center py-4 text-muted-foreground">
                      <Store className="w-6 h-6 mx-auto mb-2 opacity-50" />
                      <p className="text-sm">{t('playtelecom:users.noVenuesAvailable', { defaultValue: 'No hay tiendas disponibles' })}</p>
                    </div>
                  ) : (
                    allVenueOptions.map((venue: { id: string; name: string }) => {
                      const isSelected = editVenueIds.includes(venue.id)
                      return (
                        <div
                          key={venue.id}
                          onClick={() => canEditSelectedUser && handleVenueToggle(venue.id)}
                          className={cn(
                            'flex items-center gap-3 p-2 rounded-md transition-colors cursor-pointer',
                            isSelected ? 'bg-primary/10' : 'hover:bg-muted/50',
                            !canEditSelectedUser && 'opacity-50 cursor-not-allowed',
                          )}
                        >
                          <Checkbox
                            checked={isSelected}
                            // El renglón ya cambia la sucursal con su onClick: sin esto, el clic en la casilla la cambiaba dos veces
                            // (marca y desmarca) y «Guardar» se prendía sin cambio (hz:fcd47470:D3). Igual que OrgInviteForm.
                            onClick={e => e.stopPropagation()}
                            onCheckedChange={() => canEditSelectedUser && handleVenueToggle(venue.id)}
                            disabled={!canEditSelectedUser}
                            className="cursor-pointer"
                          />
                          <p className="text-sm font-medium truncate">{venue.name}</p>
                        </div>
                      )
                    })
                  )}
                </div>
              </GlassCard>
            </div>

            {/* PIN Management */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-muted-foreground" />
                <h4 className="text-sm font-medium">PIN</h4>
              </div>
              <GlassCard className="p-4">
                {/* PIN actual: sólo «Mostrar» lo trae, y queda en la bitácora (hz:4f44541a:D2). Va aparte del campo «Nuevo PIN»:
                    ver el PIN no debe volverlo un cambio por guardar (Codex p1 #6). */}
                {orgId && selectedMember && (
                  <div className="mb-3 text-sm">
                    <p className="text-muted-foreground">
                      {t('playtelecom:users.pinActual', { defaultValue: 'PIN actual' })}{' '}
                      <span className="text-xs">
                        {t('playtelecom:users.pinSeTapa', { defaultValue: '· al mostrarlo, se tapa solo a los 30 segundos' })}
                      </span>
                    </p>
                    <div className="max-h-40 overflow-y-auto">
                      {tiendasDelPin(selectedMember).map(v => (
                        <div key={v.id} className="flex min-h-7 items-center justify-between gap-3">
                          <span className="truncate">{v.name ?? v.venueName}</span>
                          {!v.pin ? (
                            <span className="text-muted-foreground">{t('playtelecom:users.sinPin', { defaultValue: 'Sin PIN' })}</span>
                          ) : esDeSoporte && currentUserRole !== StaffRole.SUPERADMIN ? (
                            // El SERVIDOR no enseña el PIN de alguien de rango mayor (403): sin botón que truene.
                            <span className="font-mono tracking-widest">••••</span>
                          ) : (
                            <MostrarPin
                              key={`${selectedMember.id}:${v.id}:${updatePinMutation.submittedAt}`}
                              orgId={orgId}
                              staffId={selectedMember.id}
                              persona={`${selectedMember.firstName} ${selectedMember.lastName}`.trim()}
                              venueId={v.id}
                              tienda={v.name ?? v.venueName}
                              lectura={lecturaDeLaLista}
                              guardando={updatePinMutation.isPending && updatePinMutation.variables?.staffId === selectedMember.id}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <div className="relative w-[200px] shrink-0">
                    <Input
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      aria-label={t('playtelecom:users.pinNuevo', { defaultValue: 'Nuevo PIN' })}
                      placeholder={t('playtelecom:users.pinNuevo', { defaultValue: 'Nuevo PIN' })}
                      value={editPin}
                      onChange={e => {
                        setEditPin(soloDigitosDePin(e.target.value))
                        setHasChanges(true)
                      }}
                      disabled={!canEditSelectedUser}
                      className="h-12 text-base font-mono pr-10"
                    />
                    {editPin && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 p-0 cursor-pointer"
                        onClick={() => setShowPin(!showPin)}
                      >
                        {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('playtelecom:users.pinDescription', {
                      defaultValue: 'Para entrar en la terminal. Se guarda en todas sus tiendas; si lo dejas vacío, no cambia.',
                    })}
                  </p>
                </div>
                {motivoPin && <p className="mt-2 text-xs text-destructive">{motivoPin}</p>}
              </GlassCard>
            </div>

            {/* Employee Code (white-label only — used by PlayTelecom to assign
                internal IDs to promoters/supervisors) */}
            {isWhiteLabelOrg && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-muted-foreground" />
                  <h4 className="text-sm font-medium">{t('playtelecom:users.employeeCodeLabel', { defaultValue: 'ID Playtelecom' })}</h4>
                </div>
                <GlassCard className="p-4">
                  {/* hz:c2c36bfb:D2: en el celular el texto se apila debajo (antes aplastaba el campo a ~26 px), igual que «Nuevo PIN». */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <div className="w-full sm:max-w-[260px] sm:flex-1">
                      <Input
                        type="text"
                        maxLength={64}
                        placeholder={t('playtelecom:users.employeeCodePlaceholder', { defaultValue: 'Ej. PT-001' })}
                        value={editEmployeeCode}
                        onChange={e => {
                          setEditEmployeeCode(e.target.value)
                          setHasChanges(true)
                        }}
                        disabled={!canEditSelectedUser}
                        className="h-12 text-base font-mono"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('playtelecom:users.employeeCodeDescription', {
                        defaultValue: 'ID interno para identificar al colaborador (opcional)',
                      })}
                    </p>
                  </div>
                </GlassCard>
              </div>
            )}

            {/* Activity Log: si no cargó, el aviso con su motivo; nunca un «Sin actividad registrada» que no es cierto (hz:f65dda20:D5). */}
            <AvisoDeCarga
              query={activityQuery}
              hayDatos={activityQuery.data !== undefined}
              deUnRegistro
              motivoDelServidor={mensajeDelServidor4xx(activityQuery.error)}
            />
            {(!falloDeCarga(activityQuery) || activityQuery.data !== undefined) && (
              <AuditLogTerminal entries={auditLogEntries} maxHeight={240} isLoading={activityQuery.isLoading} />
            )}
          </div>
        )}
      </FullScreenModal>

      {/* Confirmación de «Desactivar» (hz:4f44541a:D8): queda abierta, con el botón apagado, hasta que el servidor contesta. */}
      {/* Mientras guarda no se cancela: cerrarla no detiene la baja y la dueña creería haberla cancelado (Codex r4 #1). */}
      <AlertDialog open={confirmarDesactivar} onOpenChange={abierta => !updateStatusMutation.isPending && setConfirmarDesactivar(abierta)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('team:dialogs.removeTitle', { defaultValue: '¿Desactivar miembro del equipo?' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('team:dialogs.removeDesc', {
                firstName: selectedMember?.firstName ?? '',
                lastName: selectedMember?.lastName ?? '',
                defaultValue: '¿Estás seguro de que deseas desactivar a {{firstName}} {{lastName}}?',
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
                handleStatusChange(false)
              }}
              disabled={isSaving}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {updateStatusMutation.isPending
                ? t('team:dialogs.deactivating', { defaultValue: 'Desactivando...' })
                : t('team:dialogs.deactivateConfirm', { defaultValue: 'Desactivar' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Invite Dialog */}
      {orgVenues.length > 0 && (
        <FullScreenModal
          open={showInviteDialog}
          onClose={() => {
            if (!isInviteSubmitting) setShowInviteDialog(false)
          }}
          title={t('team:header.inviteDialog.title', { defaultValue: 'Invitar Nuevo Miembro' })}
          contentClassName="bg-muted/30"
          actions={
            <Button
              onClick={() => inviteFormRef.current?.submit()}
              disabled={isInviteSubmitting || !isInviteFormValid}
              className="cursor-pointer"
            >
              {isInviteSubmitting ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
                  {t('team:invite.sending', { defaultValue: 'Enviando...' })}
                </>
              ) : (
                t('team:invite.sendButton', { defaultValue: 'Enviar Invitación' })
              )}
            </Button>
          }
        >
          <OrgInviteForm
            ref={inviteFormRef}
            orgId={orgId!}
            venues={allVenueOptions}
            onSuccess={handleInviteSuccess}
            onSubmitting={setIsInviteSubmitting}
            onValidChange={setIsInviteFormValid}
          />
        </FullScreenModal>
      )}
    </>
  )
}
