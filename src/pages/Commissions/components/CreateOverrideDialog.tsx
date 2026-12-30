import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Search } from 'lucide-react'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
	Form,
	FormControl,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
	FormDescription,
} from '@/components/ui/form'
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from '@/components/ui/command'
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from '@/components/ui/popover'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useQuery } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useCreateCommissionOverride, useUpdateCommissionOverride } from '@/hooks/useCommissions'
import { teamService } from '@/services/team.service'
import { useToast } from '@/hooks/use-toast'
import type { CommissionCalcType, CommissionOverride, CreateCommissionOverrideInput } from '@/types/commission'
import { enPorcentaje, ofreceTasaPorPersona } from '../tasaDelEsquema'
import CampoPorcentaje from './CampoPorcentaje'
import { diaEnLaSede, finDelDiaEnLaSede, inicioDelDiaEnLaSede, useZonaDeLaSede } from '../fechasDeVigencia'
import { noSeSupo, type Paso, useEnvioUnico, yaCambio } from '../envioUnico'
import { cn } from '@/lib/utils'

const createOverrideSchema = z.object({
	staffId: z.string().min(1, 'Staff member is required'),
	customRate: z.number().min(0).max(100).nullable(),
	excludeFromCommissions: z.boolean(),
	notes: z.string().optional(),
	effectiveFrom: z.string().optional(),
	effectiveTo: z.string().optional(),
	active: z.boolean(),
})

type OverrideFormData = z.infer<typeof createOverrideSchema>

/** El % guardado. A quien se excluyó sin porcentaje el SERVIDOR le guarda 0: se ve vacío, para que al quitarle «Excluir» se le escriba uno. */
const porcentajeDe = (o?: CommissionOverride | null) =>
	o?.customRate == null || (o.excludeFromCommissions && !Number(o.customRate)) ? null : Number(enPorcentaje(o.customRate))

interface CreateOverrideDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	configId: string
	override?: CommissionOverride | null
	/** El tipo del esquema: en un monto FIJO la tasa propia no tiene efecto y sólo se puede excluir (final-fijo-niveles). */
	calcType: CommissionCalcType
	/**
	 * Si el esquema sólo aplica a personas elegidas (`filterByStaff`, D-ELEGIDOS), sus `staffIds`: una excepción para alguien más no
	 * cambiaría nada (no cobra este esquema), así que sólo se ofrecen ellas.
	 */
	personasElegidas?: string[]
}

