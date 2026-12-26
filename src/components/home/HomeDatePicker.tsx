import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { type DurationLikeObject } from 'luxon'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { getDateFnsLocale } from '@/utils/i18n-locale'
import { diaDelNegocio, diasEnteros, fechaDelNegocio, instantesDelNegocio } from '@/components/fechasDelSelector'

interface DateRange {
  from: Date
  to: Date
}

export type PresetId = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'lastYear' | 'custom'

interface Preset {
  id: PresetId
  labelKey: string
  /** Compute the range in venue tz (and its business-day hour); returns Date instants (UTC) */
  build: (tz: string, hora: number) => DateRange | null
}

// El periodo (día, semana, mes o año) que contiene el día de negocio de hoy, movido `antes` (hz:117e7d39:D6: con hora 4, a la 1:30
// «Hoy» todavía es ayer y cada día empieza a las 4:00; con 0, el calendario de siempre).
const periodo =
  (unidad: 'day' | 'week' | 'month' | 'year', antes: DurationLikeObject = {}) =>
  (tz: string, hora: number): DateRange => {
    const fecha = fechaDelNegocio(new Date(), tz, hora).minus(antes)
    return diasEnteros(fecha.startOf(unidad), fecha.endOf(unidad), hora)
  }

const presets: Preset[] = [
  { id: 'today', labelKey: 'newHome.datePicker.today', build: periodo('day') },
  { id: 'yesterday', labelKey: 'newHome.datePicker.yesterday', build: periodo('day', { days: 1 }) },
  { id: 'thisWeek', labelKey: 'newHome.datePicker.thisWeek', build: periodo('week') },
  { id: 'lastWeek', labelKey: 'newHome.datePicker.lastWeek', build: periodo('week', { weeks: 1 }) },
  { id: 'thisMonth', labelKey: 'newHome.datePicker.thisMonth', build: periodo('month') },
  { id: 'lastMonth', labelKey: 'newHome.datePicker.lastMonth', build: periodo('month', { months: 1 }) },
  { id: 'thisYear', labelKey: 'newHome.datePicker.thisYear', build: periodo('year') },
  { id: 'lastYear', labelKey: 'newHome.datePicker.lastYear', build: periodo('year', { years: 1 }) },
  { id: 'custom', labelKey: 'newHome.datePicker.custom', build: () => null },
]

const detectActivePreset = (range: DateRange, tz: string, hora: number): PresetId => {
  const target = (built: DateRange | null) => {
    if (!built) return false
    return Math.abs(built.from.getTime() - range.from.getTime()) < 60_000 && Math.abs(built.to.getTime() - range.to.getTime()) < 60_000
  }
  for (const preset of presets) {
    if (preset.id === 'custom') continue
    if (target(preset.build(tz, hora))) return preset.id
  }
  return 'custom'
}

interface HomeDatePickerProps {
  range: DateRange
  venueTimezone: string
  locale: string
  /**
   * `presetId`: el atajo que se tocó; `custom` si se eligió en el calendario. Si la pantalla no acepta los días tocados, regresa por qué:
   * la ventana lo dice, sigue abierta y no marca ese día.
   */
  onChange: (range: DateRange, presetId: PresetId) => string | void
  /** Optional CSS classes for the trigger button */
  className?: string
  /** Hora en que empieza el día de negocio (hz:117e7d39:D6); el Inicio de la fase 1 pasa `HORA_DE_CORTE`. Con 0, el calendario. */
  horaDeCorte?: number
}

