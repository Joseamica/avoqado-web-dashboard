import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { AlertTriangle, CheckCircle2, HelpCircle, Info } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useReservationSettingsTour } from '@/hooks/useReservationSettingsTour'
import { cn } from '@/lib/utils'
import reservationService from '@/services/reservation.service'
import { ecommerceMerchantAPI } from '@/services/ecommerceMerchant.service'
import googleCalendarService from '@/services/googleCalendar.service'
import { GoogleCalendarConnectionCard } from '@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard'
import { GoogleCalendarDeadLetterBanner } from './components/GoogleCalendarDeadLetterBanner'
import { GoogleCalendarPrivacySection } from './components/GoogleCalendarPrivacySection'
import { AvisoDeCitasSinNadie, AvisoDeServiciosSinNadie } from './components/AvisosDeProfesionistas'
import { puedeAsignarPersona } from './components/PersonaDeLaCita'
import { ReservationStaffConfiguration } from './components/ReservationStaffConfiguration'
import { getReservationConflictCode, isStaffAwareSettings } from './create-reservation-staff'
import { useMesaDelGiro } from './mesa-del-giro'
import { buildStaffAwareSettingsPatch, readStaffAwareSettings } from './reservation-staff-settings'
import { SETTINGS_TABS, firstTabWithError, hashForTab, tabFromHash, tabsWithChanges, type SettingsTab } from './reservation-settings-tabs'
import { DAY_KEYS } from '@/pages/OnlineOrdering/lib/hours'
import type { CitasSinNadie, OperatingHours, ReservationSettings as ReservationSettingsData } from '@/types/reservation'

// ----------------------------------------------------------------------------
// Dropdown option lists — discrete values for what used to be free-form number
// inputs. Labels are pre-rendered for legibility; the form still stores the
// raw numeric value (or `null` for "sin límite"/"no requerir") so the API
// payload shape doesn't change.

type NullableOption = { value: number | null; label: string }
type NumberOption = { value: number; label: string }

const SLOT_INTERVAL_OPTIONS: NumberOption[] = [
  { value: 5, label: '5 minutos' },
  { value: 10, label: '10 minutos' },
  { value: 15, label: '15 minutos' },
  { value: 20, label: '20 minutos' },
  { value: 30, label: '30 minutos' },
  { value: 45, label: '45 minutos' },
  { value: 60, label: '1 hora' },
  { value: 90, label: '1 hora 30 minutos' },
  { value: 120, label: '2 horas' },
]

const DURATION_OPTIONS: NumberOption[] = [
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: 45, label: '45 minutos' },
  { value: 60, label: '1 hora' },
  { value: 90, label: '1 hora 30 minutos' },
  { value: 120, label: '2 horas' },
  { value: 180, label: '3 horas' },
  { value: 240, label: '4 horas' },
  { value: 360, label: '6 horas' },
  { value: 480, label: '8 horas' },
]

/** Cuánto dura una mesa reservada en línea. Sin minutos fijos la calcula el SERVIDOR según el grupo; esa opción se arma con su texto. */
const TABLE_DURATION_OPTIONS: NumberOption[] = [
  { value: 60, label: '1 hora' },
  { value: 90, label: '1 hora 30 minutos' },
  { value: 120, label: '2 horas' },
  { value: 150, label: '2 horas 30 minutos' },
  { value: 180, label: '3 horas' },
  { value: 240, label: '4 horas' },
]

const MAX_ADVANCE_DAYS_OPTIONS: NumberOption[] = [
  { value: 1, label: '1 día' },
  { value: 3, label: '3 días' },
  { value: 7, label: '1 semana' },
  { value: 14, label: '2 semanas' },
  { value: 30, label: '30 días' },
  { value: 60, label: '60 días' },
  { value: 90, label: '3 meses' },
  { value: 180, label: '6 meses' },
  { value: 365, label: '1 año' },
]

const MIN_NOTICE_OPTIONS: NumberOption[] = [
  { value: 0, label: 'Sin mínimo' },
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: 60, label: '1 hora' },
  { value: 120, label: '2 horas' },
  { value: 240, label: '4 horas' },
  { value: 720, label: '12 horas' },
  { value: 1440, label: '1 día' },
  { value: 2880, label: '2 días' },
  { value: 10080, label: '1 semana' },
]

const NO_SHOW_GRACE_OPTIONS: NumberOption[] = [
  { value: 5, label: '5 minutos' },
  { value: 10, label: '10 minutos' },
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: 45, label: '45 minutos' },
  { value: 60, label: '1 hora' },
  { value: 120, label: '2 horas' },
]

const PACING_MAX_OPTIONS: NullableOption[] = [
  // Server-side: null collapses to 1 for APPOINTMENTS_SERVICE (tableless
  // 1:1 services). Restaurants and venues with explicit values are
  // unaffected. Label flags the implicit floor so admins managing a
  // multi-resource service venue know to set the exact count.
  { value: null, label: 'Sin límite (1 para citas)' },
  { value: 1, label: '1 reserva' },
  { value: 2, label: '2 reservas' },
  { value: 3, label: '3 reservas' },
  { value: 5, label: '5 reservas' },
  { value: 10, label: '10 reservas' },
  { value: 20, label: '20 reservas' },
  { value: 50, label: '50 reservas' },
]

// Sin 0 %: el SERVIDOR no lo acepta. Para no recibir reservas en línea está «Habilitar reservaciones online».
const ONLINE_CAPACITY_OPTIONS: NumberOption[] = [
  { value: 25, label: '25%' },
  { value: 50, label: '50%' },
  { value: 75, label: '75%' },
  { value: 100, label: '100%' },
]

const DEPOSIT_FIXED_OPTIONS: NullableOption[] = [
  { value: null, label: 'Sin monto fijo' },
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
  { value: 200, label: '200' },
  { value: 500, label: '500' },
]

const DEPOSIT_PERCENT_OPTIONS: NullableOption[] = [
  { value: null, label: 'Sin porcentaje' },
  { value: 10, label: '10%' },
  { value: 15, label: '15%' },
  { value: 20, label: '20%' },
  { value: 25, label: '25%' },
  { value: 30, label: '30%' },
  { value: 50, label: '50%' },
  { value: 75, label: '75%' },
  { value: 100, label: '100%' },
]

const PARTY_SIZE_OPTIONS: NullableOption[] = [
  { value: null, label: 'No requerir' },
  { value: 2, label: '2 personas o más' },
  { value: 3, label: '3 personas o más' },
  { value: 4, label: '4 personas o más' },
  { value: 5, label: '5 personas o más' },
  { value: 6, label: '6 personas o más' },
  { value: 8, label: '8 personas o más' },
  { value: 10, label: '10 personas o más' },
  { value: 15, label: '15 personas o más' },
]

const MIN_HOURS_BEFORE_CANCEL_OPTIONS: NullableOption[] = [
  { value: null, label: 'Sin mínimo' },
  { value: 1, label: '1 hora antes' },
  { value: 2, label: '2 horas antes' },
  { value: 4, label: '4 horas antes' },
  { value: 8, label: '8 horas antes' },
  { value: 12, label: '12 horas antes' },
  { value: 24, label: '24 horas antes' },
  { value: 48, label: '2 días antes' },
  { value: 72, label: '3 días antes' },
]

const NO_SHOW_FEE_OPTIONS: NullableOption[] = [
  { value: null, label: 'No cobrar' },
  { value: 25, label: '25%' },
  { value: 50, label: '50%' },
  { value: 75, label: '75%' },
  { value: 100, label: '100%' },
]

const CREDIT_REFUND_HOURS_OPTIONS: NumberOption[] = [
  { value: 0, label: 'Hasta el inicio de la reserva' },
  { value: 1, label: '1 hora antes' },
  { value: 2, label: '2 horas antes' },
  { value: 4, label: '4 horas antes' },
  { value: 12, label: '12 horas antes' },
  { value: 24, label: '24 horas antes' },
  { value: 48, label: '2 días antes' },
  { value: 72, label: '3 días antes' },
  { value: 168, label: '7 días antes' },
  { value: 720, label: '30 días antes' },
]

const CREDIT_LATE_PERCENT_OPTIONS: NumberOption[] = [
  { value: 0, label: '0% (sin reembolso)' },
  { value: 25, label: '25%' },
  { value: 50, label: '50%' },
  { value: 75, label: '75%' },
  { value: 100, label: '100%' },
]

const WAITLIST_MAX_SIZE_OPTIONS: NumberOption[] = [
  { value: 10, label: '10 personas' },
  { value: 25, label: '25 personas' },
  { value: 50, label: '50 personas' },
  { value: 100, label: '100 personas' },
  { value: 200, label: '200 personas' },
  { value: 500, label: '500 personas' },
]

const WAITLIST_PRIORITY_OPTIONS: { value: 'fifo' | 'party_size' | 'broadcast'; label: string }[] = [
  { value: 'fifo', label: 'Primero en llegar' },
  { value: 'party_size', label: 'Por tamaño del grupo' },
  { value: 'broadcast', label: 'Sin orden (a todos por igual)' },
]

const DEPOSIT_MODE_OPTIONS = ['none', 'card_hold', 'deposit', 'prepaid'] as const

// `soon`: todavía no se manda (no hay servicio de SMS). Se ve y no se puede prender; quien ya lo tenía lo ve prendido y lo puede quitar.
const REMINDER_CHANNEL_OPTIONS: { value: 'EMAIL' | 'SMS' | 'WHATSAPP'; label: string; soon?: boolean }[] = [
  { value: 'EMAIL', label: 'Email' },
  { value: 'SMS', label: 'SMS (muy pronto)', soon: true },
  { value: 'WHATSAPP', label: 'WhatsApp' },
]

