import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { yaSeSupo } from '@/lib/avisosDeGuardado'
import type { MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

/** Algo que se mandó y no se supo si quedó: cuándo se intentó y qué movimientos había entonces. Lo que haya de más es de después. */
export interface EnDuda {
  desde: Date
  /** Para `yaSeSupo`. */
  que?: string
  importe: number
  /** El método con el que quedaría anotado. */
  forma?: string
  vistos: string[]
}

interface Props {
  de: 'payment' | 'refund' | 'correct'
  duda: EnDuda
  /** Los de su clase que no estaban: el que quedó en duda, o los de alguien más. */
  nuevos: MovimientoVista[]
  esElMio: (m: MovimientoVista) => boolean
}

// «5:12 p.m.» ya trae su punto.
const sinDosPuntos = (texto: string) => texto.replace(/\.\.$/, '.')
/** «a la 1:05», «a las 5:12». */
const aLas = (time: string) => ({ count: parseInt(time), time })

/** Al volver a abrir una ventana que se cerró en duda: qué se anotó desde entonces, o que no aparece. Sólo con la ficha recién leída. */
export function EnQueQuedo({ de, duda, nuevos, esElMio }: Props) {
  const { t } = useTranslation('workOrders')
  const { formatTime } = useVenueDateTime()
  const { que } = duda
  useEffect(() => yaSeSupo(que), [que])
  const elMio = { amount: Currency(duda.importe), ...aLas(formatTime(duda.desde)) }
  return (
    <div role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">
      {nuevos.length === 0 && <p>{t(`detail.money.${de}.notFound`, elMio)}</p>}
      {nuevos.map(m => (
        <p key={m.id}>
          {sinDosPuntos(
            t(`detail.money.${de}.${m.by ? 'found' : 'foundNobody'}`, {
              amount: Currency(de === 'refund' ? m.amount + m.tip : m.amount),
              ...aLas(formatTime(m.at)),
              by: m.by,
            }),
          )}
        </p>
      ))}
      {nuevos.length > 0 && !nuevos.some(esElMio) && <p>{t(`detail.money.${de}.yoursNotFound`, elMio)}</p>}
    </div>
  )
}
