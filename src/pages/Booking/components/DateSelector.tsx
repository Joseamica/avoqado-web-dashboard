import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar } from '@/components/ui/calendar'
import { diaCerrado } from '@/pages/Reservations/components/horarioDelDia'
import type { OperatingHours, SpecialDate } from '@/types/reservation'

interface DateSelectorProps {
	selectedDate: Date | undefined
	onSelect: (date: Date | undefined) => void
	maxAdvanceDays: number
	timezone: string
	operatingHours?: OperatingHours
	/** Los días con su propio horario: uno cerrado sale en gris, y un domingo que abre se puede tocar. */
	specialDates?: SpecialDate[]
}

export function DateSelector({ selectedDate, onSelect, maxAdvanceDays, timezone, operatingHours, specialDates }: DateSelectorProps) {
	const { t } = useTranslation('reservations')

	const { fromDate, toDate } = useMemo(() => {
		const now = new Date()
		// Show today's date in venue timezone
		const venueNow = new Date(now.toLocaleString('en-US', { timeZone: timezone }))
		const from = new Date(venueNow.getFullYear(), venueNow.getMonth(), venueNow.getDate())
		const to = new Date(from)
		to.setDate(to.getDate() + maxAdvanceDays)
		return { fromDate: from, toDate: to }
	}, [maxAdvanceDays, timezone])

	const disabledMatchers = useMemo(
		() => [{ before: fromDate }, { after: toDate }, (fecha: Date) => diaCerrado(fecha, operatingHours, specialDates)],
		[fromDate, toDate, operatingHours, specialDates],
	)

	return (
		<div className="space-y-4">
			<h2 className="text-lg font-semibold">{t('publicBooking.date.title')}</h2>
			<div className="flex justify-center">
				<Calendar
					mode="single"
					selected={selectedDate}
					onSelect={onSelect}
					disabled={disabledMatchers}
					className="rounded-xl border"
				/>
			</div>
		</div>
	)
}
