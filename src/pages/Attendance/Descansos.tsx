import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { DateTime, Interval } from 'luxon'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useAuth } from '@/context/AuthContext'
import { attendanceService, type TimeEntry, type TimeEntryBreak } from '@/services/attendance.service'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { useVenueDateTime } from '@/utils/datetime'
import { useGuardado } from './AgregarChecada'

/**
 * Los descansos de una checada (hz:47a60776:D8). El gerente corrige el que la persona olvidó terminar, o lo quita si lo marcó por
 * error, también con la persona en turno. Las horas trabajadas se recalculan en el servidor y el original queda en la bitácora.
 * En la misma ventana agrega el que la persona nunca marcó (hz:47a60776:D7).
 */
interface Props {
  entry: TimeEntry
  venueId: string
  venueTimezone: string
  staffName: string
  puedeCorregir: boolean
}

/** El que no cayó en ningún turno sale en el más cercano a su hora, que puede ser de otro día. */
const fueraDeSuTurno = (e: TimeEntry, { startTime }: TimeEntryBreak) =>
  startTime < e.clockInTime || (!!e.clockOutTime && startTime > e.clockOutTime)
/** Ahí la hora sola engaña: su día va antes. */
const suDia = (e: TimeEntry, b: TimeEntryBreak, formatDate: (iso: string) => string) =>
  fueraDeSuTurno(e, b) && formatDate(b.startTime) !== formatDate(e.clockInTime) ? `${formatDate(b.startTime)}, ` : ''

/** La comida trae su fin desde que empieza: antes de esa hora, sigue comiendo. */
const comiendo = (b: TimeEntryBreak) => !!b.comida && !!b.endTime && DateTime.fromISO(b.endTime) > DateTime.now()

export function Descansos({ entry, venueId, venueTimezone, staffName, puedeCorregir }: Props) {
  const { t } = useTranslation('attendance')
  const { formatTime, formatDate } = useVenueDateTime()
  // El descanso como se veía al abrir: la lista se refresca sola debajo, y se corrige lo que se leyó.
  const [visto, setVisto] = useState<TimeEntryBreak | 'nuevo' | null>(null)
  // Quién lo corrigió, cuándo y por qué, con las horas de antes.
  const correcciones = (entry.notes ?? '').split('\n').filter(l => /^Descanso (corregido|quitado|agregado) por /.test(l))
  // El que se quitó sigue guardado, en cero minutos: aquí ya sólo se lee su nota.
  const descansos = (entry.breaks ?? []).filter(b => !(b.corregidoAt && b.startTime === b.endTime))
  if (!descansos.length && !correcciones.length && !visto && !puedeCorregir) return null

  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {descansos.map(b => (
        <p key={b.id} className="flex flex-wrap items-center gap-x-2">
          <span>
            {t(b.comida ? 'break.meal' : 'break.label')}: {suDia(entry, b, formatDate)}
            {formatTime(b.startTime)}
            {b.sinRegreso
              ? `, ${t('break.noReturn')}`
              : ` → ${comiendo(b) ? t('break.eating') : b.endTime ? formatTime(b.endTime) : t('break.unfinished')}`}
            {b.seCerroSola && ` · ${t('break.closedItself')}`}
          </span>
          {puedeCorregir && (
            <button
              type="button"
              data-tour="attendance-fix-break"
              className="cursor-pointer font-medium text-foreground underline underline-offset-4"
              onClick={() => setVisto(b)}
            >
              {t('break.fix')}
            </button>
          )}
        </p>
      ))}
      {!entry.agregadaAMano && correcciones.map(l => <p key={l}>{l}</p>)}
      {puedeCorregir && (
        <button
          type="button"
          data-tour="attendance-add-break"
          className="cursor-pointer underline underline-offset-4 hover:text-foreground"
          onClick={() => setVisto('nuevo')}
        >
          {t('break.add')}
        </button>
      )}
      {visto && (
        <CorregirDescanso
          entry={entry}
          descanso={visto === 'nuevo' ? null : visto}
          venueId={venueId}
          venueTimezone={venueTimezone}
          staffName={staffName}
          alCerrar={() => setVisto(null)}
        />
      )}
    </div>
  )
}

