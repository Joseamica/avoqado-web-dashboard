import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { DateTime } from 'luxon'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SearchCombobox } from '@/components/search-combobox'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { attendanceService, type TimeEntry } from '@/services/attendance.service'
import { rangeToDates } from './attendanceRange'
import { equipoCompleto } from './equipo'

/**
 * «Agregar checada» (hz:47a60776:D3): la jornada que la persona no marcó, con entrada, salida y motivo. No reemplaza al reloj
 * ni corrige una que ya existe: si se encima con otra, el servidor dice con cuál. La que se agregó por error se quita.
 */
interface AgregarProps {
  venueId: string
  venueTimezone: string
  /** Desde una «Falta» del reporte: la persona, el día y su horario ya vienen puestos, y la ventana nace abierta. */
  falta?: Falta
  alCerrar?: () => void
}

export interface Falta {
  staffId: string
  name: string
  date: string
  start: string | null
  end: string | null
}

export const useGuardado = (setAbierto: (v: boolean) => void) => {
  const { t } = useTranslation('attendance')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const releer = () => {
    queryClient.invalidateQueries({ queryKey: ['attendance'] })
    queryClient.invalidateQueries({ queryKey: ['stores-analysis'] })
  }
  return {
    releer,
    listo: (title: string) => {
      toast({ title })
      setAbierto(false)
      releer()
    },
    // Sin un motivo del servidor (se cortó, o un 502 del camino) no se sabe si se guardó: repetir es seguro y se dice.
    fallo: (error: any) => toast({ title: error?.response?.data?.message ?? t('add.noAnswer'), variant: 'destructive' }),
  }
}

