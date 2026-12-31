import { useEffect } from 'react'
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
}

/** Para llevar a la persona ahí. */
export const ID_DE_LA_CAJA = 'work-order-register'

/** A qué caja entra el efectivo: con una abierta viene puesta y sólo se dice cuál; entre varias, se escoge. */
export function SelectorDeCaja({ venueId, valor, onCambio, error }: Props) {
  const { t } = useTranslation('workOrders')
  const { formatDateTime } = useVenueDateTime()
  const cajas = useCashRegisters(venueId, true)
  const lista = cajas.data
  const nuncaUsa = lista && !lista.usesCash && lista.open.length === 0
  // Una que ya no viene en la lista se cerró: se suelta. Sin lista todavía no se sabe, y la que había se queda.
  const puesta = !lista
    ? valor
    : nuncaUsa
      ? null
      : lista.open.length === 1
        ? lista.open[0]
        : lista.open.find(c => c.register === valor?.register)
  useEffect(() => {
    if (puesta !== valor) onCambio(puesta)
  }, [puesta, valor, onCambio])

  if (nuncaUsa) return null
  const aviso = error && lista && lista.open.length > 0 && (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  )
  return (
    <div
      id={ID_DE_LA_CAJA}
      tabIndex={-1}
      role="group"
      aria-label={t('detail.money.register.question')}
      className="flex flex-col gap-2 text-sm outline-none"
    >
      {falloDeCarga(cajas) ? (
        <>
          <p role="alert" className="text-destructive">
            {t('detail.money.register.failed')}
          </p>
          <BotonReintentar query={cajas} className="self-start" />
        </>
      ) : !lista ? (
        <p className="text-muted-foreground">{t('detail.money.register.loading')}</p>
      ) : lista.open.length === 0 ? (
        <>
          <p className="text-destructive">{t('detail.money.register.none')}</p>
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
      ) : lista.open.length === 1 ? (
        <>
          {aviso}
          <p>{t('detail.money.register.single', { name: lista.open[0].name })}</p>
        </>
      ) : (
        <>
          <p className="font-medium">{t('detail.money.register.question')}</p>
          <RadioGroup
            value={valor?.register ?? ''}
            onValueChange={register => onCambio(lista.open.find(c => c.register === register))}
            aria-label={t('detail.money.register.question')}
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