const MOTIVOS = { corregir: ['forgot', 'late', 'mistake', 'other'], agregar: ['unmarked', 'couldNot', 'other'] } as const

/** `descanso: null` = agregar uno que nadie marcó. */
function CorregirDescanso({
  entry,
  descanso,
  venueId,
  venueTimezone: zone,
  staffName,
  alCerrar,
}: Omit<Props, 'puedeCorregir'> & { descanso: TimeEntryBreak | null; alCerrar: () => void }) {
  const { t } = useTranslation('attendance')
  const { formatDate } = useVenueDateTime()
  const { user } = useAuth()
  const { listo, fallo, releer } = useGuardado(alCerrar)
  const enviando = useRef(false)
  // Una ventana = un descanso agregado: repetir el botón tras quedarse sin respuesta no agrega otro.
  const [llave] = useState(llaveNueva)

  // Hora de pared del NEGOCIO, no la del navegador.
  const local = (iso: string) => DateTime.fromISO(iso, { zone })
  const hhmm = (d: DateTime) => d.toFormat('HH:mm')
  // Sin regreso, el fin que trae es su propio inicio: la hora la pone el gerente.
  const [antesDe, antesA] = [descanso?.startTime, !descanso || descanso.sinRegreso || comiendo(descanso) ? null : descanso.endTime].map(h =>
    h ? local(h).startOf('minute') : null,
  )
  const entrada = local(entry.clockInTime)
  const salida = entry.clockOutTime ? local(entry.clockOutTime) : DateTime.now().setZone(zone)

  const [inicio, setInicio] = useState(antesDe ? hhmm(antesDe) : '')
  const [fin, setFin] = useState(antesA ? hhmm(antesA) : '')
  const [motivo, setMotivo] = useState('')
  const [otro, setOtro] = useState('')
  const [quitando, setQuitando] = useState(false)

  // Sólo se escribe la hora; el día sale del turno (uno de noche cruza la medianoche). Se guarda al minuto, como se ve.
  // La noche en que se atrasa el reloj una hora pasa dos veces: se consideran las dos y gana la más cercana.
  const enElDia = (d: DateTime, h: string) => DateTime.fromISO(`${d.toISODate()}T${h}`, { zone }).getPossibleOffsets()
  // De las dos veces que pasó una hora: la que cabe en su turno y, si caben las dos, la más cercana a la que tenía; sin fin, la primera.
  const masCerca = (horas: DateTime[], a: DateTime | null) => {
    const caben = horas.filter(d => d <= salida)
    return (caben.length ? caben : horas).reduce((x, y) => (a && Math.abs(+y - +a) < Math.abs(+x - +a) ? y : x))
  }
  // El que es de otro día se corrige con las horas de este turno, también si se deja la que traía.
  const suya = descanso && !fueraDeSuTurno(entry, descanso) ? antesDe : null
  const cerca = suya ?? entrada
  const lejos = (d: DateTime) => (d < entrada.minus({ minutes: 1 }) || d > salida ? 1e12 : 0) + Math.abs(+d - +cerca)
  const inicios =
    suya && inicio === hhmm(suya)
      ? [suya]
      : !inicio
        ? []
        : [-1, 0, 1].flatMap(n => enElDia(cerca.plus({ days: n }), inicio)).sort((a, b) => lejos(a) - lejos(b))
  const finDe = (de: DateTime) =>
    !fin
      ? null
      : antesA && fin === hhmm(antesA) && antesA > de
        ? antesA
        : masCerca(
            [0, 1].map(n => enElDia(de.plus({ days: n }), fin).filter(d => d > de)).find(l => l.length)!,
            antesA,
          )
  const minutos = (x: DateTime, y: DateTime) => Math.max(0, (Math.min(+y, +salida) - Math.max(+x, +entrada)) / 60_000)
  const otros = (entry.breaks ?? [])
    .filter(b => b.id !== descanso?.id)
    .map(b => [local(b.startTime), b.endTime ? local(b.endTime) : salida] as const)
  // Al agregar no hay una hora de antes que diga cuál de las dos veces fue: la que deja el más corto (de 1:30 a 2:00 son 30 minutos). Lo
  // que dura se lee antes de guardar. No se busca la que no se encima: repetir uno que ya entró lo agregaría en la otra vuelta.
  const dura = (x: DateTime) => +(finDe(x) ?? x) - +x
  const de = inicios.length
    ? inicios
        .filter(d => !descanso && d <= salida && d.toISODate() === inicios[0].toISODate())
        .reduce((x, y) => (dura(y) < dura(x) ? y : x), inicios[0])
    : null
  const a = de && finDe(de)
  // Y la noche en que se adelanta, una hora no existe: Luxon la cambia por otra. Se dice y no se manda.
  const noExiste = de && hhmm(de) !== inicio ? inicio : a && hhmm(a) !== fin ? fin : null
  const fuera = !!de && !!a && (de < entrada.minus({ minutes: 1 }) || a > salida)

  const texto = (min: number) => t('hoursMinutes', { hours: Math.floor(Math.round(min) / 60), minutes: Math.round(min) % 60 })
  const nuevos = quitando || !de || !a ? 0 : minutos(de, a)
  // La misma cuenta que hace el servidor al guardar (`cuentaDelTurno`), con sus dos decimales y su tope: lo que aquí se promete es lo que queda.
  // Lo que dos descansos comparten, por los segundos que no se ven, cuenta una vez.
  const turno = Interval.fromDateTimes(entrada, salida)
  const tramos = [...otros, ...(quitando || !de || !a ? [] : [[de, a] as const])]
  const descansados = Interval.merge(tramos.flatMap(([x, y]) => (y > x && Interval.fromDateTimes(x, y).intersection(turno)) || []))
  const ms = descansados.reduce((total, i) => total + i.length(), 0)
  const trabajadas = entry.clockOutTime ? Math.min(999.99, Number(((+salida - +entrada - ms) / 3_600_000).toFixed(2))) * 60 : null

  const esMia = entry.staffId === user?.id
  const porque = motivo === 'other' ? otro.trim() : motivo && t(`break.reasons.${motivo}`)
  const cambio = !!de && !!a && (+de !== +(antesDe ?? 0) || +a !== +(antesA ?? 0))
  const completo = !esMia && porque.length >= 3 && (quitando || (cambio && !fuera && !noExiste))

  const guardar = useMutation({
    mutationFn: () => {
      const horas = () => ({ startTime: de!.toUTC().toISO()!, endTime: a!.toUTC().toISO()! })
      return descanso
        ? attendanceService.corregirDescanso(venueId, entry.id, descanso.id, {
            visto: descanso.updatedAt,
            despues: quitando ? null : horas(),
            motivo: porque,
          })
        : attendanceService.agregarDescanso(venueId, entry.id, { llave, despues: horas(), motivo: porque })
    },
    onSuccess: ({ repetida, totalHours }) => {
      const quedo = quitando ? 'break.removed' : descanso ? 'break.saved' : repetida ? 'break.already' : 'break.added'
      // Siempre las horas que de verdad quedaron: si otra persona movió algo mientras tanto, no son las que prometía la ventana.
      listo(t(quedo, { name: staffName }) + (totalHours === null ? '' : `. ${t('break.nowWorked', { value: texto(totalHours * 60) })}`))
    },
    onError: (error: any) => {
      const code = error?.response?.data?.code
      fallo(error)
      if (code === 'DESCANSO_CAMBIO' || code === 'DESCANSO_YA_GUARDADO') alCerrar() // hay que volver a leerlo
      releer()
    },
    onSettled: () => {
      enviando.current = false
    },
  })
  const mandar = () => {
    if (enviando.current || !completo) return
    enviando.current = true
    guardar.mutate()
  }

  const comoEstaba =
    descanso &&
    antesDe &&
    ` · ${suDia(entry, descanso, formatDate)}${hhmm(antesDe)}${descanso.sinRegreso ? `, ${t('break.noReturn')}` : ` → ${antesA ? hhmm(antesA) : t(comiendo(descanso) ? 'break.eating' : 'break.unfinished')}`}`
  return (
    <Dialog open onOpenChange={v => !v && !guardar.isPending && alCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(quitando ? 'break.removeTitle' : descanso ? 'break.title' : 'break.addTitle', { name: staffName })}</DialogTitle>
          <DialogDescription>
            <span className="block font-medium text-foreground">
              {formatDate(entry.clockInTime)}
              {comoEstaba}
            </span>
            {!quitando && t(entry.clockOutTime ? 'break.shift' : 'break.shiftOpen', { in: hhmm(entrada), out: hhmm(salida) })}{' '}
            {t(quitando ? 'break.removeDescription' : descanso ? 'break.description' : 'break.addDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={e => {
            e.preventDefault()
            mandar()
          }}
        >
          {/* Mientras guarda no se edita nada: lo que se cambiara ahí no iba en el envío. */}
          <fieldset disabled={guardar.isPending} className="space-y-4">
            {esMia && (
              <p className="text-sm text-destructive" role="alert">
                {t(descanso ? 'break.own' : 'break.addOwn')}
              </p>
            )}
            {!quitando && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="descanso-inicio">{t('break.start')}</Label>
                    <Input
                      id="descanso-inicio"
                      type="time"
                      className="h-12 text-base"
                      value={inicio}
                      disabled={esMia}
                      onChange={e => setInicio(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="descanso-fin">{t('break.end')}</Label>
                    <Input
                      id="descanso-fin"
                      type="time"
                      className="h-12 text-base"
                      value={fin}
                      disabled={esMia}
                      onChange={e => setFin(e.target.value)}
                    />
                  </div>
                </div>
                {(noExiste || fuera) && (
                  <p className="text-sm text-destructive" role="alert">
                    {noExiste
                      ? t('add.noSuchTime', { time: noExiste })
                      : t(entry.clockOutTime ? 'break.outside' : 'break.outsideOpen', { in: hhmm(entrada), out: hhmm(salida) })}
                  </p>
                )}
              </>
            )}
            <div className="space-y-2">
              <Label id="descanso-motivo">{t('add.reason')}</Label>
              <RadioGroup aria-labelledby="descanso-motivo" value={motivo} onValueChange={setMotivo} disabled={esMia}>
                {MOTIVOS[descanso ? 'corregir' : 'agregar'].map(m => (
                  <div key={m} className="flex items-center gap-2">
                    <RadioGroupItem id={`motivo-${m}`} value={m} />
                    <Label htmlFor={`motivo-${m}`} className="cursor-pointer font-normal">
                      {t(`break.reasons.${m}`)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              {motivo === 'other' && (
                <Input
                  aria-label={t('break.otherReason')}
                  placeholder={t('break.otherReason')}
                  className="h-12 text-base"
                  maxLength={200}
                  value={otro}
                  onChange={e => setOtro(e.target.value)}
                />
              )}
            </div>
            {(quitando || (a && !fuera && !noExiste)) && (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {!quitando && t('break.result', { value: texto(nuevos) })}{' '}
                {trabajadas !== null && t('break.worked', { value: texto(trabajadas), before: texto(Number(entry.totalHours) * 60) })}
                {!entry.clockOutTime && t('break.stillIn')}
              </p>
            )}
            <DialogFooter className="gap-2">
              {descanso && !quitando && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive sm:mr-auto"
                  disabled={esMia}
                  onClick={() => {
                    setQuitando(true)
                    if (!motivo) setMotivo('mistake') // lo normal al quitarlo; queda a la vista y se puede cambiar
                  }}
                >
                  {t('break.remove')}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => (quitando ? setQuitando(false) : alCerrar())}>
                {t(quitando ? 'break.back' : 'add.cancel')}
              </Button>
              <Button type="submit" variant={quitando ? 'destructive' : 'default'} disabled={!completo}>
                {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t(quitando ? 'break.remove' : 'break.save')}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