export function AgregarChecada({ venueId, venueTimezone, falta, alCerrar }: AgregarProps) {
  const { t, i18n } = useTranslation('attendance')
  const { user } = useAuth()
  const [abierto, ponerAbierto] = useState(!!falta)
  const [persona, setPersona] = useState<{ id: string; name: string } | null>(falta ? { id: falta.staffId, name: falta.name } : null)
  const [busca, setBusca] = useState('')
  const [dia, setDia] = useState(falta?.date ?? '')
  const [entrada, setEntrada] = useState(falta?.start ?? '')
  const [salida, setSalida] = useState(falta?.end ?? '')
  const [motivo, setMotivo] = useState('')
  const enviando = useRef(false)
  const setAbierto = (v: boolean) => {
    ponerAbierto(v)
    if (!v) alCerrar?.()
  }
  const { listo, fallo } = useGuardado(setAbierto)

  const equipo = useQuery({ ...equipoCompleto(venueId), enabled: abierto && !falta })
  const personas = useMemo(() => {
    const sin = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    return (equipo.data?.data ?? [])
      .filter(m => m.active)
      .map(m => ({ id: m.staffId, label: `${m.firstName} ${m.lastName}`.trim() }))
      .filter(p => sin(p.label).includes(sin(busca.trim())))
  }, [equipo.data, busca])

  const hoy = DateTime.now().setZone(venueTimezone).toISODate()!
  // Hasta donde alcanza a verse en Asistencia: una más vieja contaría sin que aquí se pudiera quitar.
  const desde = rangeToDates('month', hoy).startDate
  // Hora de pared del NEGOCIO, no la del navegador. Si la salida no es después de la entrada, es del día siguiente.
  const cruza = !!entrada && !!salida && salida <= entrada
  const horas = () => {
    // Una hora que pasó dos veces (se atrasó el reloj) es siempre la primera: Luxon la elige según la hora de ahora, y volver a
    // tocar «Agregar» mandaba otra.
    const enPunto = (d: string, h: string) => DateTime.fromISO(`${d}T${h}`, { zone: venueTimezone }).getPossibleOffsets()[0]
    const de = enPunto(dia, entrada)
    // Primero el día y luego la hora: sumar el día a una hora que ESA noche no existió (Tijuana, 8-mar 02:30) la dejaba en 03:30.
    const diaDeSalida = DateTime.fromISO(dia, { zone: venueTimezone }).plus({ days: cruza ? 1 : 0 })
    const a = enPunto(diaDeSalida.toISODate()!, salida)
    return { de, a }
  }
  // Luxon cambia por otra la hora que no pasó la noche en que se adelanta el reloj: se dice y no se manda.
  const { de, a } = horas()
  const noExiste = de.isValid && de.toFormat('HH:mm') !== entrada ? entrada : a.isValid && a.toFormat('HH:mm') !== salida ? salida : null

  const abrir = () => {
    setPersona(null)
    setBusca('')
    setDia(hoy)
    setEntrada('')
    setSalida('')
    setMotivo('')
    setAbierto(true)
  }

  const guardar = useMutation({
    mutationFn: () => {
      const { de, a } = horas()
      return attendanceService.agregarChecada(venueId, {
        staffId: persona!.id,
        clockInTime: de.toUTC().toISO()!,
        clockOutTime: a.toUTC().toISO()!,
        motivo: motivo.trim(),
      })
    },
    onSuccess: () =>
      listo(
        t('add.saved', {
          name: persona!.name,
          date: horas()
            .de.setLocale(i18n?.language ?? 'es')
            .toFormat('d LLL'),
        }),
      ),
    onError: fallo,
    onSettled: () => {
      enviando.current = false
    },
  })
  // Nadie agrega las suyas (el servidor lo niega): se dice aquí, antes de llenar todo.
  const esMia = !!persona && persona.id === user?.id
  const completo = !!persona && !esMia && !!dia && !!entrada && !!salida && !noExiste && motivo.trim().length >= 3
  const mandar = () => {
    if (enviando.current || !completo) return
    enviando.current = true
    guardar.mutate()
  }

  return (
    <>
      {!falta && (
        <Button size="sm" variant="outline" className="rounded-full" data-tour="attendance-add-entry" onClick={abrir}>
          <Plus className="mr-1 h-4 w-4" />
          {t('add.button')}
        </Button>
      )}
      <Dialog open={abierto} onOpenChange={v => !guardar.isPending && setAbierto(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{falta ? t('add.titleFor', { name: falta.name }) : t('add.title')}</DialogTitle>
            <DialogDescription>{t('add.description')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={e => {
              e.preventDefault()
              mandar()
            }}
          >
            {/* Mientras guarda no se edita nada: lo que se cambiara ahí no iba en el envío, y el aviso diría otra fecha. */}
            <fieldset disabled={guardar.isPending} className="space-y-4">
              {!falta && (
                <div className="space-y-2">
                  <Label htmlFor="agregar-persona">{t('add.person')}</Label>
                  {persona ? (
                    <div className="flex h-12 items-center justify-between gap-2 rounded-md border border-input px-3">
                      <span className="truncate">{persona.name}</span>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setPersona(null)} disabled={guardar.isPending}>
                        {t('add.changePerson')}
                      </Button>
                    </div>
                  ) : (
                    <SearchCombobox
                      inputId="agregar-persona"
                      placeholder={t('add.searchPerson')}
                      items={personas}
                      isLoading={equipo.data === undefined && !falloDeCarga(equipo)}
                      value={busca}
                      onChange={setBusca}
                      onSelect={p => {
                        setPersona({ id: p.id, name: p.label })
                        setBusca('')
                      }}
                    />
                  )}
                  {equipo.data === undefined && falloDeCarga(equipo) && (
                    <p className="text-sm text-destructive" role="alert">
                      {esSinPermiso(equipo.error) ? (
                        t('add.teamForbidden')
                      ) : (
                        <>
                          {t('add.teamError')}{' '}
                          <button type="button" className="cursor-pointer underline underline-offset-4" onClick={() => equipo.refetch()}>
                            {t('loadError.retry')}
                          </button>
                        </>
                      )}
                    </p>
                  )}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="agregar-dia">{t('add.day')}</Label>
                  <Input
                    id="agregar-dia"
                    type="date"
                    min={desde}
                    max={hoy}
                    className="h-12 text-base"
                    value={dia}
                    onChange={e => setDia(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="agregar-entrada">{t('add.in')}</Label>
                  <Input
                    id="agregar-entrada"
                    type="time"
                    className="h-12 text-base"
                    value={entrada}
                    onChange={e => setEntrada(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="agregar-salida">{t('add.out')}</Label>
                  <Input
                    id="agregar-salida"
                    type="time"
                    className="h-12 text-base"
                    value={salida}
                    onChange={e => setSalida(e.target.value)}
                  />
                </div>
              </div>
              {esMia && (
                <p className="text-sm text-destructive" role="alert">
                  {t('add.own')}
                </p>
              )}
              {noExiste && (
                <p className="text-sm text-destructive" role="alert">
                  {t('add.noSuchTime', { time: noExiste })}
                </p>
              )}
              {cruza && <p className="text-xs text-muted-foreground">{t('add.overnight')}</p>}
              <div className="space-y-2">
                <Label htmlFor="agregar-motivo">{t('add.reason')}</Label>
                <Input
                  id="agregar-motivo"
                  className="h-12 text-base"
                  maxLength={200}
                  placeholder={t('add.reasonPlaceholder')}
                  value={motivo}
                  onChange={e => setMotivo(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setAbierto(false)} disabled={guardar.isPending}>
                  {t('add.cancel')}
                </Button>
                <Button type="submit" disabled={!completo || guardar.isPending}>
                  {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('add.save')}
                </Button>
              </DialogFooter>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

interface QuitarProps {
  entry: Pick<TimeEntry, 'id' | 'validationStatus'>
  venueId: string
  staffName: string
  /** Su día y sus horas, como las dice el renglón: una persona puede tener varias agregadas. */
  cuando: string
}

export function QuitarChecada({ entry, venueId, staffName, cuando }: QuitarProps) {
  const { t } = useTranslation('attendance')
  const [abierto, setAbierto] = useState(false)
  // Cómo estaba al abrir la ventana: la lista se refresca sola debajo, y se confirma lo que se leyó.
  const [vista, setVista] = useState(entry.validationStatus)
  const enviando = useRef(false)
  const { listo, fallo, releer } = useGuardado(setAbierto)
  const quitar = useMutation({
    mutationFn: () => attendanceService.quitarChecadaAgregada(venueId, entry.id, vista),
    onSuccess: () => listo(t('add.removed', { name: staffName })),
    // Ya no está: la quitó otra persona, o se perdió la respuesta de este mismo toque. Es lo que se quería.
    onError: (error: any) => {
      const code = error?.response?.data?.code
      if (code === 'ENTRADA_NO_ENCONTRADA') return listo(t('add.removed', { name: staffName }))
      fallo(error)
      if (code === 'CHECADA_CAMBIO') setAbierto(false) // hay que volver a leerla: el aviso ya dice cómo está ahora
      releer()
    },
    onSettled: () => {
      enviando.current = false
    },
  })
  return (
    <>
      <Button size="sm" variant="ghost" className="rounded-full" onClick={() => (setVista(entry.validationStatus), setAbierto(true))}>
        {t('add.remove')}
      </Button>
      <AlertDialog open={abierto} onOpenChange={v => !quitar.isPending && setAbierto(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('add.removeTitle', { name: staffName })}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block font-medium text-foreground">{cuando}</span>
              {t(vista === 'REJECTED' ? 'add.removeRejected' : 'add.removeDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={quitar.isPending}>{t('add.cancel')}</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={quitar.isPending}
              onClick={() => {
                if (enviando.current) return
                enviando.current = true
                quitar.mutate()
              }}
            >
              {quitar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('add.removeConfirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
