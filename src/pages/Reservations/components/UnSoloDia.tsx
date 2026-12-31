import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, Loader2 } from 'lucide-react'

import { guardados } from '@/api'
import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { invalidarLecturas, useApertura } from '@/lib/lecturaVieja'
import reservationService from '@/services/reservation.service'
import type { DaySchedule, ReservationsOutside, SpecialDate, SpecialDatesResult } from '@/types/reservation'
import { getIntlLocale } from '@/utils/i18n-locale'
import { cierraAlDiaSiguiente, errorDelDia, estaCompleto, juntarSeguidas, yaQuedo, type CambioDeFecha } from './horarioDelDia'
import { RangosDelDia } from './RangosDelDia'

interface Dias {
  from: string
  to?: string
}

/** Los cambios que mandó esta pestaña del navegador, el último primero: sólo fechas y horas. */
const llave = (venueId: string) => `cambio-unico:${venueId}`
const mandados = (venueId: string): CambioDeFecha[] => JSON.parse(sessionStorage.getItem(llave(venueId)) ?? '[]')

/** El conteo sirve si es el último y salió bien: TanStack conserva el de antes mientras llega el nuevo, y también si el nuevo falla. */
const alDia = (conteo: { isSuccess: boolean; fetchStatus: string }) => conteo.isSuccess && conteo.fetchStatus === 'idle'

/**
 * «Cambio único» (hz:nube0000:na2e9b25): cerrar un día, o unas vacaciones, o ponerle otro horario sin tocar las demás semanas. Lo que se ve
 * antes de guardar lo contesta el SERVIDOR: las reservas que quedarían fuera. No se cancelan solas.
 */
