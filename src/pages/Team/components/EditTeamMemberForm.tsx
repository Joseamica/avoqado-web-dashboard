import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Save, Shield, Eye, EyeOff, Layers } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { useRoleConfig } from '@/hooks/use-role-config'
import { usePermissionSets } from '@/hooks/use-permission-sets'
import { StaffRole } from '@/types'
import teamService, { TeamMember, UpdateTeamMemberRequest } from '@/services/team.service'
import permissionSetService from '@/services/permissionSet.service'
import { motivoDelRechazo } from '@/lib/permissions/editorDePermisos'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { canViewSuperadminInfo, getRoleBadgeColor } from '@/utils/role-permissions'
import { soloDigitosDePin } from '@/utils/pin'
import { correoParaMostrar } from '@/utils/correoDeRelleno'

type EditTeamMemberFormData = {
  role?: StaffRole
  active?: boolean
  pin?: string
}

interface EditTeamMemberFormProps {
  venueId: string
  teamMember: TeamMember
  onSuccess: () => void
}

export default function EditTeamMemberForm({ venueId, teamMember, onSuccess }: EditTeamMemberFormProps) {
  const { t } = useTranslation('team')
  const { t: tCommon } = useTranslation()
  const { t: tPermisos } = useTranslation('settings')
  const { toast } = useToast()
  const { staffInfo, user, activeVenue } = useAuth()
  const { getDisplayName: getCustomRoleDisplayName } = useRoleConfig()

  const getRoleLabel = (role: StaffRole) => {
    if (role === StaffRole.SUPERADMIN && !canViewSuperadminInfo(staffInfo?.role)) {
      return 'Sistema'
    }
    return getCustomRoleDisplayName(role)
  }

  const editTeamMemberSchema = z.object({
    role: z.nativeEnum(StaffRole).optional(),
    active: z.boolean().optional(),
    pin: z
      .string()
      .min(4, t('edit.validation.pinMinLength'))
      .max(10, t('edit.validation.pinMaxLength'))
      .regex(/^\d+$/, t('edit.validation.pinOnlyDigits'))
      .refine(pin => pin.length !== 8, t('edit.validation.pinOcho'))
      .optional()
      .or(z.literal('')),
  })

  const ROLE_OPTIONS = [
    { value: StaffRole.ADMIN, label: getRoleLabel(StaffRole.ADMIN), description: t('edit.roles.adminDesc') },
    { value: StaffRole.MANAGER, label: getRoleLabel(StaffRole.MANAGER), description: t('edit.roles.managerDesc') },
    { value: StaffRole.WAITER, label: getRoleLabel(StaffRole.WAITER), description: t('edit.roles.waiterDesc') },
    { value: StaffRole.CASHIER, label: getRoleLabel(StaffRole.CASHIER), description: t('edit.roles.cashierDesc') },
    { value: StaffRole.KITCHEN, label: getRoleLabel(StaffRole.KITCHEN), description: t('edit.roles.kitchenDesc') },
    { value: StaffRole.HOST, label: getRoleLabel(StaffRole.HOST), description: t('edit.roles.hostDesc') },
    { value: StaffRole.VIEWER, label: getRoleLabel(StaffRole.VIEWER), description: t('edit.roles.viewerDesc') },
  ]
  const [showPin, setShowPin] = useState(false)
  const [selectedRole, setSelectedRole] = useState<StaffRole>(teamMember.role)
  const [isActive, setIsActive] = useState(teamMember.active)
  // El conjunto (hz:30cef9bc:D5, Codex r1–r7): lo GUARDADO es la ficha y el BORRADOR lo que la persona eligió en este formulario
  // (undefined = no lo tocó). Se ve el borrador encima de la ficha y, si lo tocó, se manda tal cual, sin compararlo con una ficha
  // que puede ir atrasada: así una ficha que cambia nunca devuelve lo de antes. Vive hasta cerrar el formulario; reenviarlo es
  // inofensivo (el servidor sólo anota en la Bitácora un cambio real).
  const [borrador, setBorrador] = useState<string | null | undefined>(undefined)
  const guardado = teamMember.permissionSetId ?? null
  const selectedPermissionSetId = borrador !== undefined ? borrador : guardado
  const conjuntoTocado = borrador !== undefined
  const conjuntoCambio = conjuntoTocado && borrador !== guardado // sólo para el aviso de que cambia los permisos

  // Fetch permission sets for the venue
  const { data: permissionSetsData } = usePermissionSets(venueId)
  const permissionSets = permissionSetsData?.data ?? []

  // Filter role options to hide SUPERADMIN from non-superadmin users
  const filteredRoleOptions = ROLE_OPTIONS.filter(option => option.value !== StaffRole.SUPERADMIN || canViewSuperadminInfo(staffInfo?.role))

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isDirty },
    reset,
  } = useForm<EditTeamMemberFormData>({
    resolver: zodResolver(editTeamMemberSchema),
    defaultValues: {
      role: teamMember.role,
      active: teamMember.active,
      pin: '',
    },
  })

  const watchedPin = watch('pin')

  useEffect(() => {
    setValue('role', selectedRole, { shouldDirty: true })
    setValue('active', isActive, { shouldDirty: true })
  }, [selectedRole, isActive, setValue])

  const updateMutation = useMutation({
    mutationFn: (data: UpdateTeamMemberRequest) => teamService.updateTeamMember(venueId, teamMember.id, data),
    onSuccess: data => {
      toast({
        title: t('edit.memberUpdated'),
        description: t('edit.memberUpdatedDesc', { firstName: teamMember.firstName, lastName: teamMember.lastName }),
      })
      reset({
        role: data.data.role,
        active: data.data.active,
        pin: '',
      })
      onSuccess()
    },
    onError: (error: any) => {
      const errorMessage = error.response?.data?.message || tCommon('common.error')
      toast({
        title: tCommon('common.error'),
        description: errorMessage,
        variant: 'destructive',
      })
      // Plan lleno: no se prendió. El interruptor regresa a como está guardado, para no decir «puede acceder» (hz:4f44541a:D15).
      if (error.response?.data?.code === 'SEAT_CAP_REACHED') setIsActive(teamMember.active)
    },
  })

  const queryClient = useQueryClient()
  const assignPermissionSetMutation = useMutation({
    mutationFn: (permissionSetId: string | null) => permissionSetService.assignToStaff(venueId, teamMember.id, permissionSetId),
    onSuccess: () => {
      // Ya quedó guardado: la ficha y la lista se recargan aunque lo que sigue (rol, PIN) falle (r3 #3)
      queryClient.invalidateQueries({ queryKey: ['team-member', venueId, teamMember.id] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
    },
    onError: (error: any) => {
      const errorMessage =
        motivoDelRechazo(error, p => formatPermissionLabel(p, tPermisos)) || error.response?.data?.message || tCommon('common.error')
      toast({
        title: tCommon('common.error'),
        description: errorMessage,
        variant: 'destructive',
      })
    },
  })

  const onSubmit = async (data: EditTeamMemberFormData) => {
    const updateData: UpdateTeamMemberRequest = {}
    const permissionSetChanged = conjuntoTocado

    if (data.role !== teamMember.role) {
      updateData.role = data.role
    }

    if (data.active !== teamMember.active) {
      updateData.active = data.active
    }

    if (data.pin && data.pin.trim() !== '') {
      updateData.pin = data.pin
    }

    const hasRoleChanges = Object.keys(updateData).length > 0

    // Only submit if there are actual changes
    if (!hasRoleChanges && !permissionSetChanged) {
      toast({
        title: t('edit.noChanges'),
        description: t('edit.noChangesDesc'),
      })
      return
    }

    // Assign permission set if changed
    if (permissionSetChanged) {
      try {
        await assignPermissionSetMutation.mutateAsync(selectedPermissionSetId)
      } catch {
        return // el aviso lo da su onError; no se sigue con el resto (Codex D5 r2 #4)
      }
    }

    // Update role/active/pin if changed
    if (hasRoleChanges) {
      updateMutation.mutate(updateData)
    } else {
      // Only permission set changed, trigger success directly
      toast({
        title: t('edit.memberUpdated'),
        description: t('edit.memberUpdatedDesc', { firstName: teamMember.firstName, lastName: teamMember.lastName }),
      })
      onSuccess()
    }
  }

  const selectedRoleInfo = filteredRoleOptions.find(option => option.value === selectedRole)

  // Un dueño no se apaga desde aquí; la dueña de la organización tampoco, aunque aquí tenga otro puesto (rango del servidor; Codex r3 #5, D3)
  // La dueña no se apaga aquí: ni la de esta sucursal ni la de la organización (con otra ficha aquí). Codex r3 #5 y r4 #2.
  // Dueña aunque su puesto aquí sea menor: el SERVIDOR rechaza cambiarle el rol o desactivarla desde una sucursal (hz:4ee4657b:D1).
  const esDuena = teamMember.role === StaffRole.OWNER || teamMember.effectiveRole === StaffRole.OWNER
  const canDeactivate = !esDuena

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <NoCerrarMientras guarda={updateMutation.isPending || assignPermissionSetMutation.isPending} />
      {/* Member Info Header */}
      <div className="flex items-center space-x-3 p-4 bg-muted rounded-lg">
        <div className="flex-1">
          <h3 className="font-semibold text-foreground">
            {teamMember.firstName} {teamMember.lastName}
          </h3>
          <p className="text-sm text-muted-foreground">{correoParaMostrar(teamMember.email, !!teamMember.pin)}</p>
        </div>
        <Badge variant="soft" className={getRoleBadgeColor(teamMember.role, staffInfo?.role)}>
          {getRoleLabel(teamMember.role)}
        </Badge>
      </div>

      {/* Role Selection */}
      <div className="space-y-2">
        <Label>{t('edit.role')}</Label>
        <Select
          onValueChange={value => setSelectedRole(value as StaffRole)}
          value={selectedRole}
          disabled={esDuena || teamMember.role === StaffRole.SUPERADMIN}
        >
          <SelectTrigger data-autofocus>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-w-[90vw] sm:max-w-md">
            {filteredRoleOptions.map(option => (
              <SelectItem key={option.value} value={option.value} disabled={option.value === StaffRole.SUPERADMIN}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.role && <p className="text-sm text-destructive">{errors.role.message}</p>}
        {selectedRoleInfo && selectedRole !== teamMember.role && (
          <div className="w-full max-w-full p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-md overflow-hidden">
            <p className="text-sm text-blue-800 dark:text-blue-200 break-words whitespace-normal overflow-wrap-anywhere">
              <strong className="font-semibold">{t('edit.newRole')}:</strong> <span className="inline">{selectedRoleInfo.description}</span>
            </p>
          </div>
        )}
        {(esDuena || teamMember.role === StaffRole.SUPERADMIN) && (
          <Alert>
            <Shield className="h-4 w-4" />
            <AlertDescription>
              {esDuena ? t('edit.cannotChangeOwnerRole') : t('edit.cannotChangeSuperadminRole')}
              {/* Con una sola sucursal, el menú no tiene cómo llegar al negocio: sin este botón no lo encontraría. */}
              {esDuena && activeVenue?.organizationId && isOrganizationOwner(user, activeVenue.organizationId) && (
                <Button variant="outline" size="sm" className="mt-3 flex w-fit" asChild>
                  <Link to={`/organizations/${activeVenue.organizationId}/team`}>{t('edit.goToBusinessTeam')}</Link>
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
      </div>

      {/* Permission Set */}
      {permissionSets.length > 0 && (
        <div className="space-y-2">
          <Label className="flex items-center gap-1.5">
            <Layers className="h-4 w-4" />
            {t('edit.permissionSet')}
          </Label>
          <Select
            disabled={updateMutation.isPending || assignPermissionSetMutation.isPending} // nada se elige a media guardada (r5, r6)
            value={selectedPermissionSetId ?? '_none'}
            onValueChange={value => {
              if (!value) return // el selector manda '' solo cuando su valor no está en la lista: no es una elección (Codex D5 r3 #1)
              const elegido = value === '_none' ? null : value
              setBorrador(elegido)
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-w-[90vw] sm:max-w-md">
              <SelectItem value="_none">{t('edit.permissionSetNone')}</SelectItem>
              {permissionSets.map(ps => (
                <SelectItem key={ps.id} value={ps.id}>
                  <span className="flex items-center gap-2">
                    {ps.color && (
                      <span className="inline-block h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: ps.color }} />
                    )}
                    {ps.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedPermissionSetId && conjuntoCambio && (
            <div className="w-full p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-md">
              <p className="text-sm text-amber-800 dark:text-amber-200">{t('edit.permissionSetOverride')}</p>
            </div>
          )}
        </div>
      )}

      {/* Status Toggle */}
      <div className="flex items-center justify-between p-4 border border-border rounded-lg">
        <div className="space-y-1">
          <Label className="text-base font-medium">{t('edit.memberStatus')}</Label>
          <p className="text-sm text-muted-foreground">{isActive ? t('edit.memberActive') : t('edit.memberInactive')}</p>
        </div>
        <Switch checked={isActive} onCheckedChange={setIsActive} disabled={!canDeactivate} />
      </div>
      {!canDeactivate && (
        <Alert>
          <Shield className="h-4 w-4" />
          <AlertDescription>{t('edit.cannotDeactivateOwner')}</AlertDescription>
        </Alert>
      )}

      {/* PIN Field */}
      <div className="space-y-2">
        <Label htmlFor="pin">{t('edit.changePin')}</Label>
        <div className="relative">
          <Input
            id="pin"
            type={showPin ? 'text' : 'password'}
            placeholder={t('edit.newPin')}
            className="pr-10"
            inputMode="numeric"
            autoComplete="off"
            {...register('pin', { setValueAs: soloDigitosDePin, onChange: e => (e.target.value = soloDigitosDePin(e.target.value)) })}
          />
          <button
            type="button"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            onClick={() => setShowPin(!showPin)}
          >
            {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {errors.pin && <p className="text-sm text-destructive">{errors.pin.message}</p>}
        {watchedPin && <p className="text-sm text-blue-600 dark:text-blue-400">{t('edit.newPinSet')}</p>}
      </div>

      {/* Performance Summary */}
      <div className="grid grid-cols-2 gap-4 p-4 bg-muted rounded-lg">
        <div className="text-center">
          <div className="text-2xl font-bold text-foreground">${teamMember.totalSales.toLocaleString()}</div>
          <div className="text-sm text-muted-foreground">{t('edit.totalSales')}</div>
        </div>
        <div className="text-center">
          <div className="text-2xl font-bold text-foreground">{teamMember.totalOrders}</div>
          <div className="text-sm text-muted-foreground">{t('edit.orders')}</div>
        </div>
      </div>

      {/* Submit Button */}
      <div className="flex justify-end space-x-3">
        <Button
          type="submit"
          disabled={(!isDirty && !conjuntoTocado) || updateMutation.isPending || assignPermissionSetMutation.isPending}
          className="min-w-[120px]"
        >
          {updateMutation.isPending || assignPermissionSetMutation.isPending ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
              {t('edit.saving')}
            </>
          ) : (
            <>
              <Save className="h-4 w-4 mr-2" />
              {t('edit.saveChanges')}
            </>
          )}
        </Button>
      </div>
    </form>
  )
}
