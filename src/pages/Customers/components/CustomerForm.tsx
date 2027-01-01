import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { createCustomerSchema } from './customerSchema'
import { PrivacyNoticeModal } from './PrivacyNoticeModal'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/use-access'
import { PermissionGate } from '@/components/PermissionGate'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import customerService from '@/services/customer.service'
import marketingService from '@/services/marketing.service'
import { tieneAvisoPublicado } from '@/lib/privacy-notice'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import type { Customer, CustomerGroup } from '@/types/customer'

// Predefined colors for groups
const GROUP_COLORS = [
	'#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6',
	'#3b82f6', '#8b5cf6', '#ec4899', '#6b7280',
]

interface CustomerFormProps {
	venueId: string
	customer?: Customer
	groups: CustomerGroup[]
	onSuccess: (customer: Customer) => void
}

type CustomerFormData = z.infer<ReturnType<typeof createCustomerSchema>>

export default function CustomerForm({ venueId, customer, groups, onSuccess }: CustomerFormProps) {
	const { t } = useTranslation('customers')
	const { t: tCommon } = useTranslation()
	const { toast } = useToast()
	const queryClient = useQueryClient()

	const isEditing = !!customer
	const { can, canAny } = useAccess()
	// hz:2eb4740a:D14: un grupo puede dar rebaja, así que el SERVIDOR sólo deja moverlo con este permiso.
	const puedeMoverDeGrupo = can('customer-groups:update')
	// Fijos desde que se abrió, como los valores del formulario: la ficha se vuelve a leer sola con la edición abierta.
	// Check both customerGroupId and customerGroup.id (backend might return either)
	const [grupoAlAbrir] = useState(customer?.customerGroupId || customer?.customerGroup?.id || '')
	// El SERVIDOR la manda con hora («1990-05-10T00:00:00.000Z»); el campo sólo acepta el día.
	const [fechaAlAbrir] = useState(customer?.birthDate?.slice(0, 10) || '')
	const [consentimientoAlAbrir] = useState(customer?.marketingConsent ?? false)
	// El suyo siempre se lee, aunque no venga en la lista (sin permiso para verla, apagado o recién creado aquí).
	const [suGrupo, setSuGrupo] = useState(customer?.customerGroup)
	const grupos = suGrupo && !groups.some(g => g.id === suGrupo.id) ? [suGrupo, ...groups] : groups
	const [groupListOpen, setGroupListOpen] = useState(false)
	const [showCreateGroupDialog, setShowCreateGroupDialog] = useState(false)
	const [newGroupName, setNewGroupName] = useState('')
	const [newGroupDescription, setNewGroupDescription] = useState('')
	const [newGroupColor, setNewGroupColor] = useState(GROUP_COLORS[0])
	const [newGroupActive, setNewGroupActive] = useState(true)
	const [showPrivacyNoticeModal, setShowPrivacyNoticeModal] = useState(false)

	// 🔴 MISMA llave que la que usa PrivacyNoticeModal para invalidar — si el checkbox
	// mira una llave distinta, guardar el aviso nunca lo destraba (la trampa de caché
	// ya documentada en el repo).
	const privacyNoticeQuery = useQuery({
		queryKey: ['privacy-notice', venueId],
		queryFn: () => marketingService.getPrivacyNotice(venueId),
		enabled: Boolean(venueId),
	})
	const {
		data: privacyNoticeData,
		isLoading: isPrivacyNoticeLoading,
		isError: isPrivacyNoticeError,
		error: privacyNoticeQueryError,
	} = privacyNoticeQuery
	// 🔴 NO es `Boolean(notice)`: desde la fase 1C-A el servidor devuelve SIEMPRE un objeto
	// `notice` — cuando el negocio no tiene aviso propio, manda una PLANTILLA de precarga con
	// `content: null` y `esPlantilla: true`. Con `Boolean(notice)` este candado quedó siempre
	// abierto y la casilla de consentimiento se habilitaba sin aviso publicado, que es
	// exactamente lo que el servidor rechaza al guardar. Un solo sitio decide esto.
	const hasPrivacyNotice = tieneAvisoPublicado(privacyNoticeData?.notice)
	// HOST/WAITER/CASHIER tienen `customers:create` pero podrían no tener `marketing:read`
	// (override de rol personalizado) — un 403 aquí NO significa "no hay aviso", significa
	// "no pudimos verificar". Tratarlo como "no hay aviso" es FALSO y culpa al negocio de
	// algo que es un problema de permisos.
	const isPrivacyNoticeForbidden = isPrivacyNoticeError && (privacyNoticeQueryError as any)?.response?.status === 403

	const {
		register,
		handleSubmit,
		setValue,
		watch,
		trigger,
		formState: { errors, isValid },
	} = useForm<CustomerFormData>({
		resolver: zodResolver(createCustomerSchema(t, customer)),
		// onTouched: con onBlur el botón seguía apagado con el último campo enfocado, y el primer clic sólo quitaba el foco (hz:2d85d6fc:D15).
		mode: 'onTouched',
		defaultValues: {
			firstName: customer?.firstName || '',
			lastName: customer?.lastName || '',
			email: customer?.email || '',
			phone: customer?.phone || '',
			customerGroupId: grupoAlAbrir,
			birthDate: fechaAlAbrir,
			marketingConsent: consentimientoAlAbrir,
		},
	})

	const watchedGroupId = watch('customerGroupId')
	const watchedMarketingConsent = watch('marketingConsent')

	// Create group mutation
	const createGroupMutation = useMutation({
		mutationFn: () =>
			customerService.createCustomerGroup(venueId, {
				name: newGroupName,
				description: newGroupDescription || undefined,
				color: newGroupColor,
				active: newGroupActive,
			}),
		onSuccess: (newGroup) => {
			toast({ title: t('toasts.groupCreateSuccess') })
			queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
			// Auto-select the newly created group
			setSuGrupo(newGroup)
			setValue('customerGroupId', newGroup.id)
			setShowCreateGroupDialog(false)
			// Reset form
			setNewGroupName('')
			setNewGroupDescription('')
			setNewGroupColor(GROUP_COLORS[0])
			setNewGroupActive(true)
		},
		onError: (error: any) => {
			toast({
				title: tCommon('error'),
				description: error.response?.data?.message || t('toasts.error'),
				variant: 'destructive',
			})
		},
	})

	// 🔴 Si el server no pudo capturar el consentimiento (p.ej. el aviso de privacidad
	// se borró entre que se cargó el formulario y se envió), el cliente SE CREA/ACTUALIZA
	// igual — nunca se falla en silencio, se avisa aparte.
	const warnIfConsentNotCaptured = (result: { warning?: string; reason?: string }) => {
		if (result.warning === 'CONSENT_NOT_CAPTURED') {
			toast({
				title: t('toasts.consentNotCaptured'),
				description: result.reason,
				variant: 'destructive',
			})
		}
	}

	// Create mutation
	const createMutation = useMutation({
		mutationFn: (data: CustomerFormData) =>
			customerService.createCustomer(venueId, {
				firstName: data.firstName,
				lastName: data.lastName,
				// D15: un campo vacío no se manda. Con "" el SERVIDOR respondía «Invalid email format» al alta sólo con teléfono.
				email: data.email || undefined,
				phone: data.phone || undefined,
				customerGroupId: data.customerGroupId || undefined,
				// 🔴 String vacío NO se manda — el schema del servidor exige 'YYYY-MM-DD' o
				// nada; omitir la llave es lo que deja el alta pasar sin fecha de nacimiento.
				birthDate: data.birthDate || undefined,
				marketingConsent: data.marketingConsent,
			}),
		onSuccess: result => {
			toast({ title: t('toasts.createSuccess') })
			warnIfConsentNotCaptured(result)
			queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
			onSuccess(result.customer)
		},
		onError: (error: any) => {
			toast({
				title: tCommon('common.error'),
				description: error.response?.data?.message || t('toasts.error'),
				variant: 'destructive',
			})
		},
	})

	// Update mutation
	const updateMutation = useMutation({
		mutationFn: (data: CustomerFormData) =>
			customerService.updateCustomer(venueId, customer!.id, {
				firstName: data.firstName,
				lastName: data.lastName,
				email: data.email || undefined,
				phone: data.phone || undefined,
				// Sólo si lo cambió: una ficha abierta vieja regresaba a alguien al grupo del que lo acababan de sacar.
				customerGroupId: data.customerGroupId === grupoAlAbrir ? undefined : data.customerGroupId || null,
				birthDate: data.birthDate === fechaAlAbrir ? undefined : data.birthDate || null,
				// Igual: una ficha que no sabe si aceptó correos la daba de baja con sólo guardar (hz:2d85d6fc:D15).
				marketingConsent: data.marketingConsent === consentimientoAlAbrir ? undefined : data.marketingConsent,
			}),
		onSuccess: result => {
			toast({ title: t('toasts.updateSuccess') })
			warnIfConsentNotCaptured(result)
			queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
			onSuccess(result.customer)
		},
		onError: (error: any) => {
			toast({
				title: tCommon('common.error'),
				description: error.response?.data?.message || t('toasts.error'),
				variant: 'destructive',
			})
		},
	})

	const onSubmit = (data: CustomerFormData) => {
		if (isEditing) {
			updateMutation.mutate(data)
		} else {
			createMutation.mutate(data)
		}
	}

	// Lo que no se puede ver sale apagado y no viaja: vacío no se manda (hz:e255fb63:D1).
	const oculto = customer?.contactoOculto
	const isPending = createMutation.isPending || updateMutation.isPending

	return (
		<form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
			<NoCerrarMientras guarda={isPending} />
			<div className="grid grid-cols-2 gap-4">
				<div className="space-y-2">
					<Label htmlFor="firstName">{t('form.fields.firstName')} *</Label>
					<Input
						id="firstName"
						placeholder={t('form.placeholders.firstName')}
						{...register('firstName')}
					/>
					{errors.firstName && (
						<p className="text-sm text-destructive">{errors.firstName.message}</p>
					)}
				</div>

				<div className="space-y-2">
					<Label htmlFor="lastName">{t('form.fields.lastName')} *</Label>
					<Input
						id="lastName"
						placeholder={t('form.placeholders.lastName')}
						{...register('lastName')}
					/>
					{errors.lastName && (
						<p className="text-sm text-destructive">{errors.lastName.message}</p>
					)}
				</div>
			</div>

			<div className="space-y-2">
				<Label htmlFor="email">{t('form.fields.email')}</Label>
				<Input
					id="email"
					type="email"
					placeholder={oculto?.correo ? tCommon('contactoOculto.correo') : t('form.placeholders.email')}
					{...register('email')}
					disabled={oculto?.correo}
					aria-describedby={oculto?.correo ? 'email-oculto' : undefined}
				/>
				{oculto?.correo && (
					<p id="email-oculto" className="text-sm text-muted-foreground">{tCommon('contactoOculto.correoAyuda')}</p>
				)}
				{errors.email && (
					<p className="text-sm text-destructive">{errors.email.message}</p>
				)}
			</div>

			<div className="space-y-2">
				<Label htmlFor="phone">{t('form.fields.phone')}</Label>
				<Input
					id="phone"
					type="tel"
					placeholder={oculto?.telefono ? tCommon('contactoOculto.telefono') : t('form.placeholders.phone')}
					// «Pon al menos un correo o un teléfono» sale en el correo: se quita al escribir el teléfono, no al salir (movía el botón a medio clic).
					{...register('phone', { onChange: () => errors.email && trigger('email') })}
					disabled={oculto?.telefono}
					aria-describedby={oculto?.telefono ? 'phone-oculto' : undefined}
				/>
				{oculto?.telefono && (
					<p id="phone-oculto" className="text-sm text-muted-foreground">{tCommon('contactoOculto.telefonoAyuda')}</p>
				)}
				{errors.phone && (
					<p className="text-sm text-destructive">{errors.phone.message}</p>
				)}
			</div>

			<div className="space-y-2">
				{/* 🔴 'YYYY-MM-DD' tal cual, sin pasar por Date en el cliente — la trampa de
				    TZ del navegador está documentada en el repo. */}
				<Label htmlFor="birthDate">{t('form.fields.birthDate')}</Label>
				<Input id="birthDate" type="date" {...register('birthDate')} />
				{errors.birthDate && (
					<p className="text-sm text-destructive">{errors.birthDate.message}</p>
				)}
			</div>

			{/* Al dar de alta, quien no puede ver ni crear grupos leería «Sin grupo» aunque existan. Al editar se queda: así se saca a alguien del suyo, o se lee cuál es. */}
			{(isEditing || (puedeMoverDeGrupo && canAny(['customer-groups:read', 'customer-groups:create']))) && (
				<div className="space-y-2">
					<Label htmlFor="customerGroupId">{t('form.fields.group')}</Label>
					<Select
						open={groupListOpen}
						onOpenChange={setGroupListOpen}
						value={watchedGroupId || (puedeMoverDeGrupo ? '' : 'none')}
						disabled={isPending || !puedeMoverDeGrupo}
						onValueChange={(value) => setValue('customerGroupId', value === 'none' ? '' : value)}
					>
						<SelectTrigger id="customerGroupId" aria-describedby={puedeMoverDeGrupo ? undefined : 'grupo-sin-permiso'}>
							<SelectValue placeholder={t('form.placeholders.selectGroup')} />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="none">{t('list.filters.noGroup')}</SelectItem>
							{grupos.map((group) => (
								<SelectItem key={group.id} value={group.id}>
									<div className="flex items-center gap-2">
										<div
											className="w-3 h-3 rounded-full"
											style={{ backgroundColor: group.color }}
										/>
										{group.name}
									</div>
								</SelectItem>
							))}
							<PermissionGate permission="customer-groups:create">
								<SelectSeparator />
								<div className="p-1">
									<Button
										type="button"
										variant="ghost"
										className="w-full justify-start text-primary hover:text-primary hover:bg-primary/10"
										onClick={(e) => {
											e.preventDefault()
											e.stopPropagation()
											setGroupListOpen(false)
											setShowCreateGroupDialog(true)
										}}
									>
										<Plus className="h-4 w-4 mr-2" />
										{t('groups.form.createTitle')}
									</Button>
								</div>
							</PermissionGate>
						</SelectContent>
					</Select>
					{!puedeMoverDeGrupo && (
						<p id="grupo-sin-permiso" className="text-sm text-muted-foreground">{t('form.groupNeedsManager')}</p>
					)}
				</div>
			)}

			{/* Consentimiento de marketing (fase 0 de campañas de correo).
			    🔴 Apagado se VE y se EXPLICA: sin aviso de privacidad, el checkbox va
			    deshabilitado con el porqué — nunca desaparece en silencio. */}
			<div className="flex items-start gap-2 rounded-lg border border-input p-3">
				<Checkbox
					id="marketingConsent"
					checked={watchedMarketingConsent}
					onCheckedChange={checked => setValue('marketingConsent', checked === true)}
					disabled={!hasPrivacyNotice}
					className="mt-0.5"
				/>
				<div className="space-y-1">
					<Label
						htmlFor="marketingConsent"
						className={!hasPrivacyNotice ? 'text-muted-foreground' : undefined}
					>
						{t('form.fields.marketingConsent')}
					</Label>
					{/* Tres estados, no dos: mientras carga NO se afirma "no hay aviso" (era el
					    parpadeo falso), y un 403 se explica como "no se pudo verificar", nunca
					    como ausencia del aviso — son cosas distintas, y confundirlas culpa al
					    negocio de un problema de permisos que no es suyo. */}
					{!hasPrivacyNotice && isPrivacyNoticeLoading && (
						<p className="text-xs text-muted-foreground">{t('form.consentNoticeChecking')}</p>
					)}
					{!hasPrivacyNotice && !isPrivacyNoticeLoading && isPrivacyNoticeForbidden && (
						<p className="text-xs text-muted-foreground italic">{t('form.consentNoticeUnknown')}</p>
					)}
					{falloDeCarga(privacyNoticeQuery) && !isPrivacyNoticeForbidden && (
						<div className="flex items-center gap-2">
							<p className="text-xs text-muted-foreground italic">{t('form.consentNoticeFailed')}</p>
							<BotonReintentar query={privacyNoticeQuery} />
						</div>
					)}
					{/* Sólo lo que se leyó puede decir que falta el aviso: un 500 o una pausa no le piden publicar el que ya tiene. */}
					{privacyNoticeData !== undefined && !hasPrivacyNotice && !isPrivacyNoticeForbidden && (
						<PermissionGate
							permission="marketing:manage"
							fallback={<p className="text-xs text-muted-foreground italic">{t('form.consentNeedsNoticeNoPermission')}</p>}
						>
							<p className="text-xs text-muted-foreground">
								{t('form.consentNeedsNotice')}{' '}
								<button
									type="button"
									className="text-primary underline hover:no-underline"
									disabled={isPending}
									onClick={() => setShowPrivacyNoticeModal(true)}
								>
									{t('form.consentNeedsNoticeLink')}
								</button>
							</p>
						</PermissionGate>
					)}
				</div>
			</div>

			<div className="flex justify-end gap-3 pt-4">
				<Button type="submit" disabled={!isValid || isPending}>
					{isPending ? (
						<>
							<div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
							{tCommon('saving')}
						</>
					) : isEditing ? (
						t('form.buttons.save')
					) : (
						t('form.buttons.create')
					)}
				</Button>
			</div>

			{/* Create Group Dialog */}
			<Dialog open={showCreateGroupDialog} onOpenChange={setShowCreateGroupDialog}>
				<DialogContent className="max-w-md">
					<NoCerrarMientras guarda={createGroupMutation.isPending} />
					<DialogHeader>
						<DialogTitle>{t('groups.form.createTitle')}</DialogTitle>
						<DialogDescription>{t('groups.subtitle')}</DialogDescription>
					</DialogHeader>
					<div className="space-y-4">
						<div className="space-y-2">
							<Label htmlFor="groupName">{t('groups.form.fields.name')} *</Label>
							<Input
								id="groupName"
								value={newGroupName}
								onChange={(e) => setNewGroupName(e.target.value)}
								placeholder={t('groups.form.placeholders.name')}
							/>
						</div>

						<div className="space-y-2">
							<Label htmlFor="groupDescription">{t('groups.form.fields.description')}</Label>
							<Textarea
								id="groupDescription"
								value={newGroupDescription}
								onChange={(e) => setNewGroupDescription(e.target.value)}
								placeholder={t('groups.form.placeholders.description')}
								rows={3}
							/>
						</div>

						<div className="space-y-2">
							<Label>{t('groups.form.fields.color')} *</Label>
							<div className="flex flex-wrap gap-2">
								{GROUP_COLORS.map((color) => (
									<button
										key={color}
										type="button"
										onClick={() => setNewGroupColor(color)}
										className={`w-8 h-8 rounded-full transition-all ${
											newGroupColor === color ? 'ring-2 ring-offset-2 ring-primary' : 'hover:scale-110'
										}`}
										style={{ backgroundColor: color }}
									/>
								))}
							</div>
						</div>

						<div className="flex items-center justify-between">
							<Label htmlFor="groupActive">{t('groups.form.fields.active')}</Label>
							<Switch
								id="groupActive"
								checked={newGroupActive}
								onCheckedChange={setNewGroupActive}
							/>
						</div>

						<div className="flex justify-end gap-3 pt-4">
							<Button
								type="button"
								variant="outline"
								onClick={() => setShowCreateGroupDialog(false)}
								disabled={createGroupMutation.isPending}
							>
								{tCommon('cancel')}
							</Button>
							<Button
								type="button"
								onClick={() => createGroupMutation.mutate()}
								disabled={!newGroupName || createGroupMutation.isPending}
							>
								{createGroupMutation.isPending ? (
									<>
										<div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
										{tCommon('saving')}
									</>
								) : (
									t('groups.form.buttons.create')
								)}
							</Button>
						</div>
					</div>
				</DialogContent>
			</Dialog>

			<PrivacyNoticeModal
				venueId={venueId}
				open={showPrivacyNoticeModal}
				onClose={() => setShowPrivacyNoticeModal(false)}
			/>
		</form>
	)
}
