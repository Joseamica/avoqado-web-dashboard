import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ID_DEL_MOTIVO } from './CampoDeMotivo'
import { enfocar } from './dinero/campos'

/** El del SERVIDOR. */
const MAX = 500

/** El motivo que pide una ventana: obligatorio y con tope. Lo escrito vive en quien la usa. `sinMotivo`: qué dice si no se escribe. */
export function useMotivo(escrito: string, sinMotivo: string) {
  const { t } = useTranslation('workOrders')
  const [revisado, setRevisado] = useState(false)
  const motivo = escrito.trim()
  const mal = !motivo ? sinMotivo : motivo.length > MAX ? t('detail.cancel.tooLong', { max: MAX, n: motivo.length }) : undefined
  return {
    /** Como se manda. */
    motivo,
    error: revisado ? mal : undefined,
    /** Al tocar el botón. Si está mal, lo dice y lleva ahí. */
    vale: () => {
      if (!mal) return true
      setRevisado(true)
      enfocar(ID_DEL_MOTIVO)
      return false
    },
  }
}
