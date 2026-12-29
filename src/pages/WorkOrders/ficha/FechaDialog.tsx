import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import type { FichaVista } from '@/types/workOrder'
import { useDias } from '../useDias'

interface Props {
  ficha: FichaVista
  abierta: boolean
  onCerrar: () => void
  ocupado: boolean
  esperando: string
  /** La ficha se está releyendo, o la fecha ya no se puede mover aparte. */
  apagada: boolean
  aviso: ReactNode
  onAceptar: (promisedOn: string | null, promisedTime: string | null) => void
}

/** A medias o que no existe (31/02), el campo vale '' como si estuviera vacío; con el año a medias (0202) vale un día de hace siglos. */
const aMedias = (campo: HTMLInputElement | null) => !!campo && (campo.validity.badInput || campo.validity.rangeUnderflow)

/**
 * Mover la entrega de un encargo aprobado, o dejarlo sin fecha: eso sólo con su botón, nunca por un campo vacío. Si no se pudo guardar, lo escrito sigue
 * aquí.
 */
export function FechaDialog({ ficha, apagada, aviso, onAceptar, ...ventana }: Props) {
  const { t } = useTranslation('workOrders')
  const { hoy } = useDias()
  const [dia, setDia] = useState(ficha.promisedOn ?? '')
  const [hora, setHora] = useState(ficha.promisedTime ?? '')
  const campoDia = useRef<HTMLInputElement>(null)
  const campoHora = useRef<HTMLInputElement>(null)
  const [incompleto, setIncompleto] = useState({ dia: false, hora: false })
  // Un campo que estaba vacío no avisa que quedó a medias (Chromium): se le pregunta tras cada tecla, al salir y al guardar.
  const revisar = () => {
    const ahora = { dia: aMedias(campoDia.current), hora: aMedias(campoHora.current) }
    setIncompleto(ahora)
    return !ahora.dia && !ahora.hora
  }
  const faltaElDia = !dia && !incompleto.dia && !!(hora || incompleto.hora || ficha.promisedOn)
  const igual = dia === (ficha.promisedOn ?? '') && hora === (ficha.promisedTime ?? '')
  const { ocupado } = ventana
  return (
    <Ventana
      {...ventana}
      tour="work-order-date"
      titulo={t('detail.date.title')}
      descripcion={t('detail.date.description')}
      boton={t('detail.date.save')}
      falta={apagada || !dia || incompleto.dia || incompleto.hora || igual}
      onAceptar={() => revisar() && onAceptar(dia, hora || null)}
    >
      {aviso}
      <div className="grid gap-4 sm:grid-cols-2" onKeyUp={revisar} onBlur={revisar}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="work-order-day">{t('detail.date.day')}</Label>
          <Input
            id="work-order-day"
            ref={campoDia}
            type="date"
            min="2000-01-01"
            max="9999-12-31"
            value={dia}
            onChange={e => {
              setDia(e.target.value)
              revisar()
            }}
            disabled={ocupado}
            aria-invalid={faltaElDia || incompleto.dia}
            aria-describedby="work-order-day-note"
            data-tour="work-order-day"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="work-order-time">{t('detail.date.time')}</Label>
          <Input
            id="work-order-time"
            ref={campoHora}
            type="time"
            value={hora}
            onChange={e => {
              setHora(e.target.value)
              revisar()
            }}
            disabled={ocupado}
            aria-invalid={incompleto.hora}
            aria-describedby="work-order-day-note"
            data-tour="work-order-time"
          />
        </div>
      </div>
      <div id="work-order-day-note" aria-live="polite" className="text-sm empty:hidden">
        {faltaElDia && <p className="text-destructive">{t('detail.date.dayMissing')}</p>}
        {incompleto.dia && <p className="text-destructive">{t('detail.date.dayIncomplete')}</p>}
        {incompleto.hora && <p className="text-destructive">{t('detail.date.timeIncomplete')}</p>}
        {dia && dia < hoy && !incompleto.dia && <p>{t('detail.date.past')}</p>}
      </div>
      {ficha.promisedOn && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start justify-self-start"
          disabled={ocupado || apagada}
          onClick={() => onAceptar(null, null)}
          data-tour="work-order-date-clear"
        >
          {t('detail.date.clear')}
        </Button>
      )}
    </Ventana>
  )
}
