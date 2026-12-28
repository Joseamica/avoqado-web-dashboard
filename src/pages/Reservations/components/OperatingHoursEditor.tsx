import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { TimePicker } from '@/components/ui/time-picker'
import { turnosCompletos } from '@/pages/OnlineOrdering/lib/hours'
import type { DaySchedule, OperatingHours } from '@/types/reservation'

const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
const MAX_RANGES = 3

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

	const updateRange = useCallback(
		(day: keyof OperatingHours, index: number, field: 'open' | 'close', time: string) => {
			const current = value[day]
			const newRanges = current.ranges.map((r, i) => (i === index ? { ...r, [field]: time } : r))
			updateDay(day, { ...current, ranges: newRanges })
		},
		[value, updateDay],
	)

	const addRange = useCallback(
		(day: keyof OperatingHours) => {
			const current = value[day]
			if (current.ranges.length >= MAX_RANGES) return
			updateDay(day, { ...current, ranges: [...current.ranges, { open: '', close: '' }] })
		},
		[value, updateDay],
	)

	const removeRange = useCallback(
		(day: keyof OperatingHours, index: number) => {
			const current = value[day]
			if (current.ranges.length <= 1) return
			updateDay(day, { ...current, ranges: current.ranges.filter((_, i) => i !== index) })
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
								<div className="space-y-2">
									{schedule.ranges.map((range, index) => (
										<div key={index} className="flex flex-wrap items-center gap-1 sm:gap-2">
											<TimePicker
												value={range.open}
												onChange={time => updateRange(day, index, 'open', time)}
												label=""
												className="min-w-fit max-w-[120px] flex-1 px-2 sm:px-4"
												placeholder="--:--"
											/>
											<span className="text-muted-foreground">—</span>
											<TimePicker
												value={range.close}
												onChange={time => updateRange(day, index, 'close', time)}
												label=""
												className="min-w-fit max-w-[120px] flex-1 px-2 sm:px-4"
												placeholder="--:--"
											/>
											{schedule.ranges.length > 1 && (
												<Button
													type="button"
													variant="ghost"
													size="icon"
													className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
													onClick={() => removeRange(day, index)}
													title={t('settings.operatingHours.removeRange')}
												>
													<X className="h-4 w-4" />
												</Button>
											)}
										</div>
									))}
									{schedule.ranges.length < MAX_RANGES && (
										<Button
											type="button"
											variant="ghost"
											size="sm"
											className="text-xs h-7"
											onClick={() => addRange(day)}
										>
											<Plus className="h-3 w-3 mr-1" />
											{t('settings.operatingHours.addRange')}
										</Button>
									)}
								</div>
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
