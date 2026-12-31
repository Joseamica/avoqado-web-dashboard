import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { turnosCompletos } from '@/pages/OnlineOrdering/lib/hours'
import type { DaySchedule, OperatingHours } from '@/types/reservation'
import { RangosDelDia } from './RangosDelDia'

const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const

interface OperatingHoursEditorProps {
	value: OperatingHours
	onChange: (hours: OperatingHours) => void
}

export function OperatingHoursEditor({ value, onChange }: OperatingHoursEditorProps) {
	const { t } = useTranslation('reservations')

	const updateDay = useCallback(
		(day: keyof OperatingHours, schedule: DaySchedule) => {
			onChange({ ...value, [day]: schedule })
		},
		[value, onChange],
	)

	const toggleDay = useCallback(
		(day: keyof OperatingHours) => {
			const current = value[day]
			const enabled = !current.enabled
			updateDay(day, {
				enabled,
				ranges: !enabled ? turnosCompletos(current.ranges) : current.ranges.length ? current.ranges : [{ open: '09:00', close: '22:00' }],
			})
		},
		[value, updateDay],
	)

	return (
		<div className="space-y-3">
			{DAY_KEYS.map(day => {
				const schedule = value[day]
				return (
					// Baja las horas debajo del día cuando no caben juntos: según su tarjeta, no la pantalla (en computadora también hay tarjetas angostas).
					<div key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-lg border border-input p-3">
						{/* Day toggle */}
						<div className="flex items-center gap-3 min-w-[140px] pt-1">
							<Switch checked={schedule.enabled} onCheckedChange={() => toggleDay(day)} />
							<Label className="text-sm font-medium">{t(`settings.operatingHours.days.${day}`)}</Label>
						</div>

						{/* Time ranges or "Closed" label */}
						<div className="min-w-0 flex-1 basis-[310px]">
							{schedule.enabled ? (
								<RangosDelDia ranges={schedule.ranges} onChange={ranges => updateDay(day, { ...schedule, ranges })} />
							) : (
								<span className="text-sm text-muted-foreground pt-1 inline-block">
									{t('settings.operatingHours.closed')}
								</span>
							)}
						</div>
					</div>
				)
			})}
		</div>
	)
}
