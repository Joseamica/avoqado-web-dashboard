import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Award, Gift, Clock, TrendingUp, Sparkles, ArrowRight, Coins, Star } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { GlassCard } from '@/components/ui/glass-card'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { PermissionGate } from '@/components/PermissionGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useVenueDateTime } from '@/utils/datetime'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import loyaltyService from '@/services/loyalty.service'
import type { LoyaltyConfig, UpdateLoyaltyConfigRequest } from '@/types/customer'
import { getIntlLocale } from '@/utils/i18n-locale'
import { cn } from '@/lib/utils'
import { useCandado } from '@/lib/llaveDeEnvio'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { LoGanadoCard } from './components/LoGanadoCard'
import { puntosPorGasto, tieneHastaDosDecimales } from './puntosPorGasto'

// ─── Schema ─────────────────────────────────────────────────────────────────
/** Un campo borrado llega como NaN: sin este texto, zod lo decía en inglés o nadie lo decía (hz:nube0000:na8af7da). Son llaves de textos. */
const numero = (aviso = 'settings.writeANumber') => z.number({ invalid_type_error: aviso })

const schema = z.object({
	active: z.boolean(),
	// Encargo 08cc59: acepta centésimas (0.01 = 1 punto por cada $100), como el SERVIDOR (Decimal(5,2): hasta 999.99).
	pointsPerDollar: numero()
		.min(0)
		.max(999.99, 'settings.earning.pointsPerDollar.tooBig')
		.refine(tieneHastaDosDecimales, 'settings.earning.pointsPerDollar.twoDecimals'),
	pointsPerVisit: numero().min(0, 'settings.writeANumber'),
	redemptionRate: numero().min(0, 'settings.writeANumber'),
	minPointsRedeem: numero().min(0, 'settings.writeANumber'),
	pointsExpireDays: numero('settings.expiration.days.writeDays').min(1, 'settings.expiration.days.writeDays').nullable(),
})

type FormData = z.infer<typeof schema>
const CAMPOS = Object.keys(schema.shape) as (keyof FormData)[]
/** ¿`a` es una versión del SERVIDOR posterior a `b` (por `updatedAt`)? Sin fecha legible, no. */
function esMasNueva(a: Pick<LoyaltyConfig, 'updatedAt'>, b: Pick<LoyaltyConfig, 'updatedAt'>): boolean {
	return Date.parse(a.updatedAt) > Date.parse(b.updatedAt)
}

/** Lo que el formulario muestra de una configuración del SERVIDOR. */
function aFormulario(config: LoyaltyConfig): FormData {
	return {
		active: config.active,
		pointsPerDollar: config.pointsPerDollar,
		pointsPerVisit: config.pointsPerVisit,
		redemptionRate: config.redemptionRate,
		minPointsRedeem: config.minPointsRedeem,
		// 0 días es «sin vencimiento» para el SERVIDOR: se muestra apagado, así el campo (mínimo 1) no frena el guardado (Codex r6 #3).
		pointsExpireDays: config.pointsExpireDays && config.pointsExpireDays > 0 ? config.pointsExpireDays : null,
	}
}

/** «26 de noviembre de 2026» en la zona del negocio. Una zona vieja que el navegador no conoce («GMT-6») no tumba la pantalla (Codex r5 #5). */
function fechaLarga(iso: string, locale: string, timeZone: string): string {
	const opciones = { day: 'numeric', month: 'long', year: 'numeric' } as const
	try {
		return new Intl.DateTimeFormat(locale, { ...opciones, timeZone }).format(new Date(iso))
	} catch {
		return new Intl.DateTimeFormat(locale, { ...opciones, timeZone: 'America/Mexico_City' }).format(new Date(iso))
	}
}

