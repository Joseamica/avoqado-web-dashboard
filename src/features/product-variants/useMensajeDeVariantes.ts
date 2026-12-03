import { useTranslation } from 'react-i18next'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'
import { mensajeDeVariantes } from './errors'

/** `mensajeDeVariantes` con los planes que traen las variantes según la versión vigente de la oferta. */
export function useMensajeDeVariantes() {
  const { t } = useTranslation('variants')
  const planQueTrae = usePlanQueTrae()
  return (err: unknown) => mensajeDeVariantes(err, t, planQueTrae('PRODUCT_VARIANTS'))
}
