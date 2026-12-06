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
import { puntosPorGasto, tieneHastaDosDecimales } from './puntosPorGasto'

// ─── Schema ─────────────────────────────────────────────────────────────────
const schema = z.object({
	active: z.boolean(),
	// Encargo 08cc59: acepta centésimas (0.01 = 1 punto por cada $100), como el SERVIDOR (Decimal(5,2): hasta 999.99).
	pointsPerDollar: z
		.number()
		.min(0)
		.max(999.99, 'settings.earning.pointsPerDollar.tooBig')
		.refine(tieneHastaDosDecimales, 'settings.earning.pointsPerDollar.twoDecimals'),
	pointsPerVisit: z.number().min(0),
	redemptionRate: z.number().min(0),
	minPointsRedeem: z.number().min(0),
	pointsExpireDays: z.number().min(1).nullable(),
})

type FormData = z.infer<typeof schema>
const CAMPOS = Object.keys(schema.shape) as (keyof FormData)[]

/**
 * ¿`a` es una versión del SERVIDOR posterior a `b`? `mismaHoraCuenta`: dos escrituras en el mismo milisegundo empatan (la columna
 * sólo distingue milisegundos, Codex r2 #3); una lectura con la misma hora que la base sí se aplica. Sin fecha legible en alguna,
 * se toma como nueva (como antes: se aplica).
 */