// ─── Section Header ─────────────────────────────────────────────────────────
function SectionHeader({
	icon: Icon,
	title,
	description,
	gradient,
}: {
	icon: React.ElementType
	title: string
	description: string
	gradient: string
}) {
	return (
		<div className="flex items-start gap-3 mb-5">
			<div className={cn('p-2 rounded-xl bg-linear-to-br', gradient)}>
				<Icon className="h-5 w-5" />
			</div>
			<div className="min-w-0">
				<h3 className="font-semibold text-sm">{title}</h3>
				<p className="text-xs text-muted-foreground mt-0.5">{description}</p>
			</div>
		</div>
	)
}

// ─── Field Row ──────────────────────────────────────────────────────────────
function FieldRow({
	label,
	description,
	suffix,
	prefix,
	error,
	hint,
	inputProps,
}: {
	label: string
	description: string
	suffix?: string
	prefix?: React.ReactNode
	error?: string
	hint?: React.ReactNode
	inputProps: React.ComponentProps<'input'>
}) {
	return (
		<div className="space-y-1.5">
			<Label className="text-sm font-medium">{label}</Label>
			<div className="flex items-center gap-2">
				{prefix}
				<div className="relative flex-1">
					{/* `scroll-mb`: al enfocar el campo con error, su aviso queda arriba de la barra fija de «Guardar», no tapado por ella. */}
					<Input
						className={cn('h-9 w-full scroll-mb-40', suffix && 'pr-24')}
						{...inputProps}
					/>
					{suffix && (
						<span className="absolute inset-y-0 right-3 flex items-center pointer-events-none select-none text-xs text-muted-foreground whitespace-nowrap">
							{suffix}
						</span>
					)}
				</div>
			</div>
			<p className="text-[11px] text-muted-foreground leading-relaxed">{description}</p>
			{hint}
			{error && <p className="text-xs text-destructive">{error}</p>}
		</div>
	)
}

