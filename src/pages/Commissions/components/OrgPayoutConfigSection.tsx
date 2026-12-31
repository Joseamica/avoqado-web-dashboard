import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CreditCard, Check } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { useAccess } from '@/hooks/use-access'
import {
	useOrgPayoutConfig,
	useUpsertOrgPayoutConfig,
} from '@/hooks/useCommissions'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import type { OrgPayoutConfigInput } from '@/types/commission'

const PERIODS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'QUARTERLY'] as const
const METHODS = ['CASH', 'BANK_TRANSFER'] as const

export default function OrgPayoutConfigSection() {
	const { t } = useTranslation('commissions')
	const { can } = useAccess()
	const { toast } = useToast()

	const orgPayoutQuery = useOrgPayoutConfig()
	const { data: orgPayoutConfig, isLoading } = orgPayoutQuery
	// `null` = sin configurar, y se puede crear. `undefined` = la lectura no llegó: guardar pisaría la de toda la organización.
	const lecturaLista = orgPayoutConfig !== undefined
	const upsertMutation = useUpsertOrgPayoutConfig()

	// Se ve lo guardado con los cambios de esta persona encima, y sólo viajan los cambios: lo que otra guardó, aquí o en otra sucursal, no se regresa.
	const [cambios, setCambios] = useState<OrgPayoutConfigInput>({})
	const hasChanges = Object.keys(cambios).length > 0
	const { aggregationPeriod, requireApproval, paymentMethods } = {
		aggregationPeriod: 'MONTHLY',
		requireApproval: true,
		paymentMethods: ['CASH', 'BANK_TRANSFER'],
		...orgPayoutConfig,
		...cambios,
	}
	const cambiar = (nuevo: OrgPayoutConfigInput) => setCambios(antes => ({ ...antes, ...nuevo }))

	if (!can('commissions:org-manage')) return null

	const togglePaymentMethod = (method: string) => {
		const next = paymentMethods.includes(method) ? paymentMethods.filter(m => m !== method) : [...paymentMethods, method]
		// Must have at least one method
		if (next.length > 0) cambiar({ paymentMethods: next })
	}

	const handleSave = async () => {
		try {
			await upsertMutation.mutateAsync(orgPayoutConfig ? cambios : { aggregationPeriod, requireApproval, paymentMethods })
			// Lo que se cambió mientras contestaba sigue sin guardar; lo ya guardado no se vuelve a mandar.
			setCambios(ahora => Object.fromEntries(Object.entries(ahora).filter(([campo, valor]) => valor !== cambios[campo as keyof typeof cambios])))
			toast({ title: t('orgPayout.saveSuccess') })
		} catch {
			toast({ title: t('orgPayout.error'), variant: 'destructive' })
		}
	}

	return (
		<div className="rounded-2xl border border-purple-500/30 bg-purple-500/5 p-6 space-y-4">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex items-center gap-3">
					<div className="p-2 rounded-xl bg-purple-500/10">
						<CreditCard className="h-5 w-5 text-purple-600 dark:text-purple-400" />
					</div>
					<div>
						<h3 className="font-semibold">{t('orgPayout.title')}</h3>
						<p className="text-sm text-muted-foreground">{t('orgPayout.description')}</p>
					</div>
				</div>
				{hasChanges && lecturaLista && (
					<Button
						size="sm"
						onClick={handleSave}
						disabled={upsertMutation.isPending}
						className="cursor-pointer"
					>
						<Check className="h-4 w-4 mr-1" />
						{t('orgPayout.save')}
					</Button>
				)}
			</div>

			<AvisoDeCarga query={orgPayoutQuery} hayDatos={lecturaLista} />
			{isLoading ? (
				<Skeleton className="h-28 w-full rounded-xl" />
			) : !lecturaLista ? null : (
				<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
					{/* Aggregation Period */}
					<div className="space-y-2">
						<Label className="text-sm font-medium">{t('orgPayout.aggregationPeriod')}</Label>
						<Select
							value={aggregationPeriod}
							onValueChange={(v) => cambiar({ aggregationPeriod: v })}
						>
							<SelectTrigger className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{PERIODS.map(p => (
									<SelectItem key={p} value={p}>
										{t(`orgPayout.periods.${p}`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					{/* Require Approval */}
					<div className="space-y-2">
						<Label className="text-sm font-medium">{t('orgPayout.requireApproval')}</Label>
						<div className="flex items-center gap-2 mt-2">
							<Switch
								checked={requireApproval}
								onCheckedChange={(v) => cambiar({ requireApproval: v })}
							/>
							<span className="text-sm text-muted-foreground">
								{requireApproval ? t('config.active') : t('config.inactive')}
							</span>
						</div>
					</div>

					{/* Payment Methods */}
					<div className="space-y-2">
						<Label className="text-sm font-medium">{t('orgPayout.paymentMethods')}</Label>
						<div className="flex flex-wrap gap-2 mt-1">
							{METHODS.map(method => (
								<Badge
									key={method}
									variant={paymentMethods.includes(method) ? 'default' : 'outline'}
									className={cn(
										'cursor-pointer transition-colors',
										paymentMethods.includes(method) && 'bg-primary text-primary-foreground'
									)}
									onClick={() => togglePaymentMethod(method)}
								>
									{t(`orgPayout.methods.${method}`)}
								</Badge>
							))}
						</div>
					</div>
				</div>
			)}
		</div>
	)
}
