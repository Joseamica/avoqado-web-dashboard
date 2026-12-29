import { useState, useRef, useEffect, useImperativeHandle, forwardRef, useCallback } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Mail,
  AlertCircle,
  Smartphone,
  CheckCircle2,
  UserPlus,
  Info,
  Building2,
  AlertTriangle,
  Loader2,
  Copy,
  Shield,
  KeyRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/context/AuthContext'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { useRoleConfig } from '@/hooks/use-role-config'
import { StaffRole } from '@/types'
import teamService, { InviteTeamMemberRequest, InviteType, PinConflict } from '@/services/team.service'
import { getTeam } from '@/services/storesAnalysis.service'
import { resetPassword as fijarContrasenaComoSuperadmin } from '@/services/superadmin-staff.service'
import { cn } from '@/lib/utils'
import { useWhiteLabelConfig } from '@/hooks/useWhiteLabelConfig'
import { RoleAccessPreview } from './RoleAccessPreview'
import { motivoPinInvalido, soloDigitosDePin } from '@/utils/pin'

type InviteTeamMemberFormData = InviteTeamMemberRequest

export interface InviteTeamMemberFormRef {
  submit: () => void
}

interface InviteTeamMemberFormProps {
  venueId: string
  onSuccess: () => void
  onLoadingChange?: (isLoading: boolean) => void
  onValidChange?: (isValid: boolean) => void
  /**
   * Called when the backend rejects the invite with HTTP 403 + code
   * `SEAT_CAP_REACHED` (the venue is at its plan's seat cap). The parent shows the
   * upsell instead of a generic error toast. `mensaje` is the server's: it names the plan.
   * Without this prop, the usual error toast says that same message.
   */
  onSeatCapReached?: (mensaje: string) => void
  /**
   * «Agregar al equipo»: una sola forma, sin elegir tipo. El PIN o el correo que se escriba decide si entra por la
   * terminal o por invitación. Sólo Teams y OrganizationTeam lo piden; la forma a la medida sigue con las dos tarjetas.
   */
  unaSolaForma?: boolean
  /** Cómo va a entrar según lo escrito (sólo con `unaSolaForma`): el botón de la página cambia de texto con esto. */
  onModoChange?: (modo: ModoDeAcceso) => void
}

/** `ambos` y `ninguno` no se pueden enviar. */
export type ModoDeAcceso = 'pin' | 'correo' | 'ambos' | 'ninguno'

type TestCredentials = {
  username: string
  password: string
}

type PendingInviteMeta = {
  usedFakeEmail: boolean
  originalEmail: string
  normalizedEmail: string
} | null

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const isValidEmailAddress = (value: string): boolean => EMAIL_PATTERN.test(value.trim())

const buildSuperadminTestEmail = (value: string): string => {
  const base = value
    .trim()
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')

  const safeLocalPart = base || 'test.user'
  const uniqueSuffix = Date.now().toString(36)
  return `${safeLocalPart}.${uniqueSuffix}@example.com`
}

/**
 * Contraseña para un usuario de PRUEBA (sólo SUPERADMIN, correo ficticio). Decisión B (24-sep): el
 * restablecimiento del dueño ya no devuelve contraseñas, así que el superadmin la elige y la fija con su
 * propia ruta (`/superadmin/staff/:id/reset-password`).
 */
const generarContrasenaDePrueba = (): string => {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, b => alfabeto[b % alfabeto.length]).join('')
}

const extractTestCredentialsFromResponse = (payload: Record<string, any>, fallbackUsername: string): TestCredentials | null => {
  const nestedCredentials =
    payload.testCredentials || payload.credentials || payload.loginCredentials || payload.generatedCredentials || payload.userCredentials

  const usernameCandidate =
    nestedCredentials?.username ||
    nestedCredentials?.email ||
    payload.username ||
    payload.email ||
    payload.user?.email ||
    payload.staff?.email ||
    payload.invitation?.email ||
    fallbackUsername

  const passwordCandidate =
    nestedCredentials?.password ||
    nestedCredentials?.temporaryPassword ||
    payload.temporaryPassword ||
    payload.tempPassword ||
    payload.generatedPassword ||
    payload.password

  if (!passwordCandidate) {
    return null
  }

  return {
    username: String(usernameCandidate || fallbackUsername),
    password: String(passwordCandidate),
  }
}

// Define schema creation function outside component to avoid recreation
const createInviteSchema = (t: (key: string) => string, inviteType: InviteType, allowFakeEmailForSuperadmin: boolean) =>
  z.object({
    email:
      inviteType === 'email'
        ? allowFakeEmailForSuperadmin
          ? z.string().min(1, t('invite.validation.emailRequired'))
          : z.string().email(t('invite.validation.emailFormat')).min(1, t('invite.validation.emailRequired'))
        : z.string().optional(),
    firstName: z.string().min(1, t('invite.validation.firstNameRequired')).max(50, t('invite.validation.firstNameMax')),
    lastName: z.string().min(1, t('invite.validation.lastNameRequired')).max(50, t('invite.validation.lastNameMax')),
    role: z.nativeEnum(StaffRole, { required_error: t('invite.validation.roleRequired') }),
    message: z.string().max(500, t('invite.validation.messageMax')).optional(),
    pin:
      inviteType === 'tpv-only'
        ? z.string().superRefine((pin, ctx) => {
            const motivo = motivoPinInvalido(pin, { formato: t('invite.validation.pinFormat'), ocho: t('invite.validation.pinOcho') })
            if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
          })
        : z.string().optional(),
    type: z.enum(['email', 'tpv-only']).optional(),
    inviteToAllVenues: z.boolean().optional(),
  })