// ─── Main Component ─────────────────────────────────────────────────────────
function AjustesDelPrograma() {
	const { venueId } = useCurrentVenue()
	const { toast } = useToast()
	const queryClient = useQueryClient()
	const { t, i18n } = useTranslation('loyalty')
	const { t: tCommon } = useTranslation()

	const [enableExpiration, setEnableExpiration] = useState(false)
	// La versión del SERVIDOR que el formulario tiene como base: los avisos (la expiración) comparan contra ESTA, no contra la copia en
	// memoria, que puede traer una lectura vieja (Codex r2 #3).
	const [vigente, setVigente] = useState<LoyaltyConfig | null>(null)
	const { venueTimezone } = useVenueDateTime()

	// Fetch loyalty config
	// hz:77672fb6:D4 (Codex r5 #1): copia PROPIA de esta pantalla, que no se queda en memoria al salir (`gcTime: 0`). Como el formulario
	// sólo se escribe al abrir y al guardar, al volver por el menú tiene que esperar una lectura fresca, no la copia de la visita
	// anterior. Cuelga de ['loyalty-config', venueId]: lo que invalida esa clave (otras pantallas de lealtad) también la alcanza.
	// Con el plan y sin él son lecturas distintas (hz:39ee10e9:D2): si vuelve con la pantalla abierta, el «sin permiso» de antes, aunque
	// siga en camino, no es la respuesta de ahora; y si la de ahora falla se dice, no se enseña la vieja. Lo escrito no se toca.
	const { hasAccess } = useTierFeatureAccess('LOYALTY_PROGRAM')
	const claveDeAjustes = useMemo(() => ['loyalty-config', venueId, 'ajustes', hasAccess], [venueId, hasAccess])
	const configQuery = useQuery({
		queryKey: claveDeAjustes,
		queryFn: () => loyaltyService.getConfig(venueId),
		gcTime: 0,
	})
	const { data: config, isLoading } = configQuery

	const {
		register,
		handleSubmit,
		setValue,
		getValues,
		watch,
		reset,
		formState: { errors, isDirty, dirtyFields },
	} = useForm<FormData>({
		resolver: zodResolver(schema),
		defaultValues: {
			active: true,
			pointsPerDollar: 1,
			pointsPerVisit: 0,
			redemptionRate: 0.01,
			minPointsRedeem: 100,
			pointsExpireDays: null,
		},
	})

	// hz:77672fb6:D4 (founder, 6-dic: «lo que tú decidas» → B): mientras dice «Guardando…» los campos se ven en gris y no se puede
	// escribir; al terminar, el formulario toma LO GUARDADO (la respuesta del PUT), aunque la lectura de después falle. Antes, cada
	// lectura hacía `reset` de todo: lo que el DUEÑO escribía mientras guardaba desaparecía con el botón apagado. Se probó primero
	// seguir escribiendo y mezclar (A): dos rondas de Codex encontraron casos de la misma familia (lecturas que se cruzan con lo
	// escrito); con los campos quietos no hay nada que mezclar (docs/audit/2026-12-06-d4-puntos-guardando/ del workspace).
	// El formulario lo escriben: abrir la pantalla (o cambiar de negocio), terminar de guardar, y una lectura más nueva cuando el DUEÑO
	// no tiene nada pendiente (ver el efecto junto a `camposQuietos`). Con cambios pendientes, una lectura no los toca: lo que otro
	// administrador cambie se ve al guardar (la respuesta trae todo al día y sólo viajan los campos de este dueño) o al recargar.
	// Al aplicar una versión sólo cambia en pantalla el campo cuyo número de verdad cambió («1.0» de «1.05», Codex r3 #1 y r4 #1).
	const base = useRef<{ venueId: string } | null>(null)
	const [guardando, setGuardando] = useState(false)
	const focoAntes = useRef<HTMLElement | null>(null)
	const ponerDelServidor = useCallback(
		(version: LoyaltyConfig) => {
			const valores = aFormulario(version)
			const actuales = getValues()
			reset(valores, { keepValues: true })
			for (const campo of CAMPOS) if (!Object.is(actuales[campo], valores[campo])) setValue(campo, valores[campo])
			setEnableExpiration(valores.pointsExpireDays !== null)
			base.current = { venueId: version.venueId }
			setVigente(version)
		},
		[getValues, reset, setValue],
	)


	const watchedActive = watch('active')
	const watchedRedemptionRate = watch('redemptionRate')
	const watchedPointsPerDollar = watch('pointsPerDollar')
	const watchedPointsPerVisit = watch('pointsPerVisit')
	const watchedMinPoints = watch('minPointsRedeem')
	const watchedExpireDays = watch('pointsExpireDays')

	// Update mutation
	const updateMutation = useMutation({
		mutationFn: (cambios: UpdateLoyaltyConfigRequest) => loyaltyService.updateConfig(venueId, cambios),
		// hz:77672fb6:D4: lo guardado es la base nueva en cuanto llega. Si una lectura que llegó mientras guardaba es más nueva que la
		// respuesta (otro administrador guardó después), gana ésa. La copia en memoria también queda al día, para que la pantalla no
		// compare contra lo de antes aunque la lectura de después falle.
		onSuccess: guardado => {
			const clave = claveDeAjustes
			const enMemoria = queryClient.getQueryData<LoyaltyConfig>(clave)
			const masNueva = enMemoria && enMemoria.venueId === guardado.venueId && esMasNueva(enMemoria, guardado) ? enMemoria : guardado
			if (masNueva === guardado) queryClient.setQueryData<LoyaltyConfig>(clave, anterior => (anterior ? { ...anterior, ...guardado } : guardado))
			ponerDelServidor(masNueva)
			toast({ title: t('settings.toasts.updateSuccess') })
			// Las demás pantallas de lealtad (tarjeta digital, promociones, ficha del cliente) leen ['loyalty-config', venueId].
			queryClient.invalidateQueries({ queryKey: ['loyalty-config', venueId] })
		},
		onError: (error: any) => {
			toast({
				title: tCommon('common.error'),
				description: error.response?.data?.message || t('settings.toasts.updateError'),
				variant: 'destructive',
			})
		},
	})

	// hz:ca384958:D11: `isPending` de TanStack Query llega un redibujo tarde y el botón sigue vivo: un doble clic mandaba dos
	// guardados. Candado síncrono (como «Guardar cambios» de la tarjeta digital, D5). Si falla, su `onError` ya avisa y lo escrito se
	// queda, pendiente de guardar.
	const candadoDeGuardar = useCandado()
	const onSubmit = (data: FormData) =>
		candadoDeGuardar(async () => {
			// Sólo lo que se cambió (D27, Codex r2 #3): si otro administrador apagó la expiración mientras éste editaba los puntos por peso,
			// guardar no la vuelve a prender con el valor viejo del formulario. Se arma AL TOCAR «Guardar»: sin red el guardado espera.
			const cambios: UpdateLoyaltyConfigRequest = {
				...(dirtyFields.active ? { active: data.active } : {}),
				...(dirtyFields.pointsPerDollar ? { pointsPerDollar: data.pointsPerDollar } : {}),
				...(dirtyFields.pointsPerVisit ? { pointsPerVisit: data.pointsPerVisit } : {}),
				...(dirtyFields.redemptionRate ? { redemptionRate: data.redemptionRate } : {}),
				...(dirtyFields.minPointsRedeem ? { minPointsRedeem: data.minPointsRedeem } : {}),
				...(dirtyFields.pointsExpireDays ? { pointsExpireDays: enableExpiration ? data.pointsExpireDays : null } : {}),
			}
			// Al guardar con Enter, el fieldset deshabilitado le quita el foco al campo: al terminar se le regresa (Codex r3 #2).
			focoAntes.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
			setGuardando(true)
			try {
				await updateMutation.mutateAsync(cambios)
			} catch {
				// Su `onError` ya avisa.
			} finally {
				setGuardando(false)
			}
		})
	// Los campos quietos desde el toque: `isPending` llega un redibujo tarde.
	const camposQuietos = guardando || updateMutation.isPending
	// Una lectura MÁS NUEVA se pone sola si AL LLEGAR el DUEÑO no tiene nada pendiente ni está guardando: así lo último del SERVIDOR se
	// ve (volver a la pantalla, salir y volver a media «Guardando…», otro administrador que guardó; Codex D4-mac r1 #1 y r2 #1 y #3).
	// Se decide al llegar, nunca después: si llegó con cambios pendientes y el DUEÑO teclea hasta que el campo vuelve a valer lo
	// guardado («1.0» a media escritura de «1.05»), no se aplica tarde encima de lo que escribe (Codex r4 #1).
	const sinPendientes = useRef(true)
	sinPendientes.current = !isDirty && !camposQuietos
	useEffect(() => {
		if (!config) return
		// La primera lectura, o la de otro negocio (cambio de sucursal: nada de lo escrito para el anterior se conserva).
		if (base.current?.venueId !== config.venueId) return ponerDelServidor(config)
		if (sinPendientes.current && vigente && esMasNueva(config, vigente)) ponerDelServidor(config)
	}, [config, vigente, ponerDelServidor])
	useEffect(() => {
		if (camposQuietos || !focoAntes.current) return
		const elemento = focoAntes.current
		focoAntes.current = null
		const sinFoco = !document.activeElement || document.activeElement === document.body
		// Sin mover la pantalla: el DUEÑO pudo subir a revisar otra sección mientras guardaba (Codex r4 #2).
		if (sinFoco && elemento.isConnected) elemento.focus({ preventScroll: true })
	}, [camposQuietos])

	// Format currency
	const formatCurrency = useMemo(
		() => (amount: number) => {
			return new Intl.NumberFormat(getIntlLocale(i18n.language), {
				style: 'currency',
				currency: 'MXN',
			}).format(amount)
		},
		[i18n.language],
	)

	// Live preview calculations
	const exampleSpend = 500
	// Como el SERVIDOR: lo gastado da puntos redondeados HACIA ABAJO (`puntosPorGasto`).
	const earnedPoints = puntosPorGasto(exampleSpend, watchedPointsPerDollar || 0) + (watchedPointsPerVisit || 0)
	const exampleDiscount = (watchedMinPoints || 100) * (watchedRedemptionRate || 0)

	// D27: desde qué día cuentan sus días los puntos que los clientes ya tenían (el SERVIDOR la fija al prender, reactivar o acortar).
	// Lo que el SERVIDOR hará al guardar (updateLoyaltyConfig): el reloj arranca HOY si el vencimiento queda prendido (programa activo y días)
	// y antes no lo estaba, o si se acortan los días. Si no, sigue contando desde la fecha guardada. El texto dice exactamente eso (Codex r8 #2).
	const guardada = vigente ?? config
	const vencimientoGuardado = !!guardada?.active && (guardada?.pointsExpireDays ?? 0) > 0
	const vencimientoAlGuardar = !!watchedActive && enableExpiration && (watchedExpireDays ?? 0) > 0
	const arrancaAlGuardar =
		vencimientoAlGuardar && (!vencimientoGuardado || (watchedExpireDays ?? 0) < (guardada?.pointsExpireDays ?? 0))
	const expiraDesde =
		vencimientoAlGuardar && !arrancaAlGuardar && guardada?.pointsExpireSince
			? fechaLarga(guardada.pointsExpireSince, getIntlLocale(i18n.language), venueTimezone)
			: null


	if (isLoading) {
		return (
			<FeatureGate feature="LOYALTY_PROGRAM">
				<div className="p-6 space-y-6">
					<div className="animate-pulse space-y-2">
						<div className="h-7 bg-muted rounded-lg w-48" />
						<div className="h-4 bg-muted rounded w-72" />
					</div>
					<div className="grid grid-cols-12 gap-4">
						<div className="col-span-12 lg:col-span-8 space-y-4">
							<div className="h-52 bg-muted/50 rounded-2xl" />
							<div className="h-64 bg-muted/50 rounded-2xl" />
						</div>
						<div className="col-span-12 lg:col-span-4 space-y-4">
							<div className="h-72 bg-muted/50 rounded-2xl" />
							<div className="h-44 bg-muted/50 rounded-2xl" />
						</div>
					</div>
				</div>
			</FeatureGate>
		)
	}

	// Sin la lectura, el formulario traería los valores de fábrica y al guardar pisaría la configuración real.
	if (config === undefined) {
		return (
			<FeatureGate feature="LOYALTY_PROGRAM">
				<div className="p-6">
					<AvisoDeCarga query={configQuery} hayDatos={false} />
				</div>
			</FeatureGate>
		)
	}

	return (
		<FeatureGate feature="LOYALTY_PROGRAM">
		<div className="p-6">
			{/* ── Header ── */}
			<div className="mb-6">
				<PageTitleWithInfo
					title={t('title')}
					className="text-2xl font-bold"
					tooltip={t('info.loyalty')}
				/>
				<p className="text-muted-foreground text-sm">{t('subtitle')}</p>
			</div>

			<form onSubmit={handleSubmit(onSubmit)}>
				{/* hz:77672fb6:D4: mientras dice «Guardando…», todo en gris (un `fieldset` deshabilitado apaga campos e interruptores). */}
				{/* Para lectores de pantalla: al guardar con Enter el foco sale del campo y el botón en gris no lo anuncia (Codex r5 #2). */}
				<span role="status" aria-live="polite" className="sr-only" data-testid="loyalty-saving-status">
					{camposQuietos ? t('settings.saving') : ''}
				</span>
				<fieldset disabled={camposQuietos} aria-busy={camposQuietos} className="m-0 min-w-0 border-0 p-0" data-testid="loyalty-fields">
				<div className="grid grid-cols-12 gap-4">
					{/* ━━━━━━━━━━━━━━━ LEFT COLUMN (8 cols) ━━━━━━━━━━━━━━━ */}
					<div className="col-span-12 lg:col-span-8 space-y-4">
						{/* ── Program Status ── */}
						<GlassCard className="p-5">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-3">
									<div
										className={cn(
											'p-2.5 rounded-xl transition-colors duration-300',
											watchedActive
												? 'bg-linear-to-br from-green-500/20 to-green-500/5'
												: 'bg-linear-to-br from-muted-foreground/10 to-muted-foreground/5',
										)}
									>
										<Award
											className={cn(
												'h-5 w-5 transition-colors duration-300',
												watchedActive ? 'text-green-600 dark:text-green-400' : 'text-muted-foreground',
											)}
										/>
									</div>
									<div>
										<h3 className="font-semibold text-sm">{t('settings.status.label')}</h3>
										<p className="text-xs text-muted-foreground">{t('settings.status.description')}</p>
									</div>
								</div>
								<div className="flex items-center gap-3">
									<span
										className={cn(
											'text-xs font-medium px-2 py-0.5 rounded-full transition-colors duration-300',
											watchedActive
												? 'bg-green-500/10 text-green-600 dark:text-green-400'
												: 'bg-muted text-muted-foreground',
										)}
									>
										{watchedActive ? t('settings.status.active') : t('settings.status.inactive')}
									</span>
									<Switch checked={watchedActive} onCheckedChange={checked => setValue('active', checked, { shouldDirty: true })} />
								</div>
							</div>
						</GlassCard>

						{/* ── Earning Rules ── */}
						<GlassCard className="p-5">
							<SectionHeader
								icon={TrendingUp}
								title={t('settings.earning.title')}
								description={t('settings.earning.description')}
								gradient="from-blue-500/20 to-blue-500/5 text-blue-600 dark:text-blue-400"
							/>
							<div className="space-y-5">
								<FieldRow
									label={t('settings.earning.pointsPerDollar.label')}
									description={t('settings.earning.pointsPerDollar.description')}
									suffix={t('settings.earning.pointsPerDollar.suffix')}
									hint={<p className="text-[11px] text-muted-foreground leading-relaxed">{t('settings.earning.pointsPerDollar.rounding')}</p>}
									error={errors.pointsPerDollar?.message ? t(errors.pointsPerDollar.message) : undefined}
									inputProps={
										{
											type: 'number',
											step: '0.01',
											min: '0',
											max: '999.99',
											'data-testid': 'loyalty-points-per-dollar',
											...register('pointsPerDollar', { valueAsNumber: true }),
										} as React.ComponentProps<'input'>
									}
								/>

								<div className="border-t border-border/50" />

								<FieldRow
									label={t('settings.earning.pointsPerVisit.label')}
									description={t('settings.earning.pointsPerVisit.description')}
									suffix={t('settings.earning.pointsPerVisit.suffix')}
									error={errors.pointsPerVisit?.message ? t(errors.pointsPerVisit.message) : undefined}
									inputProps={{ type: 'number', min: '0', ...register('pointsPerVisit', { valueAsNumber: true }) }}
								/>
							</div>
						</GlassCard>

						{/* ── Redemption Rules ── */}
						<GlassCard className="p-5">
							<SectionHeader
								icon={Gift}
								title={t('settings.redemption.title')}
								description={t('settings.redemption.description')}
								gradient="from-purple-500/20 to-purple-500/5 text-purple-600 dark:text-purple-400"
							/>
							<div className="space-y-5">
								<FieldRow
									label={t('settings.redemption.redemptionRate.label')}
									description={t('settings.redemption.redemptionRate.description')}
									suffix={t('settings.redemption.redemptionRate.suffix')}
									error={errors.redemptionRate?.message ? t(errors.redemptionRate.message) : undefined}
									prefix={<span className="text-sm text-muted-foreground">$</span>}
									hint={
										watchedRedemptionRate > 0 ? (
											<p className="text-[11px] text-primary font-medium">
												{t('settings.redemption.redemptionRate.example', {
													points: watchedMinPoints || 100,
													value: formatCurrency((watchedMinPoints || 100) * watchedRedemptionRate),
												})}
											</p>
										) : null
									}
									inputProps={{ type: 'number', step: '0.0001', min: '0', ...register('redemptionRate', { valueAsNumber: true }) }}
								/>

								<div className="border-t border-border/50" />

								<FieldRow
									label={t('settings.redemption.minPointsRedeem.label')}
									description={t('settings.redemption.minPointsRedeem.description')}
									suffix={t('settings.redemption.minPointsRedeem.suffix')}
									error={errors.minPointsRedeem?.message ? t(errors.minPointsRedeem.message) : undefined}
									inputProps={{ type: 'number', min: '0', ...register('minPointsRedeem', { valueAsNumber: true }) }}
								/>
							</div>
						</GlassCard>

						{/* ── Expiration ── */}
						<GlassCard className="p-5">
							<SectionHeader
								icon={Clock}
								title={t('settings.expiration.title')}
								description={t('settings.expiration.description')}
								gradient="from-orange-500/20 to-orange-500/5 text-orange-600 dark:text-orange-400"
							/>

							<div className="flex items-center justify-between mb-4">
								<div>
									<p className="text-sm font-medium">{t('settings.expiration.enabled.label')}</p>
									<p className="text-xs text-muted-foreground">{t('settings.expiration.enabled.description')}</p>
								</div>
								<Switch
									checked={enableExpiration}
									onCheckedChange={checked => {
										setEnableExpiration(checked)
										if (!checked) {
											setValue('pointsExpireDays', null, { shouldDirty: true })
										} else {
											setValue('pointsExpireDays', 365, { shouldDirty: true })
										}
									}}
								/>
							</div>

							{enableExpiration ? (
								<div className="pt-4 border-t border-border/50">
									<FieldRow
										label={t('settings.expiration.days.label')}
										description={t('settings.expiration.days.description')}
										suffix={t('settings.expiration.days.suffix')}
										error={errors.pointsExpireDays?.message ? t(errors.pointsExpireDays.message) : undefined}
										inputProps={{ type: 'number', min: '1', ...register('pointsExpireDays', { valueAsNumber: true }) }}
									/>
									{watchedExpireDays ? (
										<div className="mt-3 space-y-1 text-[11px] text-muted-foreground leading-relaxed" data-testid="loyalty-expiration-rule">
											{watchedActive ? (
												<p>{t('settings.expiration.rule', { days: watchedExpireDays })}</p>
											) : (
												<p>{t('settings.expiration.programOff')}</p>
											)}
											{expiraDesde && <p>{t('settings.expiration.since', { date: expiraDesde })}</p>}
											{arrancaAlGuardar && <p className="text-amber-600 dark:text-amber-400">{t('settings.expiration.shorterRestarts')}</p>}
										</div>
									) : null}
								</div>
							) : (
								<p className="text-xs text-muted-foreground italic">{t('settings.expiration.days.neverExpire')}</p>
							)}
						</GlassCard>
					</div>

					{/* ━━━━━━━━━━━━━━━ RIGHT COLUMN (4 cols) ━━━━━━━━━━━━━━━ */}
					<div className="col-span-12 lg:col-span-4 space-y-4">
						{/* ── Live Preview ── */}
						<GlassCard className="p-5 lg:sticky lg:top-4" data-testid="loyalty-preview-card">
							<div className="flex items-center gap-2 mb-4">
								<Sparkles className="h-4 w-4 text-amber-500" />
								<h3 className="font-semibold text-sm">{t('settings.previewTitle')}</h3>
							</div>

							{/* Earn flow */}
							<div className="rounded-xl bg-muted/40 p-4 space-y-3">
								<p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
									{t('settings.earning.title')}
								</p>
								<div className="flex items-center gap-2">
									<div className="flex-1 text-center">
										<p className="text-lg font-bold">{formatCurrency(exampleSpend)}</p>
										<p className="text-[10px] text-muted-foreground">
											{t('transactions.reasons.purchase', { defaultValue: 'Compra' })}
										</p>
									</div>
									<ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
									<div className="flex-1 text-center">
										<div className="flex items-center justify-center gap-1">
											<Coins className="h-4 w-4 text-amber-500" />
											<p className="text-lg font-bold text-amber-600 dark:text-amber-400">{earnedPoints}</p>
										</div>
										<p className="text-[10px] text-muted-foreground">{t('pointsLabel')}</p>
									</div>
								</div>
								{(watchedPointsPerVisit || 0) > 0 && (
									<p className="text-[10px] text-center text-muted-foreground">
										+{watchedPointsPerVisit} {t('transactions.reasons.visit', { defaultValue: 'bonus visita' })}
									</p>
								)}
							</div>

							{/* Divider */}
							<div className="flex items-center gap-2 my-3">
								<div className="flex-1 border-t border-border/50" />
								<Star className="h-3 w-3 text-muted-foreground/50" />
								<div className="flex-1 border-t border-border/50" />
							</div>

							{/* Redeem flow */}
							<div className="rounded-xl bg-muted/40 p-4 space-y-3">
								<p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
									{t('settings.redemption.title')}
								</p>
								<div className="flex items-center gap-2">
									<div className="flex-1 text-center">
										<div className="flex items-center justify-center gap-1">
											<Coins className="h-4 w-4 text-amber-500" />
											<p className="text-lg font-bold">{watchedMinPoints || 100}</p>
										</div>
										<p className="text-[10px] text-muted-foreground">{t('pointsLabel')}</p>
									</div>
									<ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
									<div className="flex-1 text-center">
										<p className="text-lg font-bold text-green-600 dark:text-green-400">{formatCurrency(exampleDiscount)}</p>
										<p className="text-[10px] text-muted-foreground">
											{t('redeem.preview.discount', { defaultValue: 'Descuento' })}
										</p>
									</div>
								</div>
							</div>

							{/* Expiration note */}
							{enableExpiration && (watchedExpireDays ?? 0) > 0 && (
								<div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
									<Clock className="h-3 w-3 shrink-0" />
									<span>
										{t('settings.expiration.days.description')} ({watchedExpireDays} {t('settings.expiration.days.suffix')})
									</span>
								</div>
							)}
						</GlassCard>
					</div>
				</div>
				</fieldset>

				{/* ── Save Button ──
				    D29 (25-nov): antes vivía bajo la vista previa pegajosa, que lo tapaba al bajar (y en una ventana baja lo dejaba fuera de
				    la vista). Ahora es una barra pegada abajo del formulario, en todos los tamaños: siempre a la vista y nada la tapa. */}
				<PermissionGate permission="loyalty:update">
					<div
						className="sticky bottom-0 z-10 -mx-6 mt-4 flex justify-end border-t border-border/50 bg-background/95 px-6 py-3 backdrop-blur"
						data-testid="loyalty-save-bar"
					>
						<Button type="submit" className="w-full sm:w-auto" data-tour="loyalty-save" disabled={!isDirty || updateMutation.isPending}>
							{updateMutation.isPending ? (
								<>
									<div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent mr-2" />
									{t('settings.saving')}
								</>
							) : (
								t('settings.save')
							)}
						</Button>
					</div>
				</PermissionGate>
			</form>
		</div>
		</FeatureGate>
	)
}

export default function LoyaltySettings() {
	return (
		<>
			<LoGanadoCard />
			<AjustesDelPrograma />
		</>
	)
}