const REMINDER_OFFSET_OPTIONS: NumberOption[] = [
  { value: 30, label: '30 min antes' },
  { value: 60, label: '1h antes' },
  { value: 120, label: '2h antes' },
  { value: 360, label: '6h antes' },
  { value: 720, label: '12h antes' },
  { value: 1440, label: '24h antes' },
  { value: 2880, label: '48h antes' },
  { value: 10080, label: '1 semana antes' },
]
/** Uno guardado que no es de los de siempre (p. ej. 3 días antes, puesto con el asistente): sin su botón sale y nadie lo ve ni lo quita. */
const otroRecordatorio = (min: number): NumberOption => ({
  value: min,
  label: min % 1440 === 0 ? `${min / 1440} días antes` : min % 60 === 0 ? `${min / 60}h antes` : `${min} min antes`,
})

// ----------------------------------------------------------------------------
// Layout primitives — Square-style row pattern. SettingRow holds an arbitrary
// control aligned to the right of a labeled column; SettingToggleRow is the
// boolean-only variant where the Switch IS the control. Both expose a
// `tooltip` slot rendered as a tiny Info-icon trigger next to the label,
// matching the Square admin pattern where long-form context lives behind a
// hover affordance instead of cluttering the row with always-visible help.
// D680: ya no hay etiqueta «Citas»/«Clases» por fila — la pestaña dice a qué aplica.

function InfoTooltip({ content }: { content: ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <TapTooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Más información"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" className="max-w-xs text-xs leading-relaxed">
          {content}
        </TooltipContent>
      </TapTooltip>
    </TooltipProvider>
  )
}

