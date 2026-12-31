import { MoreHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAccess } from '@/hooks/use-access'
import { cn } from '@/lib/utils'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import type { DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { faltaPermisoDeFiar } from '../../acciones'
import { useDias } from '../../useDias'

/** Lo que se le puede hacer a un movimiento. */
export type DeMovimiento = 'correct' | 'refund' | 'stillOwed'

interface Props {
  ficha: FichaVista
  /** Algo va en camino: no se abre otra ventana. */
  apagado: boolean
  alPedir: (movimiento: MovimientoVista, que: DeMovimiento) => void
  alCorregirLoDeAntes: () => void
}

const opcionesDe = (m: MovimientoVista) => {
  const sePuede = { correct: m.correctable, refund: m.refundWays.length > 0, stillOwed: m.stillOwedAvailable }
  return (['correct', 'refund', 'stillOwed'] as const).filter(o => sePuede[o])
}

const CIFRAS = ['agreed', 'receivedBefore', 'received', 'forgiven', 'returned'] as const
const TARJETA = 'rounded-2xl border border-input bg-card p-4 text-sm md:p-6'

/** Lo acordado, lo recibido y lo que falta, como lo contesta el SERVIDOR: aquí no se suma ni se resta. Antes de aprobar sólo hay lo que se recibió antes. */
export function Dinero({ ficha, apagado, alPedir, alCorregirLoDeAntes }: Props) {
  const { t } = useTranslation('workOrders')
  const { can } = useAccess()
  const { money } = ficha
  const renglon = (cual: (typeof CIFRAS)[number] | 'remaining', importe: number) => (
    <div key={cual} className={cn('flex justify-between gap-4', cual === 'remaining' && 'font-medium')}>
      <dt className={cn('min-w-0', cual !== 'remaining' && 'text-muted-foreground')}>{t(`detail.money.${cual}`)}</dt>
      <dd className="flex shrink-0 items-start gap-3 tabular-nums">
        {cual === 'receivedBefore' && ficha.actions?.includes('RECEIVED_BEFORE') && (
          <Button
            variant="link"
            className="h-auto p-0"
            disabled={apagado}
            onClick={alCorregirLoDeAntes}
            aria-label={t('detail.money.before.correctLabel')}
            data-tour="work-order-before"
          >
            {t('detail.money.before.correct')}
          </Button>
        )}
        {Currency(importe)}
      </dd>
    </div>
  )
  if (!money)
    return ficha.receivedBefore ? (
      <section className={TARJETA}>
        <dl>{renglon('receivedBefore', ficha.receivedBefore)}</dl>
      </section>
    ) : null

  const { movements } = money
  const conMenu = movements.some(m => opcionesDe(m).length > 0)
  const falta = ficha.status === 'ACCEPTED' && money.remaining > 0
  // Lo que el SERVIDOR ya deja no falta: los permisos que recuerda el panel pueden tener unos minutos.
  const sinPermiso = [
    !can('work-orders:refund') &&
      !money.atTerminal &&
      movements.some(m => m.refundable > 0) &&
      !movements.some(m => m.correctable || m.refundWays.length > 0) &&
      ('refund' as const),
    faltaPermisoDeFiar(ficha, can) && !ficha.actions?.includes('FORGIVE') && ('forgive' as const),
  ].filter(Boolean)
  return (
    <section aria-label={t('detail.money.title')} className={TARJETA}>
      <h2 className="text-base font-semibold">{t('detail.money.title')}</h2>
      <dl className="mt-3 flex flex-col gap-1">
        {CIFRAS.map(cual => (cual === 'agreed' || money[cual] > 0) && renglon(cual, money[cual]))}
        {falta && renglon('remaining', money.remaining)}
      </dl>
      {falta && money.depositMissing > 0 && (
        <p className="mt-1 text-muted-foreground">{t('detail.money.depositMissing', { amount: Currency(money.depositMissing) })}</p>
      )}
      {!falta && ficha.status !== 'CANCELLED' && <ComoQuedo {...money} />}

      {movements.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {movements.map(m => (
            <Movimiento key={m.id} movimiento={m} conMenu={conMenu} apagado={apagado} alPedir={alPedir} />
          ))}
        </ul>
      )}
      {sinPermiso.map(que => (
        <p key={que} className="mt-3 text-muted-foreground">
          {t(`detail.money.needsPermission.${que}`)}
        </p>
      ))}
    </section>
  )
}

/** «Pagado completo», o lo que debe quien ya se lo llevó. */
function ComoQuedo({ remaining, dueOn }: DineroVista) {
  const { t } = useTranslation('workOrders')
  const { hoy, dia } = useDias()
  if (remaining <= 0) return <p className="mt-1 font-medium">{t('detail.money.paid')}</p>
  const vencio = !!dueOn && dueOn < hoy
  return (
    <p className={cn('mt-1 font-medium', vencio && 'text-destructive')}>
      {t(dueOn ? (vencio ? 'detail.money.owesOverdue' : 'detail.money.owesDue') : 'detail.money.owes', {
        amount: Currency(remaining),
        date: dueOn && dia(dueOn, 'long'),
      })}
    </p>
  )
}

function Movimiento({
  movimiento: m,
  conMenu,
  apagado,
  alPedir,
}: {
  movimiento: MovimientoVista
  /** Alguno tiene «⋯»: el que no, le deja su lugar, o los importes quedan disparejos. */
  conMenu: boolean
} & Pick<Props, 'apagado' | 'alPedir'>) {
  const { t } = useTranslation('workOrders')
  const { t: tPago } = useTranslation('payment')
  const { formatDateTime } = useVenueDateTime()
  const salio = m.kind === 'REFUND'
  const signo = salio ? '−' : ''
  const importe = signo + Currency(m.amount)
  const que = [
    m.correction ? t('detail.money.movement.correction') : salio && t('detail.money.movement.refunded'),
    etiquetaDeMetodo(m.method, tPago),
  ]
    .filter(Boolean)
    .join(' · ')
  const opciones = opcionesDe(m)
  return (
    <li className="py-3">
      <div className="flex items-center gap-2 font-medium">
        <p className="min-w-0 flex-1 break-words">{que}</p>
        <p className="shrink-0 tabular-nums">{importe}</p>
        {opciones.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="-my-1 shrink-0"
                disabled={apagado}
                aria-label={t('detail.money.movement.more', { what: que, amount: importe, date: formatDateTime(m.at) })}
                data-tour="work-order-movement-actions"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {opciones.map(opcion => (
                <DropdownMenuItem key={opcion} onSelect={() => alPedir(m, opcion)}>
                  {t(`detail.money.movement.${opcion}`)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          conMenu && <span className="w-9 shrink-0" />
        )}
      </div>
      <p className="break-words text-xs text-muted-foreground">
        {[
          m.tip > 0 && t('detail.money.movement.tip', { sign: signo || '+', amount: Currency(m.tip) }),
          formatDateTime(m.at),
          m.by,
          m.register,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </li>
  )
}
