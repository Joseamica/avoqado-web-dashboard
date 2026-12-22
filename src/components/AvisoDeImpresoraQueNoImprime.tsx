import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Printer, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { getKitchenPending, type KitchenPendingAlert } from '@/services/printStations.service'
import { useVenueDateTime } from '@/utils/datetime'

const QUITADOS = 'avoqado:impresoras-calladas-quitadas'
/** Igual que `CALLADO_MS` del SERVIDOR: aquí cuenta cuando es el panel el que lleva ese rato sin poder preguntar. */
const CALLADO_MS = 10 * 60_000

const leerQuitados = (): string[] => {
  try {
    const guardado = JSON.parse(localStorage.getItem(QUITADOS) ?? '[]')
    return Array.isArray(guardado) ? guardado : []
  } catch {
    return []
  }
}

/**
 * «Cocina · no imprime desde las 14:32» (hz:ffa5d034:D3): lo que las tablets reportan que la cocina no ha recibido. Se quita solo cuando
 * sale. Sin reportes no dice nada, nunca «todo bien»: una app vieja no reporta. Si el aparato se calló, ya no afirma y se puede quitar.
 */
export function AvisoDeImpresoraQueNoImprime() {
  const { t } = useTranslation('printStations')
  const { venueId, fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { formatTime } = useVenueDateTime()
  const [quitados, setQuitados] = useState(leerQuitados)
  const { data, dataUpdatedAt } = useQuery({
    queryKey: ['kitchenPending', venueId],
    queryFn: () => getKitchenPending(venueId!),
    enabled: !!venueId && can('printers:read'),
    refetchInterval: 60_000,
  })
  const [ahora, setAhora] = useState(Date.now)
  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 60_000)
    return () => clearInterval(reloj)
  }, [])

  const quitar = (key: string) => {
    const nuevos = [...quitados, key].slice(-50)
    setQuitados(nuevos)
    try {
      localStorage.setItem(QUITADOS, JSON.stringify(nuevos))
    } catch {
      // Sin almacenamiento se quita sólo de esta pestaña.
    }
  }

  const avisos = (data ?? [])
    .map(a => (a.stale || ahora - dataUpdatedAt <= CALLADO_MS ? a : { ...a, stale: true, key: `${a.key}:${a.lastSeenAt}` }))
    .filter(a => !(a.stale && quitados.includes(a.key)))
  if (avisos.length === 0) return null

  const aparatos = (a: KitchenPendingAlert) => a.devices.map(d => d.name ?? t('notPrinting.unknownDevice')).join(', ')
  const titulo = (a: KitchenPendingAlert) =>
    a.stale
      ? t('notPrinting.staleTitle', {
          count: a.total,
          station: a.station,
          device: aparatos(a),
          time: formatTime(a.lastSeenAt),
        })
      : t('notPrinting.title', { count: a.total, station: a.station, time: formatTime(a.since) })

  return (
    <div className="mx-4 mt-4 space-y-2" role="status">
      {avisos.map(a => (
        <div
          key={a.key}
          className={`rounded-xl border p-4 text-sm ${a.stale ? 'border-input bg-muted/40' : 'border-destructive/50 bg-destructive/10'}`}
        >
          <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
            <Printer className={`mt-0.5 h-5 w-5 shrink-0 ${a.stale ? 'text-muted-foreground' : 'text-destructive'}`} />
            <div className="min-w-0 grow basis-3/4 sm:basis-0">
              <p className="font-semibold">{titulo(a)}</p>
              <p className="text-muted-foreground">
                {a.stale
                  ? t('notPrinting.staleDescription', { station: a.station })
                  : t('notPrinting.description', { device: aparatos(a) })}
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer font-medium">{t('notPrinting.show')}</summary>
                <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                  {a.tickets.map((c, i) => (
                    <li key={i}>
                      <p className="font-medium">
                        {[c.orderNumber, c.place].filter(Boolean).join(' · ')}{' '}
                        <span className="font-normal text-muted-foreground">
                          {t('notPrinting.since', { time: formatTime(c.failedAt) })}
                        </span>
                      </p>
                      <p className="text-muted-foreground">{c.items.map(r => `${r.quantity} × ${r.name}`).join(', ')}</p>
                    </li>
                  ))}
                  {a.total > a.tickets.length && (
                    <li className="text-muted-foreground">{t('notPrinting.more', { count: a.total - a.tickets.length })}</li>
                  )}
                </ul>
              </details>
            </div>
            {a.stale ? (
              <Button variant="ghost" size="sm" className="ml-8 sm:ml-0" data-tour="not-printing-dismiss" onClick={() => quitar(a.key)}>
                <X className="mr-1 h-4 w-4" /> {t('notPrinting.dismiss')}
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="ml-8 sm:ml-0" data-tour="not-printing-go-to-printers" asChild>
                <Link to={`${fullBasePath}/settings/print-stations`}>{t('notPrinting.goToPrinters')}</Link>
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
