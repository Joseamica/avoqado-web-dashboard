import { useTranslation } from 'react-i18next'
import { Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { TimePicker } from '@/components/ui/time-picker'
import type { DaySchedule } from '@/types/reservation'
import { cierraAlDiaSiguiente } from './horarioDelDia'

const MAX_RANGES = 3

interface RangosDelDiaProps {
  ranges: DaySchedule['ranges']
  onChange: (ranges: DaySchedule['ranges']) => void
  error?: boolean
}

/** A qué hora abre y cierra un día, hasta tres veces. */
export function RangosDelDia({ ranges, onChange, error }: RangosDelDiaProps) {
  const { t } = useTranslation('reservations')
  const cambiar = (index: number, field: 'open' | 'close', time: string) =>
    onChange(ranges.map((r, i) => (i === index ? { ...r, [field]: time } : r)))

  return (
    <div className="space-y-2">
      {ranges.map((range, index) => (
        <div key={index} className="flex flex-wrap items-center gap-1 sm:gap-2">
          <TimePicker
            value={range.open}
            onChange={time => cambiar(index, 'open', time)}
            label=""
            error={error}
            className="min-w-fit max-w-[120px] flex-1 px-2 sm:px-4"
            placeholder="--:--"
          />
          <span className="text-muted-foreground">—</span>
          <TimePicker
            value={range.close}
            onChange={time => cambiar(index, 'close', time)}
            label=""
            error={error}
            className="min-w-fit max-w-[120px] flex-1 px-2 sm:px-4"
            placeholder="--:--"
          />
          {ranges.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => onChange(ranges.filter((_, i) => i !== index))}
              title={t('settings.operatingHours.removeRange')}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
          {cierraAlDiaSiguiente(range) && (
            <span className="basis-full text-xs text-muted-foreground">
              {t('settings.operatingHours.closesNextDay', { time: range.close })}
            </span>
          )}
        </div>
      ))}
      {ranges.length < MAX_RANGES && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-xs h-7"
          onClick={() => onChange([...ranges, { open: '', close: '' }])}
        >
          <Plus className="h-3 w-3 mr-1" />
          {t('settings.operatingHours.addRange')}
        </Button>
      )}
    </div>
  )
}
