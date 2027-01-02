import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { RadioGroup } from '@/components/ui/radio-group'
import { useCashRegisters } from '@/hooks/use-work-orders'
import { falloDeCarga } from '@/lib/falloDeCarga'
import type { CajasAbiertas } from '@/types/workOrder'
import { useVenueDateTime } from '@/utils/datetime'
import { Opcion } from './Opcion'

export type Caja = CajasAbiertas['open'][number]

interface Props {
  venueId: string
  /** `undefined`: todavía no hay; en efectivo no se puede mandar. `null`: el negocio nunca ha usado caja, y va sin ella. */
  valor: Caja | null | undefined
  onCambio: (caja: Caja | null | undefined) => void
  /** Lo que dijo el SERVIDOR, o que falta escogerla. */
  error?: string
  /** El efectivo sale, en vez de entrar. */
  sale?: boolean
}

/** Para llevar a la persona ahí. */
export const ID_DE_LA_CAJA = 'work-order-register'
const ID_DEL_ERROR = `${ID_DE_LA_CAJA}-error`

/**
 * A qué caja entra el efectivo, o de cuál sale: con una abierta viene puesta y sólo se dice cuál; entre varias, se escoge. Si la que estaba puesta se
 * cerró, los billetes pueden estar en ese cajón: la siguiente la escoge la persona, aunque quede una.
 */
export function SelectorDeCaja({ venueId, valor, onCambio, error, sale }: Props) {
  const { t } = useTranslation('workOrders')
  const de = sale ? 'detail.money.register.out' : 'detail.money.register'
  const { formatDateTime } = useVenueDateTime()
  const cajas = useCashRegisters(venueId, true)
  const lista = cajas.data
  const nuncaUsa = lista && !lista.usesCash && lista.open.length === 0
  // Sin lista todavía no se sabe, y la que había se queda.
  const laMisma = lista?.open.find(c => c.register === valor?.register)
  const seCerro = !!lista && !!valor && !laMisma
  const [seEscoge, setSeEscoge] = useState(false)
  const unica = lista?.open.length === 1 && !seCerro && !seEscoge ? lista.open[0] : undefined
  const puesta = !lista ? valor : nuncaUsa ? null : (unica ?? laMisma)
  useEffect(() => {
    if (seCerro) setSeEscoge(true)
    if (puesta !== valor) onCambio(puesta)
  }, [seCerro, puesta, valor, onCambio])

  if (nuncaUsa) return null
  const fallo = falloDeCarga(cajas)
  const mal = !fallo && !!error && !!lista && lista.open.length > 0
  const aviso = mal && (
    <p id={ID_DEL_ERROR} role="alert" className="text-destructive">
      {error}
    </p>
  )
  return (
    <div
      id={ID_DE_LA_CAJA}
      tabIndex={-1}
      role="group"
      aria-label={t(`${de}.question`)}
      aria-describedby={mal || fallo || lista?.open.length === 0 ? ID_DEL_ERROR : undefined}
      className="flex flex-col gap-2 text-sm outline-none"
    >
      {fallo ? (
        <>
          <p id={ID_DEL_ERROR} role="alert" className="text-destructive">
            {t('detail.money.register.failed')}
          </p>
          <BotonReintentar query={cajas} className="self-start" />
        </>
      ) : !lista ? (
        <p className="text-muted-foreground">{t('detail.money.register.loading')}</p>
      ) : lista.open.length === 0 ? (
        <>
          <p id={ID_DEL_ERROR} className="text-destructive">
            {t(`${de}.none`)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={cajas.isFetching}
            onClick={() => void cajas.refetch()}
            data-tour="work-order-register-check"
          >
            {t('detail.money.register.checkAgain')}
          </Button>
        </>
      ) : unica ? (
        <>
          {aviso}
          <p>{t(`${de}.single`, { name: unica.name })}</p>
        </>
      ) : (
        <>
          <p className="font-medium">{t(`${de}.question`)}</p>
          <RadioGroup
            value={valor?.register ?? ''}
            onValueChange={register => onCambio(lista.open.find(c => c.register === register))}
            aria-label={t(`${de}.question`)}
            aria-invalid={mal || undefined}
            aria-describedby={mal ? ID_DEL_ERROR : undefined}
            data-tour="work-order-register"
          >
            {lista.open.map(({ register, name, openedAt, openedBy }) => (
              <Opcion key={register} id={`work-order-register-${register}`} valor={register}>
                <span className="font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">
                  {[t('detail.money.register.opened', { date: formatDateTime(openedAt) }), openedBy].filter(Boolean).join(' · ')}
                </span>
              </Opcion>
            ))}
          </RadioGroup>
          {aviso}
        </>
      )}
    </div>
  )
}