// «Agregar al equipo»: PIN y correo son opcionales por separado; que haya exactamente uno lo decide `modo` en el componente.
const createSchemaUnaForma = (t: (key: string) => string, allowFakeEmail: boolean) =>
  z
    .object({
      email: z.string().optional(),
      firstName: z.string().min(1, t('invite.validation.firstNameRequired')).max(50, t('invite.validation.firstNameMax')),
      lastName: z.string().min(1, t('invite.validation.lastNameRequired')).max(50, t('invite.validation.lastNameMax')),
      role: z.nativeEnum(StaffRole, { required_error: t('invite.validation.roleRequired') }),
      message: z.string().optional(),
      pin: z.string().optional(),
      type: z.enum(['email', 'tpv-only']).optional(),
      inviteToAllVenues: z.boolean().optional(),
    })
    .superRefine((datos, ctx) => {
      // El mensaje viaja sólo en la invitación por correo: sin correo no se valida (quedaba escondido y apagaba el botón).
      if (datos.email && (datos.message?.length ?? 0) > 500) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['message'], message: t('invite.validation.messageMax') })
      }
      if (datos.pin) {
        const motivo = motivoPinInvalido(datos.pin, { formato: t('invite.validation.pinFormat'), ocho: t('invite.validation.pinOcho') })
        if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pin'], message: motivo })
      }
      if (datos.email && !allowFakeEmail && !isValidEmailAddress(datos.email)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['email'], message: t('invite.validation.emailFormat') })
      }
    })

