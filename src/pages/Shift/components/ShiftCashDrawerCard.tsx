import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { Banknote } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LlegoDespues, type LoQueLlegoDespues } from './LlegoDespues'
import { useCorteDeCaja } from './useCorteDeCaja'

/**
 * Fase 5 de la unificación de caja: el arqueo del CAJÓN que cubrió este turno.
 *
 * `CashReconciliationSummary` (arriba) muestra lo que la PAX declaró al cerrar el turno; esto
 * muestra lo que el cajón físico (Android + TPV al cobrar) registró en el mismo lapso. Cuando
 * los dos existen y no coinciden, el dueño lo ve — y eso es exactamente lo que antes no podía.
 * Si el turno no tuvo caja abierta, la tarjeta no aparece (el turno se ve como siempre).
 */
export interface ShiftCashDrawer {
  sessionId: string
  status: string
  deviceName: string | null
  openedByName: string
  closedByName: string | null
  openedAt: string
  closedAt: string | null
  startingAmount: number
  expectedAmount: number
  counted: boolean
  actualAmount: number | null
  overShort: number | null
  linkedToShift?: boolean
}

export function ShiftCashDrawerCard({ drawer }: { drawer: ShiftCashDrawer | null | undefined }) {
  const { t } = useTranslation('shifts')
  const { formatDateTime } = useVenueDateTime()
  // Lo que llegó después de firmar viene con la sesión de la caja, no con el turno. Con la caja abierta todavía no hay corte.
  const corte = useCorteDeCaja<LoQueLlegoDespues & { id: string }>(drawer?.status === 'CLOSED' ? drawer.sessionId : null)
  if (!drawer) return null

  const result = (() => {
    if (drawer.status === 'OPEN') return <Badge variant="secondary">{t('drawer.stillOpen')}</Badge>
    if (!drawer.counted) return <Badge variant="outline">{t('drawer.notCounted')}</Badge>
    const v = drawer.overShort ?? 0
    if (v === 0) return <Badge variant="secondary">{t('drawer.balanced')}</Badge>
    return (
      <Badge variant={v < 0 ? 'destructive' : 'secondary'}>
        {v < 0 ? t('drawer.short') : t('drawer.over')} {Currency(Math.abs(v))}
      </Badge>
    )
  })()

  return (
    <Card className="border-input" data-tour="shift-cash-drawer">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Banknote className="h-4 w-4" aria-hidden="true" />
          {t('drawer.title')}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {drawer.deviceName ?? '—'} · {drawer.openedByName} · {formatDateTime(drawer.openedAt)}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{t('drawer.starting')}</dt>
            <dd className="tabular-nums">{Currency(drawer.startingAmount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('drawer.expected')}</dt>
            <dd className="font-semibold tabular-nums">{Currency(drawer.expectedAmount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('drawer.col.counted')}</dt>
            <dd className="tabular-nums">{drawer.counted && drawer.actualAmount !== null ? Currency(drawer.actualAmount) : '—'}</dd>
          </div>
          {/* En su propio renglón: la tarjeta es angosta también en la computadora, y el importe se salía de ella. */}
          <div className="col-span-2">
            <dt className="text-xs text-muted-foreground">{t('drawer.col.result')}</dt>
            <dd>{result}</dd>
          </div>
        </dl>
        <AvisoDeCarga query={corte} hayDatos={corte.data !== undefined} />
        {corte.data && <LlegoDespues sessionId={drawer.sessionId} datos={corte.data} />}
      </CardContent>
    </Card>
  )
}
