import { useState, type ReactNode } from 'react'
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

/** Mover la entrega de un encargo aprobado, o dejarlo sin fecha. Si no se pudo guardar, lo escrito sigue aquí. */
export function FechaDialog({ ficha, apagada, aviso, onAceptar, ...ventana }: Props) {
  const { t } = useTranslation('workOrders')
  const { hoy } = useDias()
  const [dia, setDia] = useState(ficha.promisedOn ?? '')
  const [hora, setHora] = useState(ficha.promisedTime ?? '')
  const faltaElDia = !dia && !!hora
  const igual = dia === (ficha.promisedOn ?? '') && hora === (ficha.promisedTime ?? '')
  const { ocupado } = ventana
  return (
    <Ventana
      {...ventana}
      tour="work-order-date"
      titulo={t('detail.date.title')}
      descripcion={t('detail.date.description')}
      boton={t('detail.date.save')}
      falta={apagada || faltaElDia || igual}
      onAceptar={() => onAceptar(dia || null, hora || null)}
    >
      {aviso}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="work-order-day">{t('detail.date.day')}</Label>
          <Input
            id="work-order-day"
            type="date"
            max="9999-12-31"
            value={dia}
            onChange={e => setDia(e.target.value)}
            disabled={ocupado}
            aria-invalid={faltaElDia}
            aria-describedby="work-order-day-note"
            data-tour="work-order-day"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="work-order-time">{t('detail.date.time')}</Label>
          <Input
            id="work-order-time"
            type="time"
            value={hora}
            onChange={e => setHora(e.target.value)}
            disabled={ocupado}
            data-tour="work-order-time"
          />
        </div>
      </div>
      <div id="work-order-day-note" aria-live="polite" className="text-sm empty:hidden">
        {faltaElDia && <p className="text-destructive">{t('detail.date.dayMissing')}</p>}
        {dia && dia < hoy && <p>{t('detail.date.past')}</p>}
      </div>
      {(dia || hora) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start justify-self-start"
          disabled={ocupado}
          onClick={() => {
            setDia('')
            setHora('')
          }}
          data-tour="work-order-date-clear"
        >
          {t('detail.date.clear')}
        </Button>
      )}
    </Ventana>
  )
}