const InviteTeamMemberForm = forwardRef<InviteTeamMemberFormRef, InviteTeamMemberFormProps>(
  ({ venueId, onSuccess, onLoadingChange, onValidChange, onSeatCapReached, unaSolaForma = false, onModoChange }, ref) => {
    const { t } = useTranslation('team')
    const { t: tCommon } = useTranslation()
    const { toast } = useToast()
    const queryClient = useQueryClient()
    const { user, staffInfo, allVenues, activeVenue } = useAuth()
    const [selectedRole, setSelectedRole] = useState<StaffRole | undefined>()
    const [showResendDialog, setShowResendDialog] = useState(false)
    const [pendingResendEmail, setPendingResendEmail] = useState<string | null>(null)
    const pendingInvitationIdRef = useRef<string | null>(null)
    const pendingInviteMetaRef = useRef<PendingInviteMeta>(null)
    const [pinConflicts, setPinConflicts] = useState<(PinConflict & { newPin: string; resolved: boolean; saving: boolean })[]>([])
    const [showPinConflictsDialog, setShowPinConflictsDialog] = useState(false)
    const [conflictSummary, setConflictSummary] = useState<{ total: number; assigned: number } | null>(null)
    const [showTestCredentialsDialog, setShowTestCredentialsDialog] = useState(false)
    const [testCredentials, setTestCredentials] = useState<TestCredentials | null>(null)
    // Invitación NUEVA de prueba: la cuenta no existe hasta que se acepta, así que no hay contraseña que
    // fijar. Se entrega el enlace de la invitación (el servidor sólo lo da si el correo no salió) para
    // crear la contraseña por el camino normal de aceptación — sin puerta trasera.
    const [testInviteLink, setTestInviteLink] = useState<string | null>(null)
    const [copiedField, setCopiedField] = useState<'username' | 'password' | 'link' | null>(null)
    const { getDisplayName: getRoleDisplayName, isRoleActive } = useRoleConfig()
    const [tipoManual, setInviteType] = useState<InviteType>('email')
    // Candado síncrono contra el doble clic: `isPending` tarda un render en apagar el botón.
    const enviandoRef = useRef(false)
    const [inviteToAllVenues, setInviteToAllVenues] = useState(false)
    const [requirePin, setRequirePin] = useState(false)
    const { isWhiteLabelEnabled, enabledFeatures } = useWhiteLabelConfig()
    const isSuperadmin = (staffInfo?.role || user?.role) === StaffRole.SUPERADMIN
    const allowFakeEmailForSuperadmin = isSuperadmin && (unaSolaForma || tipoManual === 'email')

    // hz:f65dda20:D3 · «Propietario» y «Dar acceso a todos los establecimientos» los da sólo el dueño de la ORGANIZACIÓN o un
    // superadmin, la misma regla que el SERVIDOR: ser dueña de UNA sucursal no basta (antes así se creaban dueños de toda la org).
    const orgDeLaSucursal = allVenues.find(v => v.id === venueId)?.organizationId ?? activeVenue?.organizationId
    const canInviteAsOwner = isOrganizationOwner(user, orgDeLaSucursal)
    // La dueña de una sucursal antes veía las dos opciones: se le dice por qué ya no y a quién pedírselo.
    const veAvisoDeDueno = !canInviteAsOwner && (staffInfo?.role || user?.role) === StaffRole.OWNER

    const ALL_ROLE_OPTIONS = [
      // OWNER option only visible for OWNER/SUPERADMIN users
      ...(canInviteAsOwner
        ? [
            {
              value: StaffRole.OWNER,
              label: getRoleDisplayName(StaffRole.OWNER),
              description: t('edit.roles.ownerDesc', { defaultValue: 'Control total del negocio y todas las sucursales' }),
            },
          ]
        : []),
      { value: StaffRole.ADMIN, label: getRoleDisplayName(StaffRole.ADMIN), description: t('edit.roles.adminDesc') },
      { value: StaffRole.MANAGER, label: getRoleDisplayName(StaffRole.MANAGER), description: t('edit.roles.managerDesc') },
      { value: StaffRole.WAITER, label: getRoleDisplayName(StaffRole.WAITER), description: t('edit.roles.waiterDesc') },
      { value: StaffRole.CASHIER, label: getRoleDisplayName(StaffRole.CASHIER), description: t('edit.roles.cashierDesc') },
      { value: StaffRole.KITCHEN, label: getRoleDisplayName(StaffRole.KITCHEN), description: t('edit.roles.kitchenDesc') },
      { value: StaffRole.HOST, label: getRoleDisplayName(StaffRole.HOST), description: t('edit.roles.hostDesc') },
      { value: StaffRole.VIEWER, label: getRoleDisplayName(StaffRole.VIEWER), description: t('edit.roles.viewerDesc') },
    ]

    // Filter out roles that are marked as inactive in the venue's role config
    const ROLE_OPTIONS = ALL_ROLE_OPTIONS.filter(option => isRoleActive(option.value))

    const {
      register,
      handleSubmit,
      setValue,
      getValues,
      watch,
      formState: { errors, isValid },
      reset,
    } = useForm<InviteTeamMemberFormData>({
      resolver: zodResolver(
        unaSolaForma
          ? createSchemaUnaForma(t, allowFakeEmailForSuperadmin)
          : createInviteSchema(t, tipoManual, allowFakeEmailForSuperadmin),
      ),
      // onTouched: `isValid` se actualiza al escribir, y el error no sale antes de terminar el campo. Con onBlur el botón seguía apagado con
      // el último campo enfocado: el clic sólo quitaba el foco y no enviaba.
      mode: 'onTouched',
      defaultValues: {
        type: 'email',
      },
    })

    // Con una sola forma, lo escrito decide el tipo; el PIN y el correo se leen vivos.
    const pinEscrito = (watch('pin') ?? '').trim()
    const correoEscrito = (watch('email') ?? '').trim()
    const modo: ModoDeAcceso = pinEscrito && correoEscrito ? 'ambos' : pinEscrito ? 'pin' : correoEscrito ? 'correo' : 'ninguno'
    const inviteType: InviteType = unaSolaForma ? (modo === 'correo' ? 'email' : 'tpv-only') : tipoManual

    // Reset form when invite type changes (con una sola forma no: borraría lo que se está escribiendo)
    useEffect(() => {
      if (unaSolaForma) return
      reset({ type: inviteType })
      setSelectedRole(undefined)
    }, [inviteType, reset, unaSolaForma])

    useEffect(() => {
      if (unaSolaForma) onModoChange?.(modo)
    }, [modo, onModoChange, unaSolaForma])

    const finalizeInviteSuccess = useCallback(() => {
      reset({ type: inviteType })
      setSelectedRole(undefined)
      setInviteToAllVenues(false)
      pendingInviteMetaRef.current = null
      onSuccess()
    }, [inviteType, onSuccess, reset])

    const resolveSuperadminTestCredentials = useCallback(
      async (payload: Record<string, any>, fallbackEmail: string): Promise<TestCredentials | null> => {
        const ensureTestUserIsActive = async (email: string): Promise<{ userId: string; username: string } | null> => {
          const teamData = await getTeam(venueId)
          const createdMember = teamData.team.find(member => (member.email || '').toLowerCase() === email.toLowerCase())

          if (!createdMember?.id) {
            return null
          }

          const currentVenueMembership = createdMember.venues.find(venue => venue.id === venueId) || createdMember.venues[0]

          if (currentVenueMembership && !currentVenueMembership.active) {
            await teamService.updateTeamMember(venueId, currentVenueMembership.staffVenueId, { active: true })
          }

          return {
            userId: createdMember.id,
            username: createdMember.email || email,
          }
        }

        let discoveredUser: { userId: string; username: string } | null = null
        try {
          discoveredUser = await ensureTestUserIsActive(fallbackEmail)
        } catch {
          discoveredUser = null
        }

        const extracted = extractTestCredentialsFromResponse(payload, discoveredUser?.username || fallbackEmail)
        if (extracted) {
          return extracted
        }

        const candidateUserId =
          payload.userId || payload.staffId || payload.staff?.id || payload.user?.id || payload.member?.id || discoveredUser?.userId

        if (candidateUserId) {
          try {
            const password = generarContrasenaDePrueba()
            await fijarContrasenaComoSuperadmin(String(candidateUserId), password)
            return {
              username: discoveredUser?.username || fallbackEmail,
              password,
            }
          } catch {
            // Fallback below
          }
        }

        if (!discoveredUser) {
          return null
        }

        try {
          const password = generarContrasenaDePrueba()
          await fijarContrasenaComoSuperadmin(discoveredUser.userId, password)
          return {
            username: discoveredUser.username,
            password,
          }
        } catch {
          return null
        }
      },
      [venueId],
    )

    const copyCredentialField = useCallback(
      async (field: 'username' | 'password' | 'link') => {
        const valor = field === 'link' ? testInviteLink : testCredentials?.[field]
        if (!valor) return

        await navigator.clipboard.writeText(valor)
        setCopiedField(field)
        setTimeout(() => setCopiedField(current => (current === field ? null : current)), 1500)
      },
      [testCredentials, testInviteLink],
    )

    // Notify parent of validity changes
    const puedeEnviar = unaSolaForma ? isValid && (modo === 'pin' || modo === 'correo') : isValid
    useEffect(() => {
      onValidChange?.(puedeEnviar)
    }, [puedeEnviar, onValidChange])

    const inviteMutation = useMutation({
      mutationFn: (data: InviteTeamMemberRequest) => teamService.inviteTeamMember(venueId, data),
      onSettled: () => {
        enviandoRef.current = false
      },
      onSuccess: async data => {
        const pendingMeta = pendingInviteMetaRef.current

        if (data.isTPVOnly) {
          toast({
            title: t('invite.tpvOnlyCreated', { defaultValue: 'Miembro TPV creado' }),
            description:
              data.venuesAssigned && data.venuesAssigned > 1
                ? t('invite.tpvOnlyCreatedAllVenues', {
                    defaultValue: '{{name}} fue asignado a {{count}} venues.',
                    name: `${getValues('firstName')} ${getValues('lastName')}`,
                    count: data.venuesAssigned,
                  })
                : t('invite.tpvOnlyCreatedDesc', {
                    defaultValue: '{{name}} ahora puede acceder a la TPV con su PIN.',
                    name: `${getValues('firstName')} ${getValues('lastName')}`,
                  }),
          })
          queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })

          // Handle PIN conflicts
          if (data.pinConflicts && data.pinConflicts.length > 0) {
            setPinConflicts(data.pinConflicts.map(c => ({ ...c, newPin: '', resolved: false, saving: false })))
            setConflictSummary({
              total: data.venuesAssigned || 0,
              assigned: (data.venuesAssigned || 0) - data.pinConflicts.length,
            })
            setShowPinConflictsDialog(true)
            // Don't close the parent modal yet — let user resolve conflicts first
            return
          }
        } else {
          toast({
            title: t('invite.invitationSent'),
            description: t('invite.invitationSentDesc', { email: data.invitation.email }),
          })
        }

        if (isSuperadmin && pendingMeta?.usedFakeEmail) {
          const credentials = await resolveSuperadminTestCredentials(data as unknown as Record<string, any>, pendingMeta.normalizedEmail)

          if (credentials) {
            setTestCredentials(credentials)
            setCopiedField(null)
            setShowTestCredentialsDialog(true)
            return
          }

          const enlace = (data as { inviteLink?: string | null }).inviteLink
          if (enlace) {
            setTestInviteLink(enlace)
            setCopiedField(null)
            setShowTestCredentialsDialog(true)
            return
          }

          toast({
            title: t('invite.testCredentialsUnavailableTitle', { defaultValue: 'Invitación de prueba creada' }),
            description: t('invite.testCredentialsUnavailableDesc', {
              defaultValue: 'No se recibieron credenciales temporales. La invitación se creó con {{email}}.',
              email: pendingMeta.normalizedEmail,
            }),
          })
        }

        finalizeInviteSuccess()
      },
      onError: (error: any) => {
        const pendingMeta = pendingInviteMetaRef.current
        const errorMessage = error.response?.data?.message || ''
        const invitationId = error.response?.data?.existingInvitationId

        // Seat cap: surface the upsell instead of a generic error, if the parent has one (else, the toast below).
        if (onSeatCapReached && error.response?.status === 403 && error.response?.data?.code === 'SEAT_CAP_REACHED') {
          pendingInviteMetaRef.current = null
          onSeatCapReached(errorMessage)
          return
        }

        if (errorMessage.includes('pending invitation') || errorMessage.includes('invitación pendiente')) {
          pendingInvitationIdRef.current = invitationId || null
          setPendingResendEmail(error.response?.data?.email || pendingMeta?.normalizedEmail || null)
          pendingInviteMetaRef.current = null
          setShowResendDialog(true)
          return
        }

        pendingInviteMetaRef.current = null
        toast({
          title: tCommon('error'),
          description: errorMessage || t('invite.invitationError'),
          variant: 'destructive',
        })
      },
    })

    const resendInvitationMutation = useMutation({
      mutationFn: (invitationId: string) => teamService.resendInvitation(venueId, invitationId),
      onSuccess: () => {
        toast({
          title: t('toasts.invitationResent'),
          description: t('toasts.invitationResentDesc'),
        })
        queryClient.invalidateQueries({ queryKey: ['team-invitations', venueId] })
        reset()
        setSelectedRole(undefined)
        setShowResendDialog(false)
        setPendingResendEmail(null)
        pendingInvitationIdRef.current = null
        onSuccess()
      },
      onError: (error: any) => {
        toast({
          title: tCommon('error'),
          description: error.response?.data?.message || t('toasts.invitationResendError'),
          variant: 'destructive',
        })
        setShowResendDialog(false)
      },
    })

    // Notify parent of loading changes. Reenviar la pendiente también cierra la ventana al contestar.
    const [buscandoPendiente, setBuscandoPendiente] = useState(false)
    const ocupado = inviteMutation.isPending || buscandoPendiente || resendInvitationMutation.isPending
    useEffect(() => {
      onLoadingChange?.(ocupado)
    }, [ocupado, onLoadingChange])

    const onSubmit = (data: InviteTeamMemberFormData) => {
      if (enviandoRef.current) return
      if (unaSolaForma) {
        if (modo !== 'pin' && modo !== 'correo') return
        enviandoRef.current = true
        const todosLosEstablecimientos =
          selectedRole && [StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER].includes(selectedRole) ? { inviteToAllVenues } : {}
        const base = { firstName: data.firstName, lastName: data.lastName, role: data.role, ...todosLosEstablecimientos }
        if (modo === 'pin') {
          // Sólo PIN: entra por la terminal y el POS. Sin correo en la petición.
          inviteMutation.mutate({ ...base, type: 'tpv-only', pin: (data.pin ?? '').trim() })
          return
        }
        const rawCorreo = (data.email || '').trim()
        const correoFalso = isSuperadmin && !isValidEmailAddress(rawCorreo)
        const correo = correoFalso ? buildSuperadminTestEmail(rawCorreo) : rawCorreo.toLowerCase()
        pendingInviteMetaRef.current = { usedFakeEmail: correoFalso, originalEmail: rawCorreo, normalizedEmail: correo }
        const mensaje = (data.message || '').trim()
        // Sólo correo: invitación. La petición NO lleva `pin` (ni vacío).
        inviteMutation.mutate({
          ...base,
          type: 'email',
          email: correo,
          ...(mensaje ? { message: mensaje } : {}),
          ...(requirePin ? { requirePin: true } : {}),
          ...(correoFalso ? { allowFakeEmail: true, generateTestCredentials: true, testInvite: true } : {}),
        })
        return
      }
      enviandoRef.current = true
      const rawEmail = (data.email || '').trim()
      const shouldNormalizeFakeEmail = inviteType === 'email' && isSuperadmin && rawEmail.length > 0 && !isValidEmailAddress(rawEmail)

      const normalizedEmail = shouldNormalizeFakeEmail ? buildSuperadminTestEmail(rawEmail) : rawEmail.toLowerCase()

      pendingInviteMetaRef.current =
        inviteType === 'email'
          ? {
              usedFakeEmail: shouldNormalizeFakeEmail,
              originalEmail: rawEmail,
              normalizedEmail,
            }
          : null

      inviteMutation.mutate({
        ...data,
        email: inviteType === 'email' ? normalizedEmail : undefined,
        type: inviteType,
        inviteToAllVenues:
          selectedRole && [StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER].includes(selectedRole) ? inviteToAllVenues : undefined,
        requirePin: inviteType === 'email' && requirePin ? true : undefined,
        allowFakeEmail: shouldNormalizeFakeEmail || undefined,
        generateTestCredentials: shouldNormalizeFakeEmail || undefined,
        testInvite: shouldNormalizeFakeEmail || undefined,
      })
    }

    // Expose submit function to parent via ref
    useImperativeHandle(ref, () => ({
      submit: () => handleSubmit(onSubmit)(),
    }))

    const handleRoleChange = (role: StaffRole) => {
      setSelectedRole(role)
      setValue('role', role, { shouldValidate: true })
      // Reset "invite to all venues" when changing to a role below ADMIN
      if (![StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER].includes(role)) {
        setInviteToAllVenues(false)
      }
    }

    const handleResendConfirm = async () => {
      if (pendingInvitationIdRef.current) {
        resendInvitationMutation.mutate(pendingInvitationIdRef.current)
      } else {
        setBuscandoPendiente(true)
        try {
          const response = await teamService.getPendingInvitations(venueId)
          const email = pendingResendEmail || getValues('email')
          const existingInvitation = response.data.find(inv => inv.email === email)

          if (existingInvitation) {
            resendInvitationMutation.mutate(existingInvitation.id)
          } else {
            toast({
              title: tCommon('error'),
              description: t('invite.invitationNotFound'),
              variant: 'destructive',
            })
            setShowResendDialog(false)
          }
        } catch (_error) {
          toast({
            title: tCommon('error'),
            description: t('invite.invitationError'),
            variant: 'destructive',
          })
          setShowResendDialog(false)
        } finally {
          setBuscandoPendiente(false)
        }
      }
    }

    const selectedRoleInfo = ROLE_OPTIONS.find(option => option.value === selectedRole)

    // Nombre, apellido y rol (con su descripción y «todos los establecimientos»): iguales en las dos formas.
    const nombreYRol = (
      <>
        {/* Name Fields */}
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="firstName">{t('invite.firstNameLabel')} *</Label>
            <Input id="firstName" placeholder={t('invite.firstNamePlaceholder')} className="h-12 text-base" {...register('firstName')} />
            {errors.firstName && <p className="text-sm text-destructive">{errors.firstName.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="lastName">{t('invite.lastNameLabel')} *</Label>
            <Input id="lastName" placeholder={t('invite.lastNamePlaceholder')} className="h-12 text-base" {...register('lastName')} />
            {errors.lastName && <p className="text-sm text-destructive">{errors.lastName.message}</p>}
          </div>
        </div>

        {/* Role Selection */}
        <div className="space-y-2">
          <Label>{t('invite.roleLabel')} *</Label>
          <Select onValueChange={handleRoleChange} value={selectedRole}>
            <SelectTrigger data-tour="team-invite-role" className="h-12 text-base">
              <SelectValue placeholder={t('invite.roleSelectPlaceholder')} />
            </SelectTrigger>
            <SelectContent className="max-w-[90vw] sm:max-w-md">
              {ROLE_OPTIONS.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errors.role && <p className="text-sm text-destructive">{errors.role.message}</p>}
          {selectedRoleInfo && (
            <div className="w-full p-3 bg-muted rounded-lg">
              <p className="text-sm text-muted-foreground">
                <strong className="font-medium text-foreground">{selectedRoleInfo.label}:</strong> {selectedRoleInfo.description}
              </p>
            </div>
          )}

          {veAvisoDeDueno && (
            <p className="text-xs text-muted-foreground">
              {t('invite.soloDuenoDeLaOrg', {
                defaultValue:
                  'Para invitar a otro Propietario o dar acceso a todas las sucursales, pídeselo al dueño del negocio.',
              })}
            </p>
          )}

          {/* Todas las sucursales: sólo dueño o administrador, que es desde donde el SERVIDOR la aplica (con gerente no surtía efecto),
              y sólo si quien invita es dueño del negocio (hz:f65dda20:D3) */}
          {canInviteAsOwner && selectedRole && [StaffRole.OWNER, StaffRole.ADMIN].includes(selectedRole) && allVenues.length > 1 && (
            <div className="mt-4 p-4 rounded-xl border border-primary/20 bg-primary/5">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="inviteToAllVenues"
                  checked={inviteToAllVenues}
                  onCheckedChange={checked => setInviteToAllVenues(checked === true)}
                  className="mt-0.5"
                />
                <div className="flex-1">
                  <label htmlFor="inviteToAllVenues" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" />
                    {t('invite.inviteToAllVenues', { defaultValue: 'Dar acceso a todas las sucursales' })}
                  </label>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('invite.inviteToAllVenuesDesc', {
                      defaultValue: 'El miembro tendrá acceso como {{role}} a las {{count}} sucursales del negocio.',
                      role: getRoleDisplayName(selectedRole),
                      count: allVenues.length,
                    })}
                  </p>
                  {selectedRole !== StaffRole.OWNER && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1.5 flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" />
                      {t('invite.inviteToAllVenuesNote', {
                        defaultValue: 'Si la persona ya tiene un rol más alto en alguna sucursal, se mantendrá el rol más alto.',
                      })}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* White-Label Feature Access Preview */}
          {selectedRole && isWhiteLabelEnabled && enabledFeatures.length > 0 && (
            <RoleAccessPreview role={selectedRole} enabledFeatures={enabledFeatures} />
          )}
        </div>
      </>
    )

    const nombrePersona = (watch('firstName') ?? '').trim() || t('invite.una.laPersona')

    const formaUnica = (
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <div className="rounded-2xl border border-border/50 bg-card p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 rounded-xl bg-blue-500/10">
              <Info className="h-5 w-5 text-blue-500" />
            </div>
            <h3 className="font-semibold">{t('invite.una.sectionPersona')}</h3>
          </div>
          <div className="space-y-4">{nombreYRol}</div>
        </div>

        <div className="rounded-2xl border border-border/50 bg-card p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 rounded-xl bg-primary/10">
              <KeyRound className="h-5 w-5 text-primary" />
            </div>
            <h3 className="font-semibold">{t('invite.una.sectionAcceso')}</h3>
          </div>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pin">{t('invite.una.pinLabel')}</Label>
              <Input
                id="pin"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={t('invite.pinPlaceholder', { defaultValue: '4-10 dígitos' })}
                className="h-12 text-base"
                autoComplete="off"
                {...register('pin', { setValueAs: soloDigitosDePin, onChange: e => (e.target.value = soloDigitosDePin(e.target.value)) })}
              />
              {errors.pin && <p className="text-sm text-destructive">{errors.pin.message}</p>}
              <p className="text-xs text-muted-foreground">{t('invite.una.pinHelp')}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">{t('invite.una.emailLabel')}</Label>
              <Input
                id="email"
                data-tour="team-invite-email"
                type={allowFakeEmailForSuperadmin ? 'text' : 'email'}
                placeholder={t('invite.emailPlaceholder')}
                className="h-12 text-base"
                {...register('email')}
              />
              {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
              <p className="text-xs text-muted-foreground">{t('invite.una.emailHelp')}</p>
              {allowFakeEmailForSuperadmin && (
                <div className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
                  <p className="text-xs font-medium bg-linear-to-r from-amber-400 to-pink-500 bg-clip-text text-transparent flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-amber-400" />
                    {t('invite.superadminFakeEmailHint', {
                      defaultValue:
                        'SUPERADMIN: puedes usar correo de prueba. Si no es válido, se convertirá automáticamente a un correo interno.',
                    })}
                  </p>
                </div>
              )}
            </div>

            {modo === 'ambos' && (
              <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                <p className="text-sm">{t('invite.una.ambos')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setValue('email', '', { shouldValidate: true })}>
                    {t('invite.una.quitarCorreo')}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setValue('pin', '', { shouldValidate: true })}>
                    {t('invite.una.quitarPin')}
                  </Button>
                </div>
              </div>
            )}

            {modo === 'ninguno' && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                {t('invite.una.ninguno')}
              </p>
            )}

            {modo === 'correo' && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="message">{t('invite.una.mensajeLabel')}</Label>
                  <Textarea
                    id="message"
                    placeholder={t('invite.messagePlaceholder')}
                    rows={3}
                    className="text-base resize-none"
                    {...register('message')}
                  />
                  {errors.message && <p className="text-sm text-destructive">{errors.message.message}</p>}
                </div>
                <div className="flex items-center justify-between gap-4">
                  <label htmlFor="requirePin" className="text-sm font-medium cursor-pointer">
                    {t('invite.una.pedirPin')}
                  </label>
                  <Switch id="requirePin" checked={requirePin} onCheckedChange={setRequirePin} />
                </div>
              </>
            )}
          </div>
        </div>

        {(modo === 'pin' || modo === 'correo') && (
          <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-2">
            <h3 className="font-semibold">{t('invite.una.resumenTitulo', { name: nombrePersona })}</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              {modo === 'pin' ? (
                <>
                  <li>{t('invite.una.resumenPinTerminal')}</li>
                  <li>{t('invite.una.resumenPinPos')}</li>
                  <li>{t('invite.una.resumenPinPanel')}</li>
                </>
              ) : (
                <>
                  <li>{t('invite.una.resumenCorreoPanel', { email: correoEscrito.toLowerCase() })}</li>
                  <li>{requirePin ? t('invite.una.resumenCorreoConPin') : t('invite.una.resumenCorreoSinPin')}</li>
                  {/* Decisión A del founder (30-nov): al aceptar, sólo la asignación activa conserva su PIN. */}
                  <li>{t('invite.una.resumenCorreoPinesPrevios')}</li>
                </>
              )}
            </ul>
          </div>
        )}
      </form>
    )

    return (
      <>
        {unaSolaForma ? (
          formaUnica
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            {/* Invite Type Toggle Card */}
            <div className="rounded-2xl border border-border/50 bg-card p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-xl bg-primary/10">
                  <UserPlus className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">{t('invite.typeLabel', { defaultValue: 'Tipo de invitación' })}</h3>
                  <p className="text-sm text-muted-foreground">
                    {t('invite.typeSubtitle', { defaultValue: 'Selecciona cómo quieres agregar al miembro' })}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setInviteType('email')}
                  className={cn(
                    'flex items-center gap-3 p-4 rounded-xl border transition-all text-left',
                    inviteType === 'email' ? 'border-primary bg-primary/5' : 'border-transparent bg-muted hover:bg-muted/80',
                  )}
                >
                  <div className={cn('p-2.5 rounded-xl', inviteType === 'email' ? 'bg-primary/10' : 'bg-background')}>
                    <Mail className={cn('h-5 w-5', inviteType === 'email' ? 'text-primary' : 'text-muted-foreground')} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={cn('font-medium', inviteType === 'email' ? 'text-foreground' : 'text-muted-foreground')}>
                      {t('invite.typeEmail', { defaultValue: 'Con correo' })}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t('invite.typeEmailDesc', { defaultValue: 'Enviar invitación por email' })}
                    </p>
                  </div>
                  {inviteType === 'email' && <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => setInviteType('tpv-only')}
                  className={cn(
                    'flex items-center gap-3 p-4 rounded-xl border transition-all text-left',
                    inviteType === 'tpv-only' ? 'border-primary bg-primary/5' : 'border-transparent bg-muted hover:bg-muted/80',
                  )}
                >
                  <div className={cn('p-2.5 rounded-xl', inviteType === 'tpv-only' ? 'bg-primary/10' : 'bg-background')}>
                    <Smartphone className={cn('h-5 w-5', inviteType === 'tpv-only' ? 'text-primary' : 'text-muted-foreground')} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={cn('font-medium', inviteType === 'tpv-only' ? 'text-foreground' : 'text-muted-foreground')}>
                      {t('invite.typeTpvOnly', { defaultValue: 'Solo TPV' })}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t('invite.typeTpvOnlyDesc', { defaultValue: 'Acceso con PIN, sin correo' })}
                    </p>
                  </div>
                  {inviteType === 'tpv-only' && <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />}
                </button>
              </div>
            </div>

            {/* Basic Information Card */}
            <div className="rounded-2xl border border-border/50 bg-card p-6">
              <div className="flex items-center gap-3 mb-6">
                <div className="p-2 rounded-xl bg-blue-500/10">
                  <Info className="h-5 w-5 text-blue-500" />
                </div>
                <div>
                  <h3 className="font-semibold">{t('invite.basicInfoTitle', { defaultValue: 'Información básica' })}</h3>
                  <p className="text-sm text-muted-foreground">
                    {t('invite.basicInfoSubtitle', { defaultValue: 'Datos del nuevo miembro del equipo' })}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {/* Email Field - Only for email type */}
                {inviteType === 'email' && (
                  <div className="space-y-2">
                    <Label htmlFor="email">{t('invite.emailLabel')} *</Label>
                    <Input
                      id="email"
                      data-tour="team-invite-email"
                      type={allowFakeEmailForSuperadmin ? 'text' : 'email'}
                      placeholder={t('invite.emailPlaceholder')}
                      className="h-12 text-base"
                      data-autofocus
                      {...register('email')}
                    />
                    {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
                    {allowFakeEmailForSuperadmin && (
                      <div className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
                        <p className="text-xs font-medium bg-linear-to-r from-amber-400 to-pink-500 bg-clip-text text-transparent flex items-center gap-1.5">
                          <Shield className="h-3.5 w-3.5 text-amber-400" />
                          {t('invite.superadminFakeEmailHint', {
                            defaultValue:
                              'SUPERADMIN: puedes usar correo de prueba. Si no es válido, se convertirá automáticamente a un correo interno.',
                          })}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {nombreYRol}

                {/* PIN Field - Only for TPV-only type */}
                {inviteType === 'tpv-only' && (
                  <div className="space-y-2">
                    <Label htmlFor="pin">{t('invite.pinLabel', { defaultValue: 'PIN de acceso' })} *</Label>
                    <Input
                      id="pin"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder={t('invite.pinPlaceholder', { defaultValue: '4-10 dígitos' })}
                      className="h-12 text-base"
                      autoComplete="off"
                      {...register('pin', {
                        setValueAs: soloDigitosDePin,
                        onChange: e => (e.target.value = soloDigitosDePin(e.target.value)),
                      })}
                    />
                    {errors.pin && <p className="text-sm text-destructive">{errors.pin.message}</p>}
                    <p className="text-xs text-muted-foreground">
                      {t('invite.pinHelp', { defaultValue: 'Este PIN se usará para iniciar sesión en la TPV.' })}
                    </p>
                  </div>
                )}

                {/* Message Field */}
                <div className="space-y-2">
                  <Label htmlFor="message">{t('invite.messageLabel')}</Label>
                  <Textarea
                    id="message"
                    placeholder={t('invite.messagePlaceholder')}
                    rows={3}
                    className="text-base resize-none"
                    {...register('message')}
                  />
                  {errors.message && <p className="text-sm text-destructive">{errors.message.message}</p>}
                </div>
              </div>
            </div>

            {/* Require PIN Toggle - Only for email invitations */}
            {inviteType === 'email' && (
              <div className="rounded-2xl border border-border/50 bg-card p-6">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-amber-500/10">
                      <KeyRound className="h-5 w-5 text-amber-500" />
                    </div>
                    <div>
                      <label htmlFor="requirePin" className="font-semibold cursor-pointer">
                        {t('invite.requirePinLabel', { defaultValue: 'Requerir PIN al aceptar' })}
                      </label>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        {t('invite.requirePinDesc', {
                          defaultValue: 'El invitado deberá crear un PIN para acceder a las terminales de cobro al aceptar la invitación.',
                        })}
                      </p>
                    </div>
                  </div>
                  <Switch id="requirePin" checked={requirePin} onCheckedChange={setRequirePin} />
                </div>
              </div>
            )}

            {/* Info Alert Card */}
            <div className="rounded-2xl border border-border/50 bg-card p-6">
              <div className="flex gap-3">
                <AlertCircle className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
                <p className="text-sm text-muted-foreground">
                  {inviteType === 'tpv-only'
                    ? t('invite.infoAlertTpvOnly', {
                        defaultValue: 'Este miembro podrá acceder solo a la TPV usando su PIN. No tendrá acceso al dashboard web.',
                      })
                    : t('invite.infoAlert')}
                </p>
              </div>
            </div>
          </form>
        )}

        {/* PIN Conflicts Resolution Dialog */}
        <AlertDialog
          open={showPinConflictsDialog}
          onOpenChange={open => {
            if (!open) {
              setShowPinConflictsDialog(false)
              finalizeInviteSuccess()
            }
          }}
        >
          <AlertDialogContent className="max-w-lg">
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-orange-500" />
                {t('invite.pinConflicts.title', { defaultValue: 'PIN en conflicto' })}
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3">
                  {conflictSummary && (
                    <p>
                      {t('invite.pinConflicts.summary', {
                        defaultValue:
                          'PIN asignado en {{assigned}} de {{total}} venues. En {{conflicts}} venues el PIN ya está en uso por otro miembro.',
                        assigned: conflictSummary.assigned,
                        total: conflictSummary.total,
                        conflicts: pinConflicts.length,
                      })}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t('invite.pinConflicts.hint', { defaultValue: 'Tip: Usa PINs de 6+ dígitos para evitar conflictos.' })}
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-3 max-h-[300px] overflow-y-auto">
              {pinConflicts.map((conflict, idx) => (
                <div key={conflict.venueId} className="rounded-xl border border-border/50 bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{conflict.venueName}</span>
                    {conflict.resolved && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('invite.pinConflicts.inUseBy', {
                      defaultValue: 'PIN en uso por {{name}}',
                      name: conflict.conflictWith,
                    })}
                  </p>
                  {!conflict.resolved && (
                    <div className="flex items-center gap-2">
                      <Input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        placeholder={t('invite.pinConflicts.newPinPlaceholder', { defaultValue: 'Nuevo PIN' })}
                        className="h-9 text-sm flex-1"
                        value={conflict.newPin}
                        onChange={e => {
                          const val = soloDigitosDePin(e.target.value)
                          setPinConflicts(prev => prev.map((c, i) => (i === idx ? { ...c, newPin: val } : c)))
                        }}
                      />
                      <Button
                        size="sm"
                        className="rounded-full cursor-pointer"
                        disabled={motivoPinInvalido(conflict.newPin) !== null || conflict.saving}
                        onClick={async () => {
                          setPinConflicts(prev => prev.map((c, i) => (i === idx ? { ...c, saving: true } : c)))
                          try {
                            await teamService.updateTeamMember(conflict.venueId, conflict.staffVenueId, { pin: conflict.newPin })
                            setPinConflicts(prev => prev.map((c, i) => (i === idx ? { ...c, resolved: true, saving: false } : c)))
                            toast({
                              title: t('invite.pinConflicts.assigned', {
                                defaultValue: 'PIN asignado en {{venue}}',
                                venue: conflict.venueName,
                              }),
                            })
                          } catch (err: any) {
                            setPinConflicts(prev => prev.map((c, i) => (i === idx ? { ...c, saving: false } : c)))
                            toast({
                              title: tCommon('error'),
                              description:
                                err.response?.data?.message ||
                                err.response?.data?.error ||
                                t('invite.pinConflicts.assignError', { defaultValue: 'Error al asignar PIN' }),
                              variant: 'destructive',
                            })
                          }
                        }}
                      >
                        {conflict.saving ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          t('invite.pinConflicts.assign', { defaultValue: 'Asignar' })
                        )}
                      </Button>
                    </div>
                  )}
                  {/* El de 8 y el de más de 10 se explican en cuanto se escriben: «Asignar» ya está apagado y sin esto no se sabía por qué */}
                  {!conflict.resolved && (conflict.newPin.length === 8 || conflict.newPin.length > 10) && (
                    <p className="text-xs text-destructive">
                      {motivoPinInvalido(conflict.newPin, {
                        formato: t('invite.validation.pinFormat'),
                        ocho: t('invite.validation.pinOcho'),
                      })}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <AlertDialogFooter>
              <AlertDialogAction
                className="rounded-full cursor-pointer"
                onClick={() => {
                  setShowPinConflictsDialog(false)
                  finalizeInviteSuccess()
                }}
              >
                {pinConflicts.every(c => c.resolved)
                  ? t('invite.pinConflicts.done', { defaultValue: 'Listo' })
                  : t('invite.pinConflicts.resolveLater', { defaultValue: 'Resolver después' })}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Dialog
          open={showTestCredentialsDialog}
          onOpenChange={open => {
            if (!open) {
              setShowTestCredentialsDialog(false)
              setTestCredentials(null)
              setTestInviteLink(null)
              setCopiedField(null)
              finalizeInviteSuccess()
            }
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {testInviteLink
                  ? t('invite.testInviteLinkTitle', { defaultValue: 'Invitación de prueba creada' })
                  : t('invite.testCredentialsTitle', { defaultValue: 'Credenciales de prueba' })}
              </DialogTitle>
              <DialogDescription>
                {testInviteLink
                  ? t('invite.testInviteLinkDesc', {
                      defaultValue:
                        'La cuenta nace cuando se acepta la invitación. Abre este enlace, crea la contraseña y entra con ese usuario.',
                    })
                  : t('invite.testCredentialsDesc', {
                      defaultValue: 'Guarda estas credenciales. Se muestran una sola vez para pruebas de acceso.',
                    })}
              </DialogDescription>
            </DialogHeader>

            {testInviteLink && (
              <div className="space-y-2">
                <Label>{t('invite.testInviteLinkLabel', { defaultValue: 'Enlace de la invitación' })}</Label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-border bg-muted px-3 py-2 text-sm font-mono select-all">
                    {testInviteLink}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="cursor-pointer"
                    onClick={() => copyCredentialField('link')}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <Button type="button" variant="outline" className="w-full cursor-pointer" asChild>
                  <a href={testInviteLink} target="_blank" rel="noopener noreferrer">
                    {t('invite.testInviteLinkOpen', { defaultValue: 'Abrir el enlace en otra pestaña' })}
                  </a>
                </Button>
                {copiedField === 'link' && (
                  <p className="text-xs text-muted-foreground">
                    {t('invite.testCredentialsCopied', { defaultValue: 'Copiado al portapapeles.' })}
                  </p>
                )}
              </div>
            )}

            {testCredentials && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>{t('invite.testCredentialsUser', { defaultValue: 'Usuario' })}</Label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg border border-border bg-muted px-3 py-2 text-sm font-mono select-all">
                      {testCredentials.username}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="cursor-pointer"
                      onClick={() => copyCredentialField('username')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>{t('invite.testCredentialsPassword', { defaultValue: 'Contraseña temporal' })}</Label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg border border-border bg-muted px-3 py-2 text-sm font-mono select-all">
                      {testCredentials.password}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="cursor-pointer"
                      onClick={() => copyCredentialField('password')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {copiedField && (
                  <p className="text-xs text-muted-foreground">
                    {t('invite.testCredentialsCopied', { defaultValue: 'Copiado al portapapeles.' })}
                  </p>
                )}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                className="cursor-pointer"
                onClick={() => {
                  setShowTestCredentialsDialog(false)
                  setTestCredentials(null)
                  setTestInviteLink(null)
                  setCopiedField(null)
                  finalizeInviteSuccess()
                }}
              >
                {tCommon('close', { defaultValue: 'Cerrar' })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Resend Invitation Confirmation Dialog */}
        <AlertDialog open={showResendDialog} onOpenChange={setShowResendDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('invite.resendDialog.title')}</AlertDialogTitle>
              <AlertDialogDescription>
                {t('invite.resendDialog.description', { email: pendingResendEmail || getValues('email') })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={handleResendConfirm} disabled={resendInvitationMutation.isPending}>
                {resendInvitationMutation.isPending ? t('invite.resendDialog.resending') : t('invite.resendDialog.resend')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  },
)

InviteTeamMemberForm.displayName = 'InviteTeamMemberForm'

export default InviteTeamMemberForm
