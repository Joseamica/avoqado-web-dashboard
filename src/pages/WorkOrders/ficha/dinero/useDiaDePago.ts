import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DineroVista } from '@/types/workOrder'
import { useDias } from '../../useDias'
import { enfocar } from './campos'
import { ID_DEL_DIA } from './DiaDePago'
import type { ErrorDeEnvio } from './useEnvioDeDinero'

/** El día de pago que pide una ventana: mientras no se toque, el que ya tenía. `campo` es lo de `<DiaDePago />`. */
export function useDiaDePago({ dueOn }: Pick<DineroVista, 'dueOn'>, queja: ErrorDeEnvio | null) {
  const { t } = useTranslation('workOrders')
  const { hoy } = useDias()
  const [escrito, onCambio] = useState<string>()
  const dia = escrito ?? (dueOn && dueOn >= hoy ? dueOn : '')
  const [revisado, setRevisado] = useState(false)
  const [mandado, setMandado] = useState<string>()
  const delServidor = queja?.tipo === 'fecha'
  useEffect(() => {
    if (delServidor) enfocar(ID_DEL_DIA)
  }, [delServidor, queja])
  return {
    dia,
    /** Vacío, a medias o ya pasado. */
    falta: dia < hoy,
    /** Al tocar el botón: desde ahí se dice si falta. */
    revisar: () => setRevisado(true),
    /** Al salir la petición, con día o sin él. */
    mandar: () => setMandado(dia),
    campo: {
      valor: dia,
      onCambio,
      minimo: hoy,
      // El «no» del SERVIDOR es de ese día: con otro, ya no se queja.
      error: delServidor && dia === mandado ? queja.texto : revisado && !dia ? t('detail.money.dueOn.missing') : undefined,
    },
  }
}