export function HomeDatePicker({ range, venueTimezone, locale, onChange, className, horaDeCorte = 0 }: HomeDatePickerProps) {
  const { t } = useTranslation('home')
  const [open, setOpen] = useState(false)
  // El primer toque en el calendario ya es una selección, de ese solo día; aquí espera al segundo, que arma las fechas y cierra.
  const [primerDia, setPrimerDia] = useState<Date>()
  const [rechazo, setRechazo] = useState<string>()

  const activePreset = useMemo(() => detectActivePreset(range, venueTimezone, horaDeCorte), [range, venueTimezone, horaDeCorte])

  // El día de negocio de cada extremo: con las 4:00, el 5 solo dice «5 dic», no «5 dic – 6 dic».
  const triggerLabel = useMemo(() => {
    const fromDt = fechaDelNegocio(range.from, venueTimezone, horaDeCorte).setLocale(locale)
    const toDt = fechaDelNegocio(range.to, venueTimezone, horaDeCorte).setLocale(locale)
    if (fromDt.hasSame(toDt, 'day')) return fromDt.toFormat('d LLL')
    if (fromDt.hasSame(toDt, 'year')) return `${fromDt.toFormat('d LLL')} – ${toDt.toFormat('d LLL')}`
    return `${fromDt.toFormat('d LLL yyyy')} – ${toDt.toFormat('d LLL yyyy')}`
  }, [range, venueTimezone, locale, horaDeCorte])

  // El calendario pinta y devuelve DÍAS a la medianoche del navegador; el Inicio guarda INSTANTES del día del negocio.
  // Sin traducir, con la computadora en otra zona marcaba y mandaba el día de al lado (hz:38821b26:D1).
  const calendarSelected = useMemo(
    () => ({ from: diaDelNegocio(range.from, venueTimezone, horaDeCorte), to: diaDelNegocio(range.to, venueTimezone, horaDeCorte) }),
    [range, venueTimezone, horaDeCorte],
  )
  const defaultMonth = calendarSelected.from

  const alternar = (abre: boolean) => {
    setOpen(abre)
    setPrimerDia(undefined)
    setRechazo(undefined)
  }

  const applyPreset = (preset: Preset) => {
    const built = preset.build(venueTimezone, horaDeCorte)
    if (!built) return // 'custom' has no built range; user uses calendar directly
    onChange(built, preset.id)
    alternar(false)
  }

  const tocarDia = (dia: Date) => {
    const [from, to] = [primerDia ?? dia, dia].sort((a, b) => +a - +b)
    // Año, mes y día que marcó el calendario, construidos en la zona del negocio.
    const porQueNo = onChange(instantesDelNegocio({ from, to }, venueTimezone, horaDeCorte), 'custom') || undefined
    setRechazo(porQueNo)
    if (porQueNo) return
    if (primerDia) alternar(false)
    else setPrimerDia(dia)
  }

  return (
    <Popover open={open} onOpenChange={alternar} modal={false}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn('h-9 cursor-pointer gap-2 rounded-full border-input px-4 text-sm font-normal', className)}
          data-tour="home-performance-date"
        >
          <span className="text-muted-foreground">{t('newHome.datePicker.label')}</span>
          <span className="font-semibold">{triggerLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-auto overflow-y-auto rounded-2xl p-0"
      >
        {/* En el teléfono, los atajos arriba: al lado, el calendario se salía de la pantalla. */}
        <div className="flex flex-col sm:flex-row">
          <ul className="grid grid-cols-2 gap-1 border-b border-input p-3 sm:flex sm:w-44 sm:flex-col sm:border-b-0 sm:border-r">
            {presets.map(preset => {
              const isActive = preset.id === activePreset
              return (
                <li key={preset.id}>
                  <button
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={cn(
                      'flex min-h-10 w-full cursor-pointer items-center rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors sm:min-h-0',
                      isActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    {t(preset.labelKey)}
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="p-3 max-sm:[&_button]:size-10 max-sm:[&_th]:w-10">
            <Calendar
              mode="range"
              selected={primerDia ? { from: primerDia, to: primerDia } : calendarSelected}
              onDayClick={tocarDia}
              defaultMonth={defaultMonth}
              numberOfMonths={1}
              locale={getDateFnsLocale(locale)}
            />
            {rechazo && (
              // Pegado abajo: en un teléfono la ventana no cabe entera. Y sin ancho propio, para que el texto no la ensanche.
              <p role="alert" className="sticky bottom-0 -mb-3 w-0 min-w-full bg-popover py-3 text-sm font-medium text-destructive">
                {rechazo}
              </p>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