export function UnSoloDia({ activa }: { activa: boolean }) {
  const { t, i18n } = useTranslation('reservations')
  const { venueId, venue } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [dias, setDias] = useState({ from: '', to: '' })
  const [abre, setAbre] = useState(false)
  const [ranges, setRanges] = useState<DaySchedule['ranges']>([{ open: '09:00', close: '17:00' }])
  /** El renglón que se está por quitar, por su primer día. Se quita lo que ese renglón enseña ahora, no lo que enseñaba al tocarlo. */
  const [porQuitar, setPorQuitar] = useState<string | null>(null)
  const [cambios, setCambios] = useState(() => mandados(venueId))

  const timezone = venue?.timezone ?? 'America/Mexico_City'
  const locale = getIntlLocale(i18n?.language)
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date())
  const enLetra = (fecha: string) =>
    new Date(`${fecha}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
  const cuando = ({ from, to }: Dias) =>
    to && to !== from ? t('availability.fromTo', { from: enLetra(from), to: enLetra(to) }) : enLetra(from)

  /** La lista; los dos conteos cuelgan de ella. */
  const clave = ['reservation-special-dates', venueId]
  const guardadas = useQuery({
    queryKey: clave,
    queryFn: () => reservationService.getSpecialDates(venueId),
    enabled: activa && !!venueId,
  })
  // Se supo en qué quedó un guardado que se había cortado: la lista pudo leerse antes de que llegara.
  useEffect(
    () =>
      guardados.alSaberse(
        () => void invalidarLecturas(queryClient, { queryKey: clave, predicate: q => q.queryKey.length === clave.length }),
      ),
    [venueId], // eslint-disable-line react-hooks/exhaustive-deps -- `clave` sólo cambia con la sucursal
  )
  const renglones = juntarSeguidas(guardadas.data?.specialDates ?? [])
  const aQuitar = renglones.find(dia => dia.from === porQuitar)

  const error = abre ? errorDelDia(ranges) : null
  const alReves = !!dias.to && dias.to < dias.from
  const listo = !!dias.from && dias.from >= hoy && !alReves && !error && (!abre || estaCompleto(ranges))
  const pedido = { from: dias.from, ...(dias.to && { to: dias.to }), enabled: abre, ranges: abre ? ranges : [] }
  // Un conteo que venía en camino es de antes: al volver a la pestaña se pide otro (`vez`), y el que se deja de mirar se cancela (`signal`).
  const vez = useApertura(activa)
  const vista = useQuery({
    queryKey: [...clave, 'guardar', pedido, vez],
    queryFn: ({ signal }) => reservationService.previewSpecialDates(venueId, pedido, signal),
    enabled: activa && listo,
    retry: false,
    gcTime: 0,
  })
  const alQuitar = useQuery({
    queryKey: [...clave, 'quitar', aQuitar?.from, aQuitar?.to, vez],
    queryFn: ({ signal }) =>
      reservationService.previewSpecialDates(venueId, { from: aQuitar!.from, to: aQuitar!.to, remove: true }, signal),
    enabled: activa && !!aQuitar,
    retry: false,
    gcTime: 0,
  })

  /**
   * A quién dejó fuera el último cambio que sí quedó. Es el aviso que manda, porque una clienta pudo reservar después del conteo: se anota qué se
   * mandó antes de mandarlo y se le pregunta al SERVIDOR, así no importa si la página se recargó o se cerró antes de su respuesta. Se va solo
   * cuando ya nadie queda fuera.
   */
  const ultimo = cambios.find(c => c.from >= hoy && !!guardadas.data && yaQuedo(c, guardadas.data.specialDates))
  const claveDe = (cambio?: CambioDeFecha) => [...clave, 'hecho', cambio, vez]
  const hecho = useQuery({
    queryKey: claveDe(ultimo),
    queryFn: ({ signal }) => reservationService.previewSpecialDates(venueId, ultimo!, signal),
    enabled: activa && !!ultimo,
    retry: false,
    gcTime: 0,
  })
  const anotar = (cambio: CambioDeFecha) => {
    const ahora = [cambio, ...mandados(venueId)].slice(0, 10)
    sessionStorage.setItem(llave(venueId), JSON.stringify(ahora))
    setCambios(ahora)
  }

  /**
   * Tras guardar o quitar, haya salido bien o no: lo que venía en camino es de antes, se suelta. Los conteos se piden otra vez, porque cambian con
   * los días vecinos (la noche de ayer); la lista, sólo si se perdió la respuesta: dice si sí quedó.
   */
  const releer = async (quedaron?: SpecialDate[]) => {
    await queryClient.cancelQueries({ queryKey: clave })
    if (quedaron) queryClient.setQueryData(clave, { specialDates: quedaron })
    queryClient.invalidateQueries({ queryKey: clave, predicate: q => !quedaron || q.queryKey.length > clave.length })
  }
  const mensaje = (err: any): string | undefined => err?.response?.data?.message
  const alGuardar = {
    onError: (err: unknown) => {
      toast({ title: mensaje(err) || t('toasts.error'), variant: 'destructive' as const })
      void releer()
    },
  }
  const quedo = (cambio: CambioDeFecha, resultado: SpecialDatesResult) => {
    toast({ title: t('settings.saved') })
    queryClient.setQueryData(claveDe(cambio), resultado)
    void releer(resultado.specialDates)
    queryClient.invalidateQueries({ queryKey: ['reservation-settings', venueId] })
  }
  // El botón se apaga un instante después del clic: el segundo de un doble clic no sale.
  const unaVez = (mandar: () => void) => () => void (queryClient.isMutating({ mutationKey: clave }) || mandar())
  const guardar = useMutation({
    mutationKey: clave,
    mutationFn: (cambio: typeof pedido) => {
      anotar(cambio)
      return reservationService.setSpecialDates(venueId, cambio)
    },
    onSuccess: (resultado, cambio) => {
      quedo(cambio, resultado)
      setDias({ from: '', to: '' })
    },
    ...alGuardar,
  })
  const quitar = useMutation({
    mutationKey: clave,
    mutationFn: (de: Dias) => {
      anotar({ ...de, remove: true })
      return reservationService.removeSpecialDates(venueId, de)
    },
    onSuccess: (resultado, de) => {
      quedo({ ...de, remove: true }, resultado)
      setPorQuitar(null)
    },
    ...alGuardar,
  })

  const fuera = (outside: ReservationsOutside | undefined, de: Dias, yaGuardado = false) =>
    !!outside?.total && (
      <ReservasFuera
        yaGuardado={yaGuardado}
        outside={outside}
        cuando={cuando(de)}
        unDia={!de.to || de.to === de.from}
        timezone={timezone}
      />
    )
  // Primero se sabe cuántas quedan fuera; después se guarda. El rechazo de las reglas (dos noches encimadas) también se lee aquí.
  const revisando = (de: EstadoDeCarga & Parameters<typeof alDia>[0]) => {
    if (alDia(de)) return null
    const fallo = falloDeCarga(de)
    const estado: number | undefined = (de.error as any)?.response?.status
    const regla = estado === 400 || estado === 409
    return (
      <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {(fallo && regla && mensaje(de.error)) || t(fallo ? 'availability.countFailed' : 'availability.counting')}
        {fallo && !regla && <BotonReintentar query={de} />}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <NoCerrarMientras guarda={guardar.isPending || quitar.isPending} />
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('availability.oneDayNote')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="un-dia-from">{t('availability.day')}</Label>
            <Input
              id="un-dia-from"
              type="date"
              min={hoy}
              value={dias.from}
              onChange={e => setDias(d => ({ ...d, from: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="un-dia-to">{t('availability.until')}</Label>
            <Input
              id="un-dia-to"
              type="date"
              min={dias.from || hoy}
              value={dias.to}
              onChange={e => setDias(d => ({ ...d, to: e.target.value }))}
            />
          </div>
        </div>
        {alReves && <p className="text-sm text-destructive">{t('availability.datesReversed')}</p>}

        <RadioGroup value={abre ? 'open' : 'closed'} onValueChange={v => setAbre(v === 'open')} className="flex flex-wrap gap-x-6 gap-y-3">
          {(['closed', 'open'] as const).map(v => (
            <Label key={v} className="flex items-center gap-2 font-normal">
              <RadioGroupItem value={v} />
              {t(`availability.${v === 'closed' ? 'closedDay' : 'otherHours'}`)}
            </Label>
          ))}
        </RadioGroup>
        {abre && (
          <div className="space-y-2">
            <RangosDelDia ranges={ranges} onChange={setRanges} error={!!error} />
            {ranges.filter(cierraAlDiaSiguiente).map(({ close }, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {t('availability.closesNextDay', { time: close })}
              </p>
            ))}
            {error && <p className="text-sm text-destructive">{t(`availability.${error}`)}</p>}
            <p className="text-xs text-muted-foreground">{t('availability.staffNote')}</p>
          </div>
        )}

        {listo && fuera(falloDeCarga(vista) ? undefined : vista.data?.outside, dias)}
        {listo && revisando(vista)}
        <Button
          onClick={unaVez(() => guardar.mutate(pedido))}
          disabled={!listo || !alDia(vista) || guardar.isPending}
          className="w-full sm:w-auto"
        >
          {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('availability.saveDay')}
        </Button>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t('availability.savedDays')}</h3>
        {ultimo && fuera(hecho.data?.outside, ultimo, true)}
        {ultimo && !hecho.data && revisando(hecho)}
        <AvisoDeCarga query={guardadas} hayDatos={!!guardadas.data} />
        {guardadas.data?.specialDates.length === 0 && <p className="text-sm text-muted-foreground">{t('availability.noSavedDays')}</p>}
        <ul className="divide-y divide-border">
          {renglones.map(dia => (
            <li key={dia.from} className="space-y-2 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="first-letter:uppercase">{cuando(dia)}</p>
                  <p className="text-muted-foreground">
                    {dia.enabled ? dia.ranges.map(r => `${r.open} – ${r.close}`).join(' · ') : t('availability.closedDay')}
                  </p>
                </div>
                {porQuitar !== dia.from && (
                  <Button variant="ghost" size="sm" onClick={() => setPorQuitar(dia.from)}>
                    {t('availability.remove')}
                  </Button>
                )}
              </div>
              {porQuitar === dia.from && (
                <div className="space-y-2">
                  <p className="text-sm">{t('availability.removeNote')}</p>
                  {fuera(falloDeCarga(alQuitar) ? undefined : alQuitar.data?.outside, dia)}
                  {revisando(alQuitar)}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={unaVez(() => quitar.mutate({ from: dia.from, to: dia.to }))}
                      disabled={!alDia(alQuitar) || quitar.isPending}
                    >
                      {quitar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {t('availability.remove')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setPorQuitar(null)} disabled={quitar.isPending}>
                      {t('availability.keep')}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function ReservasFuera(props: { outside: ReservationsOutside; cuando: string; unDia: boolean; timezone: string; yaGuardado: boolean }) {
  const { outside, cuando, unDia, timezone, yaGuardado } = props
  const { t, i18n } = useTranslation('reservations')
  const { fullBasePath } = useCurrentVenue()
  const hora = (iso: string) =>
    new Date(iso).toLocaleString(getIntlLocale(i18n?.language), {
      timeZone: timezone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
  const faltan = outside.total - outside.reservations.length

  return (
    <div
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <div className="flex gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1 space-y-1">
          {yaGuardado && <p className="font-medium">{t('availability.alreadySaved')}</p>}
          <p>{t(unDia ? 'availability.outsideDay' : 'availability.outsideDays', { count: outside.total, when: cuando })}</p>
          <details>
            <summary className="cursor-pointer font-medium">{t('availability.seeReservations')}</summary>
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {outside.reservations.map(r => (
                <li key={r.id}>
                  <Link to={`${fullBasePath}/reservations/${r.id}`} target="_blank" className="underline underline-offset-2">
                    {[hora(r.startsAt), r.name, r.service, r.confirmationCode].filter(Boolean).join(' · ')}
                  </Link>
                </li>
              ))}
              {faltan > 0 && <li>{t('availability.andMore', { count: faltan })}</li>}
            </ul>
          </details>
        </div>
      </div>
    </div>
  )
}