function esMasNueva(a: Pick<LoyaltyConfig, 'updatedAt'>, b: Pick<LoyaltyConfig, 'updatedAt'>, mismaHoraCuenta = false): boolean {
	const fa = Date.parse(a.updatedAt)
	const fb = Date.parse(b.updatedAt)
	return Number.isNaN(fa) || Number.isNaN(fb) || fa > fb || (mismaHoraCuenta && fa === fb)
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
					<Input
						className={cn('h-9 w-full', suffix && 'pr-24')}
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
export default function LoyaltySettings() {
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
	const configQuery = useQuery({
		queryKey: ['loyalty-config', venueId],
		queryFn: () => loyaltyService.getConfig(venueId),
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

	// hz:77672fb6:D4: lo que el SERVIDOR tiene pasa a ser la base del formulario, SIN pisar lo que la persona ya escribió encima.
	// Antes, cada lectura hacía `reset` de todo: lo que el DUEÑO escribía mientras decía «Guardando…» desaparecía al llegar la
	// lectura de después, con el botón apagado. `referencias` = contra qué se mide «lo escribió»: la base anterior (al llegar una
	// lectura), lo que se mandó (al terminar de guardar), o las dos (tras un guardado fallido: el SERVIDOR pudo guardarlo y perderse la
	// respuesta, Codex r2 #2). Lo que no cambió toma el valor del SERVIDOR (también lo que otro administrador guardó). Un campo cuyo
	// número no cambia no se reescribe: el DUEÑO puede estar a media escritura («2.» de «2.5») y perdería el punto (Codex r2 #1).
	// `keepDirtyValues` de react-hook-form no sirve aquí: deja `isDirty` en falso con un campo cambiado.
	// La base sólo AVANZA: una versión del SERVIDOR (por `updatedAt`) más vieja que la base se ignora (Codex r1 #2).
	const base = useRef<{ venueId: string; updatedAt: string; valores: FormData } | null>(null)
	// Lo que se mandó al guardar, mientras sigue «Guardando…» (también si espera la red): las lecturas que llegan entretanto esperan a
	// la respuesta del guardado, porque contra la base vieja confundirían lo que el DUEÑO cambió con lo que no (Codex r1 #1).
	const enVuelo = useRef<FormData | null>(null)
	const tomarDelServidor = useCallback(
		(guardado: LoyaltyConfig, referencias: FormData[]) => {
			const delServidor = aFormulario(guardado)
			const actuales = getValues()
			const escritos = CAMPOS.filter(campo => referencias.some(referencia => !Object.is(actuales[campo], referencia[campo])))
			const quedan: FormData = { ...delServidor }
			for (const campo of escritos) Object.assign(quedan, { [campo]: actuales[campo] })
			// 1) lo del SERVIDOR es la base, sin tocar los campos; 2) sólo cambia en pantalla lo que el SERVIDOR trae distinto y nadie
			// escribió; 3) «pendiente de guardar» = lo que queda contra esa base.
			reset(delServidor, { keepValues: true })
			for (const campo of CAMPOS) {
				if (!escritos.includes(campo) && !Object.is(actuales[campo], delServidor[campo])) setValue(campo, delServidor[campo])
			}
			reset(quedan, { keepValues: true, keepDefaultValues: true })
			if (!escritos.includes('pointsExpireDays')) setEnableExpiration(delServidor.pointsExpireDays !== null)
			base.current = { venueId: guardado.venueId, updatedAt: guardado.updatedAt, valores: delServidor }
			setVigente(guardado)
		},
		[getValues, reset, setValue],
	)

	/**
	 * Una lectura del SERVIDOR: avanza la base si no es más vieja. Otro negocio (cambio de sucursal) no conserva nada de lo escrito.
	 * `tambienContra`: lo que se mandó en un guardado que falló (cuenta como escrito todo lo que difiera de la base O de eso).
	 */
	const leerDelServidor = useCallback(
		(leida: LoyaltyConfig, tambienContra?: FormData) => {
			const anterior = base.current
			if (!anterior || anterior.venueId !== leida.venueId) return tomarDelServidor(leida, [])
			if (enVuelo.current || !esMasNueva(leida, anterior, true)) return
			tomarDelServidor(leida, tambienContra ? [anterior.valores, tambienContra] : [anterior.valores])
		},
		[tomarDelServidor],
	)

	useEffect(() => {
		if (config) leerDelServidor(config)
	}, [config, leerDelServidor])

	const watchedActive = watch('active')
	const watchedRedemptionRate = watch('redemptionRate')
	const watchedPointsPerDollar = watch('pointsPerDollar')
	const watchedPointsPerVisit = watch('pointsPerVisit')
	const watchedMinPoints = watch('minPointsRedeem')
	const watchedExpireDays = watch('pointsExpireDays')

	// Update mutation
	const updateMutation = useMutation({
		mutationFn: ({ cambios }: { datos: FormData; cambios: UpdateLoyaltyConfigRequest }) => loyaltyService.updateConfig(venueId, cambios),
		// hz:77672fb6:D4: lo guardado es la base nueva en cuanto llega, sin esperar la lectura de después: si esa lectura falla, el botón
		// igual se apaga. Si una lectura que llegó mientras guardaba es más nueva que la respuesta (otro administrador guardó después),
		// gana ésa. Lo que se escribió MIENTRAS guardaba se queda, pendiente de guardar. La copia en memoria también queda al día, para
		// que los avisos de la pantalla (la expiración) no comparen contra lo de antes aunque la lectura falle (Codex r1 #4).
		onSuccess: (guardado, { datos }) => {
			const clave = ['loyalty-config', venueId]
			const enMemoria = queryClient.getQueryData<LoyaltyConfig>(clave)
			const masNueva = enMemoria && enMemoria.venueId === guardado.venueId && esMasNueva(enMemoria, guardado) ? enMemoria : guardado
			if (masNueva === guardado) queryClient.setQueryData<LoyaltyConfig>(clave, anterior => (anterior ? { ...anterior, ...guardado } : guardado))
			tomarDelServidor(masNueva, [datos])
			toast({ title: t('settings.toasts.updateSuccess') })
			queryClient.invalidateQueries({ queryKey: clave })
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
	// guardados. Candado síncrono (como «Guardar cambios» de la tarjeta digital, D5). Si falla, su `onError` ya avisa.
	const candadoDeGuardar = useCandado()
	const onSubmit = (data: FormData) =>
		candadoDeGuardar(async () => {
			// Sólo lo que se cambió (D27, Codex r2 #3): si otro administrador apagó la expiración mientras éste editaba los puntos por peso,
			// guardar no la vuelve a prender con el valor viejo del formulario. Se arma AL TOCAR «Guardar» (hz:77672fb6:D4, Codex r1 #3):
			// sin red el guardado espera, y lo que se escriba mientras no se cuela en él.
			const cambios: UpdateLoyaltyConfigRequest = {
				...(dirtyFields.active ? { active: data.active } : {}),
				...(dirtyFields.pointsPerDollar ? { pointsPerDollar: data.pointsPerDollar } : {}),
				...(dirtyFields.pointsPerVisit ? { pointsPerVisit: data.pointsPerVisit } : {}),
				...(dirtyFields.redemptionRate ? { redemptionRate: data.redemptionRate } : {}),
				...(dirtyFields.minPointsRedeem ? { minPointsRedeem: data.minPointsRedeem } : {}),
				...(dirtyFields.pointsExpireDays ? { pointsExpireDays: enableExpiration ? data.pointsExpireDays : null } : {}),
			}
			enVuelo.current = data
			let fallo = false
			try {
				await updateMutation.mutateAsync({ datos: data, cambios })
			} catch {
				fallo = true // Su `onError` ya avisa.
			} finally {
				enVuelo.current = null
			}
			// Lo que llegó del SERVIDOR mientras guardaba (y no se aplicó) se aplica ahora, si no es más viejo que la base.
			const enMemoria = queryClient.getQueryData<LoyaltyConfig>(['loyalty-config', venueId])
			if (enMemoria) leerDelServidor(enMemoria, fallo ? data : undefined)
		})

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
									error={errors.pointsPerVisit?.message}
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
									error={errors.redemptionRate?.message}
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
									error={errors.minPointsRedeem?.message}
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
							{enableExpiration && watchedExpireDays && (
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