export default function CreateOverrideDialog({
	open,
	onOpenChange,
	configId,
	override,
	calcType,
	personasElegidas,
}: CreateOverrideDialogProps) {
	const { t } = useTranslation('commissions')
	const { t: tCommon } = useTranslation()
	const { toast } = useToast()
	const { venueId } = useCurrentVenue()
	// Las fechas se ven y se eligen en el día del NEGOCIO; la base guarda UTC (ft-graves, D-D2).
	const zona = useZonaDeLaSede()

	const [staffSearchOpen, setStaffSearchOpen] = useState(false)
	const [selectedStaff, setSelectedStaff] = useState<{ id: string; name: string } | null>(null)

	const isEditing = !!override
	// En un fijo el servidor paga el monto fijo a todos: la tasa propia no cuenta, la excepción sólo puede excluir.
	const soloExcluir = !ofreceTasaPorPersona(calcType)

	// Fetch venue staff for selection
	const { data: staffData } = useQuery({
		queryKey: ['team-members', venueId],
		queryFn: () => teamService.getTeamMembers(venueId!, 1, 100),
		enabled: !!venueId && open,
	})
	const staffList = (staffData?.data || []).filter(staff => !personasElegidas || personasElegidas.includes(staff.staffId))

	const createOverrideMutation = useCreateCommissionOverride(configId)
	const updateOverrideMutation = useUpdateCommissionOverride(configId)
	// Un doble clic creaba dos excepciones (ft-graves, D-D1): candado síncrono + `Idempotency-Key`.
	const envio = useEnvioUnico()

	const form = useForm<OverrideFormData>({
		resolver: zodResolver(createOverrideSchema),
		defaultValues: {
			staffId: override?.staffId || '',
			customRate: porcentajeDe(override),
			excludeFromCommissions: override?.excludeFromCommissions ?? soloExcluir,
			notes: override?.notes || '',
			effectiveFrom: diaEnLaSede(override?.effectiveFrom, zona) ?? '',
			effectiveTo: diaEnLaSede(override?.effectiveTo, zona) ?? '',
			active: override?.active ?? true,
		},
	})

	// Reset form when override changes
	useEffect(() => {
		if (open) {
			if (override) {
				setSelectedStaff({
					id: override.staffId,
					name: `${override.staff.firstName} ${override.staff.lastName}`,
				})
				form.reset({
					staffId: override.staffId,
					customRate: porcentajeDe(override),
					excludeFromCommissions: override.excludeFromCommissions,
					notes: override.notes || '',
					effectiveFrom: diaEnLaSede(override.effectiveFrom, zona) ?? '',
					effectiveTo: diaEnLaSede(override.effectiveTo, zona) ?? '',
					active: override.active ?? true,
				})
			} else {
				setSelectedStaff(null)
				form.reset({
					staffId: '',
					customRate: null,
					excludeFromCommissions: soloExcluir,
					notes: '',
					effectiveFrom: '',
					effectiveTo: '',
					active: true,
				})
			}
		}
	}, [open, override, form, soloExcluir, zona])

	const onSubmit = async (data: OverrideFormData) => {
		try {
			await envio.enviar(`excepcion:${configId}:${override?.id ?? ''}:${override?.updatedAt ?? ''}:${JSON.stringify(data)}`, paso => guardar(data, paso))
		} catch (error: any) {
			if (noSeSupo(error)) return void toast({ title: t('errors.uncertainTitle'), description: t('errors.uncertain'), variant: 'destructive' })
			toast({
				title: isEditing ? t('errors.updateError') : t('errors.createError'),
				description: error.response?.data?.message || tCommon('common.error'),
				variant: 'destructive',
			})
			if (yaCambio(error)) onOpenChange(false) // la lista ya se volvió a leer: enseña cómo quedó
		}
	}

	// Al editar viaja lo que se cambió aquí y la versión que se estaba viendo: encima de lo que otra persona acaba de cambiar no se guarda.
	const { dirtyFields } = form.formState

	const guardar = async (data: OverrideFormData, paso: Paso) => {
		const customRate = !soloExcluir && data.customRate !== null ? Number((data.customRate / 100).toFixed(4)) : null
		const effectiveFrom = data.effectiveFrom ? inicioDelDiaEnLaSede(data.effectiveFrom, zona) : undefined
		const effectiveTo = data.effectiveTo ? finDelDiaEnLaSede(data.effectiveTo, zona) : null

		if (isEditing && override) {
			const d = dirtyFields
			const cambios = {
				expectedUpdatedAt: override.updatedAt,
				...(d.customRate && { customRate }),
				...(d.excludeFromCommissions && { excludeFromCommissions: data.excludeFromCommissions }),
				...(d.notes && { notes: data.notes || null }),
				...(d.effectiveFrom && { effectiveFrom }),
				...(d.effectiveTo && { effectiveTo }),
				...(d.active && { active: data.active }),
			}
			await paso('excepcion', clave => updateOverrideMutation.mutateAsync({ overrideId: override.id, data: cambios, clave }))
			toast({
				title: t('success.overrideUpdated'),
			})
		} else {
			const payload: CreateCommissionOverrideInput = {
				staffId: data.staffId,
				customRate,
				excludeFromCommissions: data.excludeFromCommissions,
				notes: data.notes || undefined,
				effectiveFrom,
				effectiveTo,
			}
			await paso('excepcion', clave => createOverrideMutation.mutateAsync({ ...payload, clave }))
			toast({
				title: t('success.overrideCreated'),
			})
		}

		onOpenChange(false)
	}

	const isPending = createOverrideMutation.isPending || updateOverrideMutation.isPending || envio.enviando
	const excludeFromCommissions = form.watch('excludeFromCommissions')
	// La regla era de % y pasó a monto fijo: su excepción de % se puede editar (vigencia, notas) sin tener que excluir a la persona.
	const conPorcentajeDeAntes = isEditing && !override?.excludeFromCommissions

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[500px]">
				<NoCerrarMientras guarda={isPending} />
				<DialogHeader>
					<DialogTitle>
						{isEditing ? t('overrides.edit') : t('overrides.create')}
					</DialogTitle>
					<DialogDescription>
						{isEditing
							? t('overrides.editDescription')
							: t('overrides.createDescription')}
					</DialogDescription>
				</DialogHeader>

				<Form {...form}>
					<form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
						{/* Staff Selection */}
						<FormField
							control={form.control}
							name="staffId"
							render={({ field }) => (
								<FormItem className="flex flex-col">
									<FormLabel>{t('overrides.staff')}</FormLabel>
									<Popover open={staffSearchOpen} onOpenChange={setStaffSearchOpen}>
										<PopoverTrigger asChild>
											<FormControl>
												<Button
													variant="outline"
													role="combobox"
													aria-expanded={staffSearchOpen}
													className={cn(
														'w-full justify-between',
														!selectedStaff && 'text-muted-foreground'
													)}
													disabled={isEditing}
												>
													{selectedStaff?.name || t('overrides.selectStaff')}
													<Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
												</Button>
											</FormControl>
										</PopoverTrigger>
										<PopoverContent className="w-full p-0" align="start">
											<Command>
												<CommandInput placeholder={t('overrides.searchStaff')} />
												<CommandList>
													<CommandEmpty>{t('overrides.noStaffFound')}</CommandEmpty>
													<CommandGroup>
														{staffList?.map((staff) => (
															<CommandItem
																key={staff.staffId}
																value={`${staff.firstName} ${staff.lastName}`}
																onSelect={() => {
																	field.onChange(staff.staffId)
																	setSelectedStaff({
																		id: staff.staffId,
																		name: `${staff.firstName} ${staff.lastName}`,
																	})
																	setStaffSearchOpen(false)
																}}
															>
																{staff.firstName} {staff.lastName}
															</CommandItem>
														))}
													</CommandGroup>
												</CommandList>
											</Command>
										</PopoverContent>
									</Popover>
									<FormMessage />
								</FormItem>
							)}
						/>

						{/* Exclude from Commissions Toggle */}
						<FormField
							control={form.control}
							name="excludeFromCommissions"
							render={({ field }) => (
								<FormItem className="flex items-center justify-between rounded-lg border p-3">
									<div className="space-y-0.5">
										<FormLabel className="text-base">
											{t('overrides.excludeFromCommissions')}
										</FormLabel>
										<FormDescription>
											{t('overrides.excludeDescription')}
										</FormDescription>
									</div>
									<FormControl>
										<Switch
											checked={field.value}
											onCheckedChange={field.onChange}
										/>
									</FormControl>
								</FormItem>
							)}
						/>

						{soloExcluir && <p className="text-sm text-muted-foreground">{t('overrides.onlyExcludeInFixed')}</p>}

						{/* Custom Rate - only shown when not excluded (y nunca en un fijo) */}
						{!excludeFromCommissions && !soloExcluir && (
							<FormField
								control={form.control}
								name="customRate"
								render={({ field }) => (
									<FormItem>
										<FormLabel>{t('overrides.customRate')}</FormLabel>
										<FormControl>
											<div className="relative">
												<CampoPorcentaje
													className="pr-8"
													placeholder={t('overrides.customRatePlaceholder')}
													valor={field.value === null ? null : field.value / 100}
													onCambio={(tasa) => field.onChange(tasa === null ? null : tasa * 100)}
												/>
												<span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
													%
												</span>
											</div>
										</FormControl>
										<FormDescription>
											{t('overrides.customRateDescription')}
										</FormDescription>
										<FormMessage />
									</FormItem>
								)}
							/>
						)}

						{/* Effective Dates */}
						<div className="grid grid-cols-2 gap-4">
							<FormField
								control={form.control}
								name="effectiveFrom"
								render={({ field }) => (
									<FormItem>
										<FormLabel>{t('overrides.effectiveFrom')}</FormLabel>
										<FormControl>
											<Input type="date" required={isEditing} {...field} />
										</FormControl>
										<FormMessage />
									</FormItem>
								)}
							/>

							<FormField
								control={form.control}
								name="effectiveTo"
								render={({ field }) => (
									<FormItem>
										<FormLabel>{t('overrides.effectiveTo')}</FormLabel>
										<FormControl>
											<Input type="date" min={form.watch('effectiveFrom')} {...field} />
										</FormControl>
										<FormMessage />
									</FormItem>
								)}
							/>
						</div>

						{/* Notes */}
						<FormField
							control={form.control}
							name="notes"
							render={({ field }) => (
								<FormItem>
									<FormLabel>{t('overrides.notes')}</FormLabel>
									<FormControl>
										<Textarea
											placeholder={t('overrides.notesPlaceholder')}
											className="resize-none"
											rows={3}
											{...field}
										/>
									</FormControl>
									<FormMessage />
								</FormItem>
							)}
						/>

						{/* Sólo al editar: una excepción se agrega para que aplique */}
						{isEditing && (
							<FormField
								control={form.control}
								name="active"
								render={({ field }) => (
									<FormItem className="flex items-center justify-between rounded-lg border p-3">
										<div className="space-y-0.5">
											<FormLabel className="text-base">
												{t('overrides.active')}
											</FormLabel>
											<FormDescription>
												{t('overrides.activeDescription')}
											</FormDescription>
										</div>
										<FormControl>
											<Switch
												checked={field.value}
												onCheckedChange={field.onChange}
											/>
										</FormControl>
									</FormItem>
								)}
							/>
						)}

						<DialogFooter>
							<Button
								type="button"
								variant="outline"
								onClick={() => onOpenChange(false)}
								disabled={isPending}
							>
								{t('actions.cancel')}
							</Button>
							<Button type="submit" disabled={isPending || (soloExcluir && !excludeFromCommissions && !conPorcentajeDeAntes)}>
								{isPending
									? tCommon('common.saving')
									: isEditing
										? t('actions.save')
										: t('actions.create')}
							</Button>
						</DialogFooter>
					</form>
				</Form>
			</DialogContent>
		</Dialog>
	)
}