function SettingRow({
  label,
  tooltip,
  error,
  children,
}: {
  label: ReactNode
  tooltip?: ReactNode
  /** Por qué no se puede guardar este valor; se ve bajo el control (el guardado lleva a su pestaña). */
  error?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
      <div className="flex min-w-0 items-center gap-1.5 sm:flex-1">
        {/* <span>, no <p>: `label` es un ReactNode y varias filas le pasan un <Badge>
            ("Muy pronto"), que es un <div>. Un <div> dentro de un <p> es HTML inválido —
            el navegador cierra el <p> solo y React lo reporta como error en consola
            (visto el 2026-08-24 en la fila "Cargo por No Show"). */}
        <span className="text-sm font-medium text-foreground">{label}</span>
        {tooltip ? <InfoTooltip content={tooltip} /> : null}
      </div>
      <div className="w-full sm:w-72">
        {children}
        {error ? (
          <p role="alert" className="mt-1.5 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function SettingToggleRow({
  label,
  tooltip,
  checked,
  onCheckedChange,
  tourId,
  disabled = false,
  requirementHint,
  activeHint,
}: {
  label: ReactNode
  tooltip?: ReactNode
  checked: boolean
  onCheckedChange: (v: boolean) => void
  tourId?: string
  /** Apagado por depender de otro ajuste. La fila SIGUE visible: nunca desaparece en silencio. */
  disabled?: boolean
  /** Qué hay que prender primero. Se muestra bajo la etiqueta cuando `disabled` es true. */
  requirementHint?: ReactNode
  /**
   * Consecuencia de tenerlo PRENDIDO, visible sin hover. El tooltip (i) no existe en celular
   * —no hay puntero— y este es justo el ajuste que decide quién puede comprar: esconder su
   * efecto detrás de un hover lo vuelve invisible para quien administra desde el teléfono.
   */
  activeHint?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-6">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {/* Mismo motivo que en SettingRow: `label` puede traer un <Badge>. */}
          <span className={cn('text-sm font-medium', disabled ? 'text-muted-foreground' : 'text-foreground')}>{label}</span>
          {tooltip ? <InfoTooltip content={tooltip} /> : null}
        </div>
        {disabled && requirementHint ? <p className="mt-1 text-xs text-muted-foreground">{requirementHint}</p> : null}
        {!disabled && checked && activeHint ? <p className="mt-1 text-xs text-muted-foreground">{activeHint}</p> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} data-tour={tourId} />
    </div>
  )
}

// Compact horizontal toggle group for multi-select arrays. Used by the
// Recordatorios section to pick channels (Email/SMS/WhatsApp) and one or
// more "when to send" offsets without opening a popover.
function MultiPillSelect<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { value: T; label: string; soon?: boolean }[]
  value: T[]
  onChange: (next: T[]) => void
  ariaLabel: string
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap justify-end gap-1.5">
      {options.map(o => {
        const selected = value.includes(o.value)
        return (
          <button
            key={String(o.value)}
            type="button"
            disabled={o.soon && !selected}
            onClick={() => {
              onChange(selected ? value.filter(v => v !== o.value) : [...value, o.value])
            }}
            aria-pressed={selected}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
              selected
                ? 'border-transparent bg-foreground text-background'
                : 'border-input bg-card text-muted-foreground hover:bg-muted/60',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// Stringify <-> parse helpers for Select (Radix forbids empty-string values,
// so `null` rides as the sentinel "__none__" through the dropdown and gets
// decoded back to null when applied to the form).
const NULL_SENTINEL = '__none__'
const encodeValue = (v: number | string | null | undefined): string => (v === null || v === undefined ? NULL_SENTINEL : String(v))
const decodeNullableNumber = (raw: string): number | null => (raw === NULL_SENTINEL ? null : Number(raw))

// SelectField renders the same trigger across every numeric/nullable dropdown.
// Keeps the markup terse and ensures every row has the same h-10 height.
function SelectField<T extends { value: number | null; label: string } | { value: number; label: string }>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  options: T[]
  value: string
  onChange: (raw: string) => void
  ariaLabel: string
  disabled?: boolean
}) {
  // Un valor guardado que no está en la lista (p. ej. 35 %, puesto con el asistente) se agrega. Sin él, el selector salía en blanco y
  // avisaba «» solo al abrir: el formulario lo leía como 0 (un aviso mínimo de 45 min se guardaba como «Sin mínimo»).
  const enLista = options.some(o => encodeValue(o.value) === value)
  const modelo = options.find(o => o.value !== null && o.value > 1 && o.label.includes(String(o.value)))
  return (
    <Select value={value} onValueChange={raw => raw !== '' && onChange(raw)} disabled={disabled}>
      <SelectTrigger aria-label={ariaLabel} className="h-10">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!enLista && value !== '' && (
          <SelectItem value={value}>{modelo ? modelo.label.replace(String(modelo.value), value) : value}</SelectItem>
        )}
        {options.map(o => (
          <SelectItem key={encodeValue(o.value)} value={encodeValue(o.value)}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Integraciones la abren administrador y dueño (su ruta mira el puesto); el gerente sí entra aquí desde hz:0e9fdf20:D25. */
const usePuedeConectarStripe = () => ['ADMIN', 'OWNER', 'SUPERADMIN'].includes(useAccess().role ?? '')

function ConectarStripe({ fullBasePath }: { fullBasePath: string }) {
  const { t } = useTranslation('reservations')
  if (!usePuedeConectarStripe()) return <p className="font-medium">{t('settings.onlineCharge.askAdmin')}</p>
  return (
    <Button asChild size="sm" variant="outline" className="h-8">
      <Link to={`${fullBasePath}/settings/integrations`}>{t('settings.onlineCharge.connect')}</Link>
    </Button>
  )
}

// Stripe Connect status — both `required` and `optional` presets need a working
// Stripe channel for the customer to actually pay online. Without it the booking
// falls back to "owesAtVenue" semantics (spot held, charge collected in person),
// which is rarely what the operator expects when they pick "Prepago obligatorio".
// Show a warning when missing, and a positive confirmation when connected — so
// the operator always knows the state. D680: cada cobro (clases, citas) lo muestra en su
// propia pestaña: SIEMPRE sin cobro en línea (explica por qué el prepago está deshabilitado
// y ofrece conectar), y con cobro en línea sólo cuando ESE cobro no es «Pagar en el local».
function OnlineChargeStatus({ canChargeOnline, fullBasePath }: { canChargeOnline: boolean; fullBasePath: string }) {
  const { t } = useTranslation('reservations')
  const puedeConectar = usePuedeConectarStripe()
  return canChargeOnline ? (
    <div className="flex items-start gap-3 rounded-md border border-emerald-500/40 bg-emerald-50 p-3 text-sm dark:border-emerald-500/30 dark:bg-emerald-950/40">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
      <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
        <p className="text-emerald-900 dark:text-emerald-100">{t('settings.onlineCharge.active')}</p>
        {puedeConectar && (
          <Link
            to={`${fullBasePath}/settings/integrations`}
            className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-300"
          >
            {t('settings.onlineCharge.manage')}
          </Link>
        )}
      </div>
    </div>
  ) : (
    <div className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-950/40">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="flex-1 space-y-2">
        <p className="text-amber-900 dark:text-amber-100">{t('settings.onlineCharge.missingUpfront')}</p>
        <ConectarStripe fullBasePath={fullBasePath} />
      </div>
    </div>
  )
}

/** «lunes a sábado 09:00–22:00 · domingo cerrado»: los días seguidos con el mismo horario van juntos. */
function horarioEnTexto(semana: OperatingHours, idioma: string, t: TFunction<'reservations'>): string {
  const nombre = new Intl.DateTimeFormat(idioma, { weekday: 'long', timeZone: 'UTC' })
  const grupos: { dias: string[]; horas: string }[] = []
  DAY_KEYS.forEach((dia, i) => {
    const { enabled, ranges } = semana[dia]
    const horas = enabled && ranges.length > 0 ? ranges.map(r => `${r.open}–${r.close}`).join(', ') : t('settings.tables.closed')
    if (grupos[grupos.length - 1]?.horas !== horas) grupos.push({ dias: [], horas })
    grupos[grupos.length - 1].dias.push(nombre.format(Date.UTC(2024, 0, 1 + i))) // el 1 de enero de 2024 fue lunes
  })
  return grupos
    .map(({ dias, horas }) => {
      const [from, to] = [dias[0], dias[dias.length - 1]]
      const cuales = dias.length === 1 ? from : t(dias.length === 2 ? 'settings.tables.twoDays' : 'settings.tables.manyDays', { from, to })
      return `${cuales} ${horas}`
    })
    .join(' · ')
}

/**
 * Qué topa las reservas de MESA en línea, o por qué están apagadas (hz:dfe25992:D22). Los datos de las mesas los manda el SERVIDOR; el máximo, el
 * aviso mínimo y el profesionista son lo que el dueño está eligiendo, sin guardar. `children`: cuánto dura una mesa, sólo si están prendidas.
 */
function ReservasDeMesaEnLinea({
  datos,
  horario,
  maximo,
  avisoMinimo,
  porProfesionista,
  fullBasePath,
  children,
}: {
  datos: NonNullable<ReservationSettingsData['mesasEnLinea']>
  horario: OperatingHours
  maximo: number | null
  avisoMinimo: number
  porProfesionista: boolean
  fullBasePath: string
  children: ReactNode
}) {
  const { t, i18n } = useTranslation('reservations')
  const { mesas, lugares, sinPersonas, ofreceServicios } = datos
  const apagadas = ofreceServicios ? t('settings.tables.withServices') : porProfesionista ? t('settings.tables.perStaff') : null
  const liga = 'font-medium text-foreground underline underline-offset-4'
  const fila = (
    <SettingRow label={t('settings.tables.label')}>
      <div className="space-y-1 text-sm text-muted-foreground">
        {apagadas ? (
          <p>{apagadas}</p>
        ) : (
          <>
            <p>
              {mesas > 0
                ? t('settings.tables.limit', { count: mesas, seats: lugares })
                : maximo !== null
                  ? t('settings.tables.onlyMax')
                  : t('settings.tables.noLimit')}
            </p>
            {mesas > 0 && maximo !== null ? <p>{t('settings.tables.andMax', { max: maximo })}</p> : null}
            {sinPersonas > 0 ? <p>{t('settings.tables.withoutPeople', { count: sinPersonas })}</p> : null}
            <Link to={`${fullBasePath}/settings/floor-plan`} className={liga}>
              {t('settings.tables.manage')}
            </Link>
            {mesas > 0 || maximo !== null ? (
              <>
                <p>{t('settings.tables.hours', { hours: horarioEnTexto(horario, i18n.language, t) })}</p>
                <Link to={`${fullBasePath}/reservations/calendar`} className={liga}>
                  {t('settings.tables.changeHours')}
                </Link>
              </>
            ) : null}
            {mesas > 0 && avisoMinimo < 120 ? <p>{t('settings.tables.walkIns')}</p> : null}
          </>
        )}
      </div>
    </SettingRow>
  )
  return apagadas ? (
    fila
  ) : (
    <>
      {fila}
      {children}
    </>
  )
}

const nullableNumber = (validator: z.ZodNumber) =>
  z.preprocess(v => (v === '' || v === null || v === undefined ? null : Number(v)), validator.nullable())

/**
 * «Opcional (el cliente elige)» se quitó (hz:0adff0ce:D2): la página de reservas nunca dejó elegir y el SERVIDOR lo cobra igual que
 * «Pagar en el local». Quien lo tenga guardado ve eso, que es lo que pasa.
 */
const cobroPorAdelantado = (guardado: 'required' | 'at_venue' | 'optional') => (guardado === 'optional' ? 'at_venue' : guardado)

const settingsSchema = z.object({
  // Scheduling
  slotIntervalMin: z.coerce.number().min(5).max(120),
  defaultDurationMin: z.coerce.number().min(15).max(480),
  /** De la mesa reservada en línea; `null` = automática, según el grupo. */
  tableDurationMin: nullableNumber(z.number().min(15).max(480)),
  autoConfirm: z.boolean(),
  calendarInPos: z.boolean(),
  maxAdvanceDays: z.coerce.number().min(1).max(365),
  minNoticeMin: z.coerce.number().min(0).max(10080),
  noShowGraceMin: z.coerce.number().min(0).max(120),
  nightlyOutreachEnabled: z.boolean(),
  capacityMode: z.enum(['pacing', 'per_staff']),
  // Pacing
  pacingMaxPerSlot: nullableNumber(z.number().min(0)),
  onlineCapacityPercent: z.coerce.number().min(1).max(100),
  // Deposits
  depositMode: z.enum(['none', 'card_hold', 'deposit', 'prepaid']),
  depositFixedAmount: nullableNumber(z.number().min(0)),
  depositPercentage: nullableNumber(z.number().min(0).max(100)),
  depositPartySizeGte: nullableNumber(z.number().min(1)),
  // Payments — type-aware upfront defaults (separate per type)
  appointmentUpfrontDefault: z.enum(['required', 'at_venue']),
  classUpfrontDefault: z.enum(['required', 'at_venue']),
  // Public booking
  publicBookingEnabled: z.boolean(),
  showStaffPicker: z.boolean(),
  requirePhone: z.boolean(),
  requireEmail: z.boolean(),
  // El cliente debe tener cuenta para reservar. Prerequisito de la aprobación manual.
  requireAccount: z.boolean(),
  // Fase 1: el negocio aprueba a mano a cada cliente nuevo antes de dejarlo reservar.
  requireCustomerApproval: z.boolean(),
  // Cancellation
  allowCustomerCancel: z.boolean(),
  minHoursBeforeCancel: nullableNumber(z.number().min(0)),
  forfeitDeposit: z.boolean(),
  noShowFeePercent: nullableNumber(z.number().min(0).max(100)),
  // Credit refund policy on cancellation
  creditRefundMode: z.enum(['NEVER', 'ALWAYS', 'TIME_BASED']),
  creditFreeRefundHoursBefore: z.coerce.number().min(0).max(720),
  creditLateRefundPercent: z.coerce.number().min(0).max(100),
  creditNoShowRefund: z.boolean(),
  // Reschedule
  allowCustomerReschedule: z.boolean(),
  // Waitlist
  waitlistEnabled: z.boolean(),
  waitlistMaxSize: z.coerce.number().min(1).max(500),
  waitlistPriorityMode: z.enum(['fifo', 'party_size', 'broadcast']),
  // Reminders
  remindersEnabled: z.boolean(),
  reminderChannels: z.array(z.enum(['EMAIL', 'SMS', 'WHATSAPP'])),
  reminderMinBefore: z.array(z.number().int().min(0)),
  // Google Calendar privacy — how much detail Avoqado pushes to the
  // connected Google Calendar event body. See GoogleCalendarPrivacySection
  // for the per-level UX semantics.
  googleCalendarEventDetailLevel: z.enum(['MINIMAL', 'SERVICE', 'FULL']),
})

export type SettingsFormData = z.infer<typeof settingsSchema>

/** hz:0ce0cab8:D14: un depósito prendido sin monto ni porcentaje no cobra nada al reservar. */
const depositoSinMonto = (modo: string, fijo: number | null, porcentaje: number | null) => modo !== 'none' && !fijo && !porcentaje

/** hz:0adff0ce:D10: con los recordatorios prendidos y sin canal o sin tiempo, el SERVIDOR no manda ninguno. */
const recordatorioIncompleto = (prendidos: boolean, elegidos: unknown[]) => prendidos && elegidos.length === 0

export default function ReservationSettings() {
  const { venueId, fullBasePath } = useCurrentVenue()
  const { esComida } = useMesaDelGiro()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { t: tGcal } = useTranslation('googleCalendar')
  const { can } = useAccess()
  const canReadMenu = can('menu:read')
  const canReadCreditPacks = can('creditPacks:read')

  // D680: la dirección (`#general|#clases|#citas`) es la única verdad de la pestaña. Se DERIVA
  // de `location.hash` (sigue a «atrás» y a una liga copiada) y todo cambio de pestaña —tocarla,
  // el tour, un error al guardar— pasa por este setter, que conserva la ruta y los `?…`.
  const location = useLocation()
  const navigate = useNavigate()
  const activeTab = tabFromHash(location.hash)
  const setSettingsTab = useCallback(
    (tab: SettingsTab) => navigate({ pathname: location.pathname, search: location.search, hash: hashForTab(tab) }, { replace: true }),
    [navigate, location.pathname, location.search],
  )

  const settingsQuery = useQuery({
    queryKey: ['reservation-settings', venueId],
    queryFn: () => reservationService.getSettings(venueId),
  })
  const { data: settings, isLoading } = settingsQuery

  // Whether the venue can actually collect money online. Reservation deposits,
  // upfront payments and credit-pack purchases all need a chargeable
  // EcommerceMerchant rail; without one the deposit / "Prepago obligatorio" /
  // "Opcional" options can't actually charge the customer.
  //
  // Source of truth is the backend's computed `canChargeOnline` (the SAME rule the
  // public widget + credit-pack checkout enforce). We keep the merchant list only
  // for the "Conectar" CTA context, and fall back to a client-side Stripe Connect
  // check if an older backend hasn't shipped the flag yet.
  const { data: ecommerceMerchants = [] } = useQuery({
    queryKey: ['ecommerce-merchants', venueId, 'reservation-settings'],
    queryFn: () => ecommerceMerchantAPI.listByVenue(venueId),
    enabled: !!venueId && can('venues:manage'), // el gerente entra aquí y no la puede leer; manda `canChargeOnline`
  })
  const canChargeOnline =
    typeof settings?.canChargeOnline === 'boolean'
      ? settings.canChargeOnline
      : ecommerceMerchants.some(
          m => m.active && m.provider?.code === 'STRIPE_CONNECT' && (m.chargesEnabled || m.onboardingStatus === 'COMPLETED'),
        )

  // Google Calendar Sync — VENUE-scope connection. Pull the full list and
  // filter client-side so a single query feeds both this card and Mi Cuenta
  // in the same session (TanStack will dedupe).
  const { data: gcalConnectionsData, isLoading: gcalLoading } = useQuery({
    queryKey: ['google-calendar', 'connections', venueId],
    queryFn: () => googleCalendarService.listConnections(venueId),
  })
  // `connections?.` y no `connections.`: si la respuesta llega sin la lista
  // —error transitorio, forma inesperada, respuesta vacía— el `.find()` sobre
  // undefined tumbaba TODA la pantalla de Ajustes con un "¡Ups!", no sólo la
  // tarjeta de Google Calendar. Una integración caída no puede impedir editar
  // horarios, depósitos o lista de espera.
  const venueGoogleCalendarConnection =
    gcalConnectionsData?.connections?.find(c => c.scope === 'VENUE' && c.venueId === venueId && c.status !== 'DISCONNECTED') ?? null

  const {
    handleSubmit,
    setValue,
    getValues,
    getFieldState,
    watch,
    reset,
    formState: { isDirty, dirtyFields, touchedFields, errors },
  } = useForm<SettingsFormData>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      slotIntervalMin: 15,
      defaultDurationMin: 60,
      tableDurationMin: null,
      autoConfirm: true,
      calendarInPos: false,
      maxAdvanceDays: 60,
      minNoticeMin: 60,
      noShowGraceMin: 15,
      nightlyOutreachEnabled: false,
      capacityMode: 'pacing',
      pacingMaxPerSlot: null,
      onlineCapacityPercent: 100,
      depositMode: 'none',
      depositFixedAmount: null,
      depositPercentage: null,
      depositPartySizeGte: null,
      appointmentUpfrontDefault: 'at_venue',
      classUpfrontDefault: 'required',
      publicBookingEnabled: false,
      showStaffPicker: false,
      requirePhone: true,
      requireEmail: false,
      requireAccount: false,
      requireCustomerApproval: false,
      allowCustomerCancel: true,
      minHoursBeforeCancel: 2,
      forfeitDeposit: false,
      noShowFeePercent: null,
      creditRefundMode: 'TIME_BASED',
      creditFreeRefundHoursBefore: 12,
      creditLateRefundPercent: 0,
      creditNoShowRefund: false,
      allowCustomerReschedule: true,
      waitlistEnabled: true,
      waitlistMaxSize: 50,
      waitlistPriorityMode: 'fifo',
      remindersEnabled: true,
      reminderChannels: ['EMAIL'],
      reminderMinBefore: [1440, 120],
      // FULL mirrors the database default — operators see all detail in
      // connected calendars unless they explicitly downgrade for privacy.
      googleCalendarEventDetailLevel: 'FULL',
    },
  })

  // Single watch() call — one subscription instead of many inline calls
  const formValues = watch()

  // Operating hours managed separately in calendar
  const [operatingHours, setOperatingHours] = useState<OperatingHours | null>(null)

  // Los Ajustes se vuelven a leer después de guardar: esa lectura pone lo que cambió otra persona, pero no pisa lo que el dueño ya está
  // cambiando otra vez. Al abrir, o en otra sucursal, se carga todo.
  const formularioDe = useRef<string | null>(null)
  useEffect(() => {
    if (settings) {
      const relectura = formularioDe.current === venueId
      formularioDe.current = venueId
      const elegidas = (['tableDurationMin', 'calendarInPos'] as const)
        .filter(campo => relectura && getFieldState(campo).isTouched)
        .map(campo => [campo, getValues(campo)] as const)
      const staffAwareSettings = readStaffAwareSettings(settings)
      setOperatingHours(settings.operatingHours)
      reset(
        {
          slotIntervalMin: settings.scheduling.slotIntervalMin,
          defaultDurationMin: settings.scheduling.defaultDurationMin,
          tableDurationMin: settings.scheduling.tableDurationMin ?? null,
          autoConfirm: settings.scheduling.autoConfirm,
          calendarInPos: settings.calendarInPos === true,
          maxAdvanceDays: settings.scheduling.maxAdvanceDays,
          minNoticeMin: settings.scheduling.minNoticeMin,
          noShowGraceMin: settings.scheduling.noShowGraceMin,
          nightlyOutreachEnabled: settings.scheduling.nightlyOutreachEnabled ?? false,
          capacityMode: staffAwareSettings.capacityMode,
          pacingMaxPerSlot: settings.scheduling.pacingMaxPerSlot,
          onlineCapacityPercent: settings.scheduling.onlineCapacityPercent,
          depositMode: settings.deposits.mode,
          depositFixedAmount: settings.deposits.fixedAmount,
          depositPercentage: settings.deposits.percentageOfTotal,
          depositPartySizeGte: settings.deposits.requiredForPartySizeGte,
          appointmentUpfrontDefault: cobroPorAdelantado(settings.payments?.appointmentUpfrontDefault ?? 'at_venue'),
          classUpfrontDefault: cobroPorAdelantado(settings.payments?.classUpfrontDefault ?? 'required'),
          publicBookingEnabled: settings.publicBooking.enabled,
          showStaffPicker: staffAwareSettings.showStaffPicker,
          requirePhone: settings.publicBooking.requirePhone,
          requireEmail: settings.publicBooking.requireEmail,
          // Opcionales mientras el backend rueda: un server viejo no manda estos campos.
          requireAccount: settings.publicBooking.requireAccount ?? false,
          requireCustomerApproval: settings.publicBooking.requireCustomerApproval ?? false,
          allowCustomerCancel: settings.cancellation.allowCustomerCancel,
          minHoursBeforeCancel: settings.cancellation.minHoursBeforeStart,
          forfeitDeposit: settings.cancellation.forfeitDeposit,
          noShowFeePercent: settings.cancellation.noShowFeePercent,
          creditRefundMode: settings.cancellation.creditRefundMode ?? 'TIME_BASED',
          creditFreeRefundHoursBefore: settings.cancellation.creditFreeRefundHoursBefore ?? 12,
          creditLateRefundPercent: settings.cancellation.creditLateRefundPercent ?? 0,
          creditNoShowRefund: settings.cancellation.creditNoShowRefund ?? false,
          allowCustomerReschedule: settings.cancellation.allowCustomerReschedule ?? true,
          waitlistEnabled: settings.waitlist.enabled,
          waitlistMaxSize: settings.waitlist.maxSize,
          waitlistPriorityMode: settings.waitlist.priorityMode,
          remindersEnabled: settings.reminders.enabled,
          // Tal como están guardados, también vacíos: enseñar «Email» y «24h» sin tenerlos hacía creer que sí salían.
          reminderChannels: settings.reminders.channels as SettingsFormData['reminderChannels'],
          reminderMinBefore: settings.reminders.minutesBefore,
          googleCalendarEventDetailLevel:
            (settings.googleCalendar?.eventDetailLevel as 'MINIMAL' | 'SERVICE' | 'FULL' | undefined) ?? 'FULL',
        },
        { keepDirtyValues: relectura, keepDirty: relectura, keepTouched: relectura },
      )
      // `keepDirtyValues` sólo cuida lo que es distinto de lo leído antes: si se perdió la respuesta de un guardado y la regresó a como estaba,
      // también es lo que eligió.
      elegidas.forEach(([campo, valor]) => setValue(campo, valor, { shouldDirty: true, shouldTouch: true }))
    }
  }, [settings, reset, venueId, getFieldState, getValues, setValue])

  const updateMutation = useMutation({
    mutationFn: (data: SettingsFormData) => {
      const staffAwarePatch = buildStaffAwareSettingsPatch({
        capacityMode: data.capacityMode ?? 'pacing',
        showStaffPicker: data.showStaffPicker ?? false,
      })
      // Transform flat form → nested API shape + include operatingHours
      return reservationService.updateSettings(venueId, {
        // Sólo si lo movió: mientras nadie decide, el SERVIDOR lo enseña según el giro o si ya hay reservas (hz:d3f49dab:D1).
        ...(touchedFields.calendarInPos ? { calendarInPos: data.calendarInPos } : {}),
        scheduling: {
          slotIntervalMin: data.slotIntervalMin,
          defaultDurationMin: data.defaultDurationMin,
          // Sólo si la movió desde lo último confirmado: otra persona pudo ponerla con esta pantalla abierta (y un SERVIDOR de antes no la
          // conoce). «Movió» y no «es distinta»: si se perdió la respuesta de un guardado, regresarla a como estaba también es un cambio.
          ...(touchedFields.tableDurationMin ? { tableDurationMin: data.tableDurationMin } : {}),
          autoConfirm: data.autoConfirm,
          maxAdvanceDays: data.maxAdvanceDays,
          minNoticeMin: data.minNoticeMin,
          noShowGraceMin: data.noShowGraceMin,
          nightlyOutreachEnabled: data.nightlyOutreachEnabled,
          ...staffAwarePatch.scheduling,
          pacingMaxPerSlot: data.pacingMaxPerSlot,
          onlineCapacityPercent: data.onlineCapacityPercent,
        },
        deposits: {
          enabled: data.depositMode !== 'none',
          mode: data.depositMode,
          fixedAmount: data.depositFixedAmount,
          percentageOfTotal: data.depositPercentage,
          requiredForPartySizeGte: data.depositPartySizeGte,
        },
        payments: {
          appointmentUpfrontDefault: data.appointmentUpfrontDefault,
          classUpfrontDefault: data.classUpfrontDefault,
        },
        publicBooking: {
          enabled: data.publicBookingEnabled,
          requirePhone: data.requirePhone,
          requireEmail: data.requireEmail,
          requireAccount: data.requireAccount,
          requireCustomerApproval: data.requireCustomerApproval,
          ...staffAwarePatch.publicBooking,
        },
        cancellation: {
          allowCustomerCancel: data.allowCustomerCancel,
          minHoursBeforeStart: data.minHoursBeforeCancel,
          forfeitDeposit: data.forfeitDeposit,
          noShowFeePercent: data.noShowFeePercent,
          creditRefundMode: data.creditRefundMode,
          creditFreeRefundHoursBefore: data.creditFreeRefundHoursBefore,
          creditLateRefundPercent: data.creditLateRefundPercent,
          creditNoShowRefund: data.creditNoShowRefund,
          allowCustomerReschedule: data.allowCustomerReschedule,
        },
        waitlist: {
          enabled: data.waitlistEnabled,
          maxSize: data.waitlistMaxSize,
          priorityMode: data.waitlistPriorityMode,
        },
        reminders: {
          enabled: data.remindersEnabled,
          channels: data.reminderChannels,
          minutesBefore: [...data.reminderMinBefore].sort((a, b) => b - a),
        },
        googleCalendar: {
          eventDetailLevel: data.googleCalendarEventDetailLevel,
        },
        ...(operatingHours ? { operatingHours } : {}),
      })
    },
    onSuccess: (_, guardado) => {
      toast({ title: t('settings.saved') })
      reset(guardado) // «sin cambios» es lo recién guardado, aunque la lectura de abajo tarde o falle
      queryClient.invalidateQueries({ queryKey: ['reservation-settings', venueId] })
    },
    onError: (error: any) => {
      toast({
        title: tCommon('error'),
        description: error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
      // Lo que falta para agendar por profesionista se resuelve en «Citas», y ahí queda a la vista.
      if (['SERVICES_WITHOUT_STAFF', 'APPOINTMENTS_WITHOUT_STAFF'].includes(getReservationConflictCode(error) ?? '')) {
        setSettingsTab('citas')
        queryClient.invalidateQueries({ queryKey: ['reservation-settings', venueId] })
      }
    },
  })
  const citasSinNadie =
    getReservationConflictCode(updateMutation.error) === 'APPOINTMENTS_WITHOUT_STAFF'
      ? (updateMutation.error as unknown as { response: { data: { details?: CitasSinNadie } } }).response.data.details
      : undefined

  const isPending = updateMutation.isPending
  const puedeConfigurar = can('reservations:configure')
  // Tras un guardado que falló no se sabe qué quedó: se puede volver a guardar aunque todo se vea como antes.
  const canSave = (isDirty || updateMutation.isError) && !isPending && puedeConfigurar
  // Un valor que el formulario rechaza puede vivir en otra pestaña (p. ej. una duración de 10 min
  // que el SERVIDOR aceptó): sin esto, «Guardar» no hacía nada y no decía por qué.
  const sinMonto = depositoSinMonto(formValues.depositMode, formValues.depositFixedAmount, formValues.depositPercentage)
  // Quien ya lo tenía guardado así ve el aviso, pero puede guardar sus demás ajustes (la misma regla que el SERVIDOR).
  const yaEstabaSinMonto =
    !!settings && depositoSinMonto(settings.deposits.mode, settings.deposits.fixedAmount, settings.deposits.percentageOfTotal)
  const sinCanal = recordatorioIncompleto(formValues.remindersEnabled, formValues.reminderChannels)
  const sinTiempo = recordatorioIncompleto(formValues.remindersEnabled, formValues.reminderMinBefore)
  const yaEstabaSinCanal = !!settings && recordatorioIncompleto(settings.reminders.enabled, settings.reminders.channels)
  const yaEstabaSinTiempo = !!settings && recordatorioIncompleto(settings.reminders.enabled, settings.reminders.minutesBefore)
  const handleSave = handleSubmit(
    data => {
      if (!puedeConfigurar) return
      const falta =
        (sinMonto && !yaEstabaSinMonto && 'settings.deposits.amountRequired') ||
        (sinCanal && !yaEstabaSinCanal && 'settings.reminders.channelRequired') ||
        (sinTiempo && !yaEstabaSinTiempo && 'settings.reminders.timeRequired')
      if (falta) {
        setSettingsTab('general')
        toast({ title: t('settings.validation.title'), description: t(falta), variant: 'destructive' })
        return
      }
      updateMutation.mutate(data)
    },
    invalid => {
      const tab = firstTabWithError(Object.keys(invalid))
      if (tab) setSettingsTab(tab)
      toast({ title: t('settings.validation.title'), variant: 'destructive' })
    },
  )
  const soloSms = formValues.reminderChannels.length > 0 && formValues.reminderChannels.every(channel => channel === 'SMS')
  const changedTabs = tabsWithChanges(dirtyFields)
  const errorFor = (field: keyof SettingsFormData) => (errors[field] ? t('settings.validation.invalidOption') : undefined)
  // Una fila que un interruptor esconde se muestra si su valor no pasa (p. ej. lista de espera apagada con 600 lugares,
  // que el SERVIDOR acepta y el formulario no): si no, el guardado se frenaba sin enseñar qué corregir.
  const shownOr = (visible: boolean, ...fields: (keyof SettingsFormData)[]) => visible || fields.some(field => !!errors[field])
  const { start: startTour } = useReservationSettingsTour(setSettingsTab)

  if (isLoading) {
    return (
      <div className="p-4 bg-background text-foreground">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-64 rounded bg-muted" />
          <div className="h-48 rounded-lg bg-muted" />
          <div className="h-48 rounded-lg bg-muted" />
        </div>
      </div>
    )
  }

  // Sin la lectura, el formulario traería los valores de fábrica y al guardar pisaría depósitos, prepago y cancelación reales.
  if (settings === undefined) {
    return (
      <div className="p-4 bg-background text-foreground">
        <AvisoDeCarga query={settingsQuery} hayDatos={false} />
      </div>
    )
  }

  // Cast helpers — RHF's PathValue<K> generic can't unify with `number` here,
  // so we widen via `as any` at the call boundary. Schema validation still
  // enforces the actual numeric ranges at submit time.
  const setNumber = (key: keyof SettingsFormData, raw: string) => setValue(key, Number(raw) as any, { shouldDirty: true })
  const setNullableNumber = (key: keyof SettingsFormData, raw: string) =>
    setValue(key, decodeNullableNumber(raw) as any, { shouldDirty: true, shouldTouch: true })

  const tabLabels: Record<SettingsTab, string> = {
    general: t('settings.tabs.general'),
    clases: t('settings.tabs.classes'),
    citas: t('settings.tabs.appointments'),
  }

  return (
    <Tabs value={activeTab} onValueChange={v => setSettingsTab(v as SettingsTab)} className="max-w-4xl">
      {/* Sticky header — keeps the save CTA and the tabs reachable while the user
			    scrolls the long settings form. Background opaque so rows
			    underneath don't bleed through during scroll. */}
      <div className="sticky top-0 z-10 border-b border-input bg-background px-4 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <PageTitleWithInfo title={t('settings.title')} className="text-2xl font-bold" />
            <p className="text-muted-foreground">{t('settings.subtitle')}</p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={startTour}
              className="gap-1.5"
              aria-label={t('settings.settingsTour.start')}
            >
              <HelpCircle className="h-4 w-4" />
              <span className="hidden sm:inline">{t('settings.settingsTour.start')}</span>
            </Button>
            <Button onClick={handleSave} disabled={!canSave} data-tour="reservation-settings-save">
              {isPending ? tCommon('loading') : t('actions.saveChanges')}
            </Button>
          </div>
        </div>
        <TabsList className="mt-4 rounded-full border border-border bg-muted/60 px-1 py-1">
          {SETTINGS_TABS.map(tab => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="gap-1.5 rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background"
            >
              {tabLabels[tab]}
              {/* Cambios sin guardar del formulario principal en ESA pestaña. «Guardar cambios» guarda todas. */}
              {changedTabs.has(tab) ? (
                <span role="img" aria-label={t('settings.tabs.unsaved')} className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      <form onSubmit={handleSave} className="p-4">
        <AvisoDeCarga query={settingsQuery} hayDatos />
        {!puedeConfigurar && <p className="mb-4 text-sm text-muted-foreground">{t('settings.soloVer')}</p>}
        {/* Dead-letter banner — surfaces only when there are failed Google
				    Calendar sync rows. Lives outside the disabled-fieldset so the
				    operator can interact with it even mid-save. */}
        {venueId && (
          <div className="mb-4">
            <GoogleCalendarDeadLetterBanner venueId={venueId} />
          </div>
        )}
        <fieldset disabled={isPending}>
          {/* Las tres pestañas quedan MONTADAS y sólo se ocultan: los borradores de Profesionistas
              (estado local, con sus propios botones de guardar) no se pierden al cambiar de pestaña. */}
          {/* =============================================================== General */}
          <TabsContent value="general" forceMount hidden={activeTab !== 'general'} data-settings-tab="general" className="mt-0 space-y-8">
            <p className="text-sm text-muted-foreground">{t('settings.tabs.generalHint')}</p>

            {/* ------------------------------------------------- Reservaciones Online */}
            <section className="space-y-3" data-tour="reservation-settings-public-booking">
              <h2 className="text-base font-semibold">{t('settings.sections.publicBooking')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingToggleRow
                    label={t('settings.publicBooking.enabled')}
                    tooltip={t('settings.publicBooking.enabledHelp')}
                    checked={formValues.publicBookingEnabled}
                    onCheckedChange={v => setValue('publicBookingEnabled', v, { shouldDirty: true })}
                    tourId="reservation-public-booking-enabled"
                  />
                  <SettingToggleRow
                    label={t('settings.publicBooking.requirePhone')}
                    tooltip={t('settings.publicBooking.requirePhoneTooltip')}
                    checked={formValues.requirePhone}
                    onCheckedChange={v => setValue('requirePhone', v, { shouldDirty: true })}
                  />
                  <SettingToggleRow
                    label={t('settings.publicBooking.requireEmail')}
                    tooltip={t('settings.publicBooking.requireEmailTooltip')}
                    checked={formValues.requireEmail}
                    onCheckedChange={v => setValue('requireEmail', v, { shouldDirty: true })}
                  />
                  {/* El server y el widget respetaban `requireAccount` desde antes, pero el
                      dashboard nunca lo expuso: sólo se podía prender por API. Además es el
                      prerequisito del switch de abajo, así que sin esta fila la aprobación de
                      clientes sería imposible de activar desde la pantalla. */}
                  <SettingToggleRow
                    label={t('settings.publicBooking.requireAccount')}
                    tooltip={t('settings.publicBooking.requireAccountTooltip')}
                    checked={formValues.requireAccount}
                    onCheckedChange={v => {
                      setValue('requireAccount', v, { shouldDirty: true })
                      // Apagar la cuenta apaga la aprobación: dejarla prendida guardaría un
                      // estado que el server rechaza, y el error saldría al guardar sin decir
                      // cuál de los dos switches lo causó.
                      if (!v) setValue('requireCustomerApproval', false, { shouldDirty: true })
                    }}
                    tourId="reservation-require-account"
                  />
                  {/* Fase 1 — aprobar clientes EXIGE requerir cuenta: sin cuenta no hay a quién
                      aprobar (el server lo rechaza con un CHECK). En vez de dejar prenderlo y
                      fallar al guardar, el switch se deshabilita y se explica qué prender
                      primero — "apagado se VE y se EXPLICA". */}
                  <SettingToggleRow
                    label={t('settings.publicBooking.requireCustomerApproval')}
                    tooltip={t('settings.publicBooking.requireCustomerApprovalTooltip')}
                    checked={formValues.requireCustomerApproval}
                    onCheckedChange={v => setValue('requireCustomerApproval', v, { shouldDirty: true })}
                    tourId="reservation-require-customer-approval"
                    disabled={!formValues.requireAccount}
                    requirementHint={t('settings.publicBooking.requireCustomerApprovalNeedsAccount')}
                    activeHint={t('settings.publicBooking.requireCustomerApprovalActiveHint')}
                  />
                </div>
              </Card>
            </section>

            {/* ------------------------------------------------------------ Programación */}
            {/* Lo de la agenda que no es sólo de un tipo. Intervalo, duración y máximo por horario los usa el
                motor general de horarios para todo producto sin sesión (citas, mesas, la reserva manual de una
                clase); el % de cupo aplica a clases y productos con cupo, no a citas (su ayuda lo dice). */}
            <section className="space-y-3" data-tour="reservation-settings-scheduling">
              <h2 className="text-base font-semibold">{t('settings.sections.scheduling')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow
                    label={t('settings.scheduling.slotInterval')}
                    tooltip={t(esComida ? 'settings.scheduling.slotIntervalHelp' : 'settings.scheduling.slotIntervalHelpNoTables')}
                    error={errorFor('slotIntervalMin')}
                  >
                    <SelectField
                      options={SLOT_INTERVAL_OPTIONS}
                      value={encodeValue(formValues.slotIntervalMin)}
                      onChange={raw => setNumber('slotIntervalMin', raw)}
                      ariaLabel={t('settings.scheduling.slotInterval')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t('settings.scheduling.defaultDuration')}
                    tooltip={t('settings.scheduling.defaultDurationHelp')}
                    error={errorFor('defaultDurationMin')}
                  >
                    <SelectField
                      options={DURATION_OPTIONS}
                      value={encodeValue(formValues.defaultDurationMin)}
                      onChange={raw => setNumber('defaultDurationMin', raw)}
                      ariaLabel={t('settings.scheduling.defaultDuration')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t('settings.pacing.maxPerSlot')}
                    tooltip={t('settings.pacing.maxPerSlotHelp')}
                    error={errorFor('pacingMaxPerSlot')}
                  >
                    <SelectField
                      options={PACING_MAX_OPTIONS}
                      value={encodeValue(formValues.pacingMaxPerSlot)}
                      onChange={raw => setNullableNumber('pacingMaxPerSlot', raw)}
                      ariaLabel={t('settings.pacing.maxPerSlot')}
                    />
                  </SettingRow>
                  {settings?.mesasEnLinea && formValues.publicBookingEnabled ? (
                    <ReservasDeMesaEnLinea
                      datos={settings.mesasEnLinea}
                      horario={settings.operatingHours}
                      maximo={formValues.pacingMaxPerSlot}
                      avisoMinimo={formValues.minNoticeMin}
                      porProfesionista={formValues.capacityMode === 'per_staff' || formValues.showStaffPicker}
                      fullBasePath={fullBasePath}
                    >
                      <SettingRow
                        label={t('settings.tables.duration')}
                        tooltip={t('settings.tables.durationHelp')}
                        error={errorFor('tableDurationMin')}
                      >
                        <SelectField
                          options={[{ value: null, label: t('settings.tables.durationAuto') }, ...TABLE_DURATION_OPTIONS]}
                          value={encodeValue(formValues.tableDurationMin)}
                          onChange={raw => setNullableNumber('tableDurationMin', raw)}
                          ariaLabel={t('settings.tables.duration')}
                        />
                      </SettingRow>
                    </ReservasDeMesaEnLinea>
                  ) : null}
                  <SettingRow
                    label={t('settings.scheduling.maxAdvanceDays')}
                    tooltip={t('settings.scheduling.maxAdvanceDaysHelp')}
                    error={errorFor('maxAdvanceDays')}
                  >
                    <SelectField
                      options={MAX_ADVANCE_DAYS_OPTIONS}
                      value={encodeValue(formValues.maxAdvanceDays)}
                      onChange={raw => setNumber('maxAdvanceDays', raw)}
                      ariaLabel={t('settings.scheduling.maxAdvanceDays')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t('settings.scheduling.minNotice')}
                    tooltip={t('settings.scheduling.minNoticeHelp')}
                    error={errorFor('minNoticeMin')}
                  >
                    <SelectField
                      options={MIN_NOTICE_OPTIONS}
                      value={encodeValue(formValues.minNoticeMin)}
                      onChange={raw => setNumber('minNoticeMin', raw)}
                      ariaLabel={t('settings.scheduling.minNotice')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t('settings.scheduling.noShowGrace')}
                    tooltip={t('settings.scheduling.noShowGraceHelp')}
                    error={errorFor('noShowGraceMin')}
                  >
                    <SelectField
                      options={[{ value: 0, label: t('settings.scheduling.noShowGraceOff') }, ...NO_SHOW_GRACE_OPTIONS]}
                      value={encodeValue(formValues.noShowGraceMin)}
                      onChange={raw => setNumber('noShowGraceMin', raw)}
                      ariaLabel={t('settings.scheduling.noShowGrace')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={t('settings.pacing.onlineCapacity')}
                    tooltip={t(esComida ? 'settings.pacing.onlineCapacityHelpTables' : 'settings.pacing.onlineCapacityHelp')}
                    error={errorFor('onlineCapacityPercent')}
                  >
                    <SelectField
                      options={ONLINE_CAPACITY_OPTIONS}
                      value={encodeValue(formValues.onlineCapacityPercent)}
                      onChange={raw => setNumber('onlineCapacityPercent', raw)}
                      ariaLabel={t('settings.pacing.onlineCapacity')}
                    />
                  </SettingRow>
                  <SettingToggleRow
                    label={t('settings.scheduling.autoConfirm')}
                    tooltip={t('settings.scheduling.autoConfirmHelp')}
                    checked={formValues.autoConfirm}
                    onCheckedChange={v => setValue('autoConfirm', v, { shouldDirty: true })}
                    tourId="reservation-auto-confirm"
                  />
                  {settings?.calendarInPos !== undefined && (
                    <SettingToggleRow
                      label={t('settings.scheduling.calendarInPos')}
                      tooltip={t('settings.scheduling.calendarInPosHelp')}
                      checked={formValues.calendarInPos}
                      onCheckedChange={v => setValue('calendarInPos', v, { shouldDirty: true, shouldTouch: true })}
                    />
                  )}
                  {/*
                    Fase 9 del kiosco. Apagado por defecto y con interruptor VISIBLE aquí,
                    no sólo en la base: el mensaje sale con el nombre del negocio, así que
                    prenderlo tiene que ser un gesto suyo, no un default nuestro.
                  */}
                  <SettingToggleRow
                    label={t('settings.scheduling.nightlyOutreach')}
                    tooltip={t('settings.scheduling.nightlyOutreachHelp')}
                    checked={formValues.nightlyOutreachEnabled}
                    onCheckedChange={v => setValue('nightlyOutreachEnabled', v, { shouldDirty: true })}
                  />
                </div>
              </Card>
            </section>

            {/* -------------------------------------------------------- Depósitos */}
            <section className="space-y-3" data-tour="reservation-settings-deposits">
              <h2 className="text-base font-semibold">{t('settings.sections.deposits')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow label={t('settings.deposits.mode')} tooltip={t('settings.deposits.modeTooltip')}>
                    <Select
                      value={formValues.depositMode}
                      onValueChange={v => setValue('depositMode', v as SettingsFormData['depositMode'], { shouldDirty: true })}
                    >
                      <SelectTrigger aria-label={t('settings.deposits.mode')} className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEPOSIT_MODE_OPTIONS.map(mode => (
                          <SelectItem
                            key={mode}
                            value={mode}
                            // card_hold: SIEMPRE deshabilitado — el camino de cobro no existe todavía
                            // (el backend lo rechaza al guardar; elegirlo rompía TODA reserva pública).
                            // Se deja visible como teaser porque Square no puede hacer retención y
                            // nosotros sí podremos (SetupIntent + captura manual).
                            disabled={mode === 'card_hold' || (mode !== 'none' && !canChargeOnline)}
                          >
                            {t(`settings.deposits.modes.${mode}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </SettingRow>
                  {!canChargeOnline && (
                    <div className="flex items-start gap-3 p-4 text-sm">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="flex-1 space-y-2">
                        <p className="text-muted-foreground">{t('settings.onlineCharge.missingDeposits')}</p>
                        <ConectarStripe fullBasePath={fullBasePath} />
                      </div>
                    </div>
                  )}
                  {shownOr(formValues.depositMode !== 'none', 'depositFixedAmount', 'depositPercentage', 'depositPartySizeGte') && (
                    <>
                      <SettingRow
                        label={t('settings.deposits.fixedAmount')}
                        tooltip={t('settings.deposits.fixedAmountTooltip')}
                        error={errorFor('depositFixedAmount') ?? (sinMonto ? t('settings.deposits.amountRequired') : undefined)}
                      >
                        <SelectField
                          options={DEPOSIT_FIXED_OPTIONS}
                          value={encodeValue(formValues.depositFixedAmount)}
                          onChange={raw => setNullableNumber('depositFixedAmount', raw)}
                          ariaLabel={t('settings.deposits.fixedAmount')}
                        />
                      </SettingRow>
                      <SettingRow
                        label={t('settings.deposits.percentage')}
                        tooltip={t('settings.deposits.percentageTooltip')}
                        error={errorFor('depositPercentage')}
                      >
                        <SelectField
                          options={DEPOSIT_PERCENT_OPTIONS}
                          value={encodeValue(formValues.depositPercentage)}
                          onChange={raw => setNullableNumber('depositPercentage', raw)}
                          ariaLabel={t('settings.deposits.percentage')}
                        />
                      </SettingRow>
                      <SettingRow
                        label={t('settings.deposits.partySizeGte')}
                        tooltip={t('settings.deposits.partySizeGteHelp')}
                        error={errorFor('depositPartySizeGte')}
                      >
                        <SelectField
                          options={PARTY_SIZE_OPTIONS}
                          value={encodeValue(formValues.depositPartySizeGte)}
                          onChange={raw => setNullableNumber('depositPartySizeGte', raw)}
                          ariaLabel={t('settings.deposits.partySizeGte')}
                        />
                      </SettingRow>
                    </>
                  )}
                </div>
              </Card>
            </section>

            {/* -------------------------------------------------------- Cancelación */}
            <section className="space-y-3" data-tour="reservation-settings-cancellation">
              <h2 className="text-base font-semibold">{t('settings.sections.cancellation')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingToggleRow
                    label={t('settings.cancellation.allowCustomerCancel')}
                    tooltip={t('settings.cancellation.allowCustomerCancelTooltip')}
                    checked={formValues.allowCustomerCancel}
                    onCheckedChange={v => setValue('allowCustomerCancel', v, { shouldDirty: true })}
                  />
                  <SettingToggleRow
                    label={t('settings.cancellation.allowReschedule')}
                    tooltip={t('settings.cancellation.allowRescheduleHelp')}
                    checked={formValues.allowCustomerReschedule}
                    onCheckedChange={v => setValue('allowCustomerReschedule', v, { shouldDirty: true })}
                  />
                  <SettingRow
                    label={t('settings.cancellation.minHoursBefore')}
                    tooltip={t('settings.cancellation.minHoursBeforeHelp')}
                    error={errorFor('minHoursBeforeCancel')}
                  >
                    <SelectField
                      options={MIN_HOURS_BEFORE_CANCEL_OPTIONS}
                      value={encodeValue(formValues.minHoursBeforeCancel)}
                      onChange={raw => setNullableNumber('minHoursBeforeCancel', raw)}
                      ariaLabel={t('settings.cancellation.minHoursBefore')}
                    />
                  </SettingRow>
                  <SettingRow
                    label={
                      <span className="inline-flex items-center gap-2">
                        {t('settings.cancellation.noShowFee')}
                        <Badge variant="outline" className="text-[10px] h-4 px-1.5">
                          {t('calendarAttributes.comingSoon')}
                        </Badge>
                      </span>
                    }
                    tooltip={t('settings.cancellation.noShowFeeHelp')}
                    error={errorFor('noShowFeePercent')}
                  >
                    {/* Disabled until the no-show fee is actually captured. Today the
											    auto-no-show job only records the intended amount on the
											    reservation; nothing charges the customer. Leaving this editable
											    would promise the venue a charge that never happens. */}
                    <SelectField
                      options={NO_SHOW_FEE_OPTIONS}
                      value={encodeValue(formValues.noShowFeePercent)}
                      onChange={raw => setNullableNumber('noShowFeePercent', raw)}
                      ariaLabel={t('settings.cancellation.noShowFee')}
                      disabled
                    />
                  </SettingRow>
                  <SettingToggleRow
                    label={t('settings.cancellation.forfeitDeposit')}
                    tooltip={t('settings.cancellation.forfeitDepositTooltip')}
                    checked={formValues.forfeitDeposit}
                    onCheckedChange={v => setValue('forfeitDeposit', v, { shouldDirty: true })}
                  />
                </div>
              </Card>
            </section>

            {/* ----------------------------------------- Reembolsos en créditos */}
            {/* Compartido: el SERVIDOR usa esta misma política al cancelar una clase o una cita
                pagada con créditos (D680, auditoría de Codex). */}
            <section className="space-y-3" data-tour="reservation-settings-credit-refund">
              <div>
                <h2 className="text-base font-semibold">{t('settings.cancellation.creditRefundTitle')}</h2>
                <p className="text-sm text-muted-foreground">{t('settings.cancellation.creditRefundHelp')}</p>
              </div>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow
                    label={t('settings.cancellation.creditRefundMode')}
                    tooltip={t('settings.cancellation.creditRefundModeTooltip')}
                  >
                    <Select
                      value={formValues.creditRefundMode}
                      onValueChange={v => setValue('creditRefundMode', v as SettingsFormData['creditRefundMode'], { shouldDirty: true })}
                    >
                      <SelectTrigger aria-label={t('settings.cancellation.creditRefundMode')} className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALWAYS">{t('settings.cancellation.creditRefundAlways')}</SelectItem>
                        <SelectItem value="TIME_BASED">{t('settings.cancellation.creditRefundTimeBased')}</SelectItem>
                        <SelectItem value="NEVER">{t('settings.cancellation.creditRefundNever')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>
                  {shownOr(formValues.creditRefundMode === 'TIME_BASED', 'creditFreeRefundHoursBefore', 'creditLateRefundPercent') && (
                    <>
                      <SettingRow
                        label={t('settings.cancellation.creditFreeRefundHoursBefore')}
                        tooltip={t('settings.cancellation.creditFreeRefundHoursHelp')}
                        error={errorFor('creditFreeRefundHoursBefore')}
                      >
                        <SelectField
                          options={CREDIT_REFUND_HOURS_OPTIONS}
                          value={encodeValue(formValues.creditFreeRefundHoursBefore)}
                          onChange={raw => setNumber('creditFreeRefundHoursBefore', raw)}
                          ariaLabel={t('settings.cancellation.creditFreeRefundHoursBefore')}
                        />
                      </SettingRow>
                      <SettingRow
                        label={t('settings.cancellation.creditLateRefundPercent')}
                        tooltip={t('settings.cancellation.creditLateRefundHelp')}
                        error={errorFor('creditLateRefundPercent')}
                      >
                        <SelectField
                          options={CREDIT_LATE_PERCENT_OPTIONS}
                          value={encodeValue(formValues.creditLateRefundPercent)}
                          onChange={raw => setNumber('creditLateRefundPercent', raw)}
                          ariaLabel={t('settings.cancellation.creditLateRefundPercent')}
                        />
                      </SettingRow>
                    </>
                  )}
                  <SettingToggleRow
                    label={t('settings.cancellation.creditNoShowRefund')}
                    tooltip={t('settings.cancellation.creditNoShowRefundHelp')}
                    checked={formValues.creditNoShowRefund}
                    onCheckedChange={v => setValue('creditNoShowRefund', v, { shouldDirty: true })}
                  />
                </div>
              </Card>
            </section>

            {/* --------------------------------------------------- Lista de espera */}
            <section className="space-y-3" data-tour="reservation-settings-waitlist">
              <h2 className="text-base font-semibold">{t('settings.sections.waitlist')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingToggleRow
                    label={t('settings.waitlist.enabled')}
                    tooltip={t('settings.waitlist.enabledTooltip')}
                    checked={formValues.waitlistEnabled}
                    onCheckedChange={v => setValue('waitlistEnabled', v, { shouldDirty: true })}
                  />
                  {shownOr(formValues.waitlistEnabled, 'waitlistMaxSize') && (
                    <>
                      <SettingRow
                        label={t('settings.waitlist.maxSize')}
                        tooltip={t('settings.waitlist.maxSizeTooltip')}
                        error={errorFor('waitlistMaxSize')}
                      >
                        <SelectField
                          options={WAITLIST_MAX_SIZE_OPTIONS}
                          value={encodeValue(formValues.waitlistMaxSize)}
                          onChange={raw => setNumber('waitlistMaxSize', raw)}
                          ariaLabel={t('settings.waitlist.maxSize')}
                        />
                      </SettingRow>
                      <SettingRow label={t('settings.waitlist.priorityMode')} tooltip={t('settings.waitlist.priorityModeTooltip')}>
                        <Select
                          value={formValues.waitlistPriorityMode}
                          onValueChange={v =>
                            setValue('waitlistPriorityMode', v as SettingsFormData['waitlistPriorityMode'], {
                              shouldDirty: true,
                            })
                          }
                        >
                          <SelectTrigger aria-label={t('settings.waitlist.priorityMode')} className="h-10">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {WAITLIST_PRIORITY_OPTIONS.map(o => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </SettingRow>
                    </>
                  )}
                </div>
              </Card>
            </section>

            {/* -------------------------------------------- Google Calendar Sync */}
            {/* Independent of the settings form — its own mutations sit inside
							    the card component. Rendered inside the fieldset only so the
							    section header lines up visually with the rest of the page;
							    PermissionGate gates the connect CTA, so non-admin users see
							    just the explainer copy. */}
            <section className="space-y-3" data-tour="reservation-settings-google-calendar">
              <div>
                <h2 className="text-base font-semibold">{tGcal('venue.title')}</h2>
                <p className="text-sm text-muted-foreground">{tGcal('venue.description')}</p>
              </div>
              <GoogleCalendarConnectionCard
                variant="venue"
                connection={venueGoogleCalendarConnection}
                isLoading={gcalLoading}
                requiredPermission="calendar:manage_venue"
              />
              {/* Privacy controls — only meaningful once a calendar is
								    connected. Operators without an active connection don't
								    see the section to avoid configuring a no-op. */}
              {venueGoogleCalendarConnection?.status === 'CONNECTED' && (
                <GoogleCalendarPrivacySection
                  value={formValues.googleCalendarEventDetailLevel}
                  onChange={next => setValue('googleCalendarEventDetailLevel', next, { shouldDirty: true })}
                />
              )}
            </section>

            {/* ----------------------------------------------------- Recordatorios */}
            <section className="space-y-3" data-tour="reservation-settings-reminders">
              <h2 className="text-base font-semibold">{t('settings.sections.reminders')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingToggleRow
                    label={t('settings.reminders.enabled')}
                    tooltip={t('settings.reminders.enabledTooltip')}
                    checked={formValues.remindersEnabled}
                    onCheckedChange={v => setValue('remindersEnabled', v, { shouldDirty: true })}
                  />
                  {shownOr(formValues.remindersEnabled, 'reminderChannels', 'reminderMinBefore') && (
                    <>
                      <SettingRow
                        label={t('settings.reminders.channels')}
                        tooltip={t('settings.reminders.channelsTooltip')}
                        error={
                          errorFor('reminderChannels') ??
                          (sinCanal ? t('settings.reminders.channelRequired') : soloSms ? t('settings.reminders.smsNotSent') : undefined)
                        }
                      >
                        <MultiPillSelect
                          options={REMINDER_CHANNEL_OPTIONS}
                          value={formValues.reminderChannels}
                          // Un canal que la pantalla no conoce (p. ej. «PUSH», guardado por API) se descarta al tocar uno:
                          // si no, seguía en la lista y el guardado quedaba frenado aunque se siguiera el aviso.
                          onChange={next =>
                            setValue(
                              'reminderChannels',
                              next.filter(channel => REMINDER_CHANNEL_OPTIONS.some(option => option.value === channel)),
                              { shouldDirty: true },
                            )
                          }
                          ariaLabel={t('settings.reminders.channels')}
                        />
                      </SettingRow>
                      <SettingRow
                        label={t('settings.reminders.whenToSend')}
                        tooltip={t('settings.reminders.whenToSendTooltip')}
                        error={errorFor('reminderMinBefore') ?? (sinTiempo ? t('settings.reminders.timeRequired') : undefined)}
                      >
                        <MultiPillSelect
                          options={[
                            ...REMINDER_OFFSET_OPTIONS,
                            ...(settings.reminders.minutesBefore ?? [])
                              .filter(min => !REMINDER_OFFSET_OPTIONS.some(o => o.value === min))
                              .map(otroRecordatorio),
                          ]}
                          value={formValues.reminderMinBefore}
                          onChange={next => setValue('reminderMinBefore', next, { shouldDirty: true })}
                          ariaLabel={t('settings.reminders.whenToSend')}
                        />
                      </SettingRow>
                    </>
                  )}
                </div>
              </Card>
            </section>
          </TabsContent>

          {/* ================================================================ Clases */}
          <TabsContent value="clases" forceMount hidden={activeTab !== 'clases'} data-settings-tab="clases" className="mt-0 space-y-8">
            <p className="text-sm text-muted-foreground">{t('settings.tabs.classesHint')}</p>

            {/* --------------------------------------------------- Cobro de las clases */}
            <section className="space-y-3" data-tour="reservation-settings-payments-classes">
              <h2 className="text-base font-semibold">{t('settings.payments.classesTitle')}</h2>
              {(!canChargeOnline || formValues.classUpfrontDefault !== 'at_venue') && (
                <OnlineChargeStatus canChargeOnline={canChargeOnline} fullBasePath={fullBasePath} />
              )}
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow
                    label={t('settings.payments.classUpfrontDefault')}
                    tooltip={t('settings.payments.classUpfrontDefaultTooltip')}
                  >
                    <Select
                      value={formValues.classUpfrontDefault}
                      onValueChange={v =>
                        setValue('classUpfrontDefault', v as SettingsFormData['classUpfrontDefault'], {
                          shouldDirty: true,
                        })
                      }
                    >
                      <SelectTrigger aria-label={t('settings.payments.classUpfrontDefault')} className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="required" disabled={!canChargeOnline}>
                          {t('settings.payments.options.required')}
                        </SelectItem>
                        <SelectItem value="at_venue">{t('settings.payments.options.at_venue')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>
                </div>
              </Card>
            </section>

            {/* Las clases y los paquetes se crean en el menú; sólo con permiso de verlo. */}
            {canReadMenu && (
              <section className="space-y-3">
                <Card className="border-input">
                  <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0">
                      <h2 className="text-sm font-medium text-foreground">{t('settings.classShortcut.title')}</h2>
                      <p className="text-sm text-muted-foreground">{t('settings.classShortcut.description')}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link to={`${fullBasePath}/menumaker/services`}>{t('settings.classShortcut.classes')}</Link>
                      </Button>
                      {/* El SERVIDOR lee los paquetes con `creditPacks:read` (creditPack.routes.ts:62), como el menú lateral. */}
                      {canReadCreditPacks && (
                        <Button asChild size="sm" variant="outline">
                          <Link to={`${fullBasePath}/menumaker/credit-packs`}>{t('settings.classShortcut.packs')}</Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </section>
            )}
          </TabsContent>

          {/* ================================================================= Citas */}
          <TabsContent value="citas" forceMount hidden={activeTab !== 'citas'} data-settings-tab="citas" className="mt-0 space-y-8">
            <p className="text-sm text-muted-foreground">{t('settings.tabs.appointmentsHint')}</p>

            {/* --------------------------------------------------- Capacidad de las citas */}
            <section className="space-y-3" data-tour="reservation-settings-appointment-scheduling">
              <h2 className="text-base font-semibold">{t('settings.sections.appointmentScheduling')}</h2>
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow label={t('settings.scheduling.capacityMode')} tooltip={t('settings.scheduling.capacityModeHelp')}>
                    <Select
                      value={formValues.capacityMode}
                      onValueChange={v =>
                        setValue('capacityMode', v as SettingsFormData['capacityMode'], {
                          shouldDirty: true,
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={t('settings.scheduling.capacityMode')}
                        className="h-10"
                        data-tour="reservation-capacity-mode"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pacing">{t('settings.scheduling.capacityModes.pacing')}</SelectItem>
                        <SelectItem value="per_staff">{t('settings.scheduling.capacityModes.perStaff')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>
                  <SettingToggleRow
                    label={t('settings.publicBooking.showStaffPicker')}
                    tooltip={t('settings.publicBooking.showStaffPickerHelp')}
                    checked={formValues.showStaffPicker}
                    onCheckedChange={v => setValue('showStaffPicker', v, { shouldDirty: true })}
                    tourId="reservation-show-staff-picker"
                  />
                </div>
              </Card>
            </section>

            {isStaffAwareSettings(formValues) && !!settings.servicesWithoutStaff?.length && (
              <AvisoDeServiciosSinNadie servicios={settings.servicesWithoutStaff} />
            )}
            {isStaffAwareSettings(formValues) && citasSinNadie?.reservations && (
              <AvisoDeCitasSinNadie
                key={updateMutation.submittedAt}
                venueId={venueId}
                citas={citasSinNadie}
                desde={updateMutation.submittedAt}
                puedeAsignar={puedeAsignarPersona(can, true)}
              />
            )}

            {/* Profesionistas: horarios y asignación. Guarda con sus PROPIOS botones, no con «Guardar cambios». */}
            {venueId ? <ReservationStaffConfiguration venueId={venueId} venueHours={operatingHours} /> : null}

            {/* ---------------------------------------------------- Cobro de las citas */}
            <section className="space-y-3" data-tour="reservation-settings-payments-appointments">
              <h2 className="text-base font-semibold">{t('settings.payments.appointmentsTitle')}</h2>
              {(!canChargeOnline || formValues.appointmentUpfrontDefault !== 'at_venue') && (
                <OnlineChargeStatus canChargeOnline={canChargeOnline} fullBasePath={fullBasePath} />
              )}
              <Card className="border-input">
                <div className="divide-y divide-input">
                  <SettingRow
                    label={t('settings.payments.appointmentUpfrontDefault')}
                    tooltip={t('settings.payments.appointmentUpfrontDefaultTooltip')}
                  >
                    <Select
                      value={formValues.appointmentUpfrontDefault}
                      onValueChange={v =>
                        setValue('appointmentUpfrontDefault', v as SettingsFormData['appointmentUpfrontDefault'], {
                          shouldDirty: true,
                        })
                      }
                    >
                      <SelectTrigger aria-label={t('settings.payments.appointmentUpfrontDefault')} className="h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="required" disabled={!canChargeOnline}>
                          {t('settings.payments.options.required')}
                        </SelectItem>
                        <SelectItem value="at_venue">{t('settings.payments.options.at_venue')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </SettingRow>
                </div>
              </Card>
            </section>
          </TabsContent>
        </fieldset>
      </form>
    </Tabs>
  )
}
