import { useCallback, useMemo } from 'react'
import { DateTime } from 'luxon'
import { useSearchParams } from 'react-router-dom'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { DEFAULT_TIMEZONE } from '@/lib/timezones'
import type { PanelQuery } from '@/services/businessPanel.service'
import type { OrdenDeSucursales } from './panelData'

/** El tope del SERVIDOR por lectura. */
export const MAX_DIAS = 366

/** Lo que el dueño está viendo. Va en la dirección: así «atrás», recargar o compartir la liga abren lo mismo. */
export interface VistaDelPanel extends PanelQuery {
  vista: 'negocio' | 'lista'
  orden: OrdenDeSucursales
  /** Los negocios que enseñan sus sucursales. */
  abiertos: string[]
}

/** Sin espacios, como los lee el SERVIDOR. */
const lista = (valor: string | null) => [...new Set(valor?.match(/[^\s,]+/g))]

const dia = (valor: string | null) => {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(valor ?? '') ? DateTime.fromISO(valor!, { zone: 'utc' }) : null
  return fecha?.isValid ? fecha : null
}

/** «Hoy» en la sucursal que va más adelante: en Cancún empieza una hora antes que en Ciudad de México. */
function ultimoHoy(zonas: string[]): string {
  const hoy = (zona: string) => fechaDelNegocio(new Date(), zona, HORA_DE_CORTE).toISODate()
  return [...new Set(zonas)].map(hoy).filter(Boolean).sort().pop() ?? hoy(DEFAULT_TIMEZONE)!
}

/** La dirección la puede escribir cualquiera: lo que no se entiende se ignora, y nunca llega al SERVIDOR. */
function leer(params: URLSearchParams, hoy: string): VistaDelPanel {
  const [desde, hasta] = [dia(params.get('from')), dia(params.get('to'))]
  const yaLlego = desde && desde.toISODate()! <= hoy
  const fechas = yaLlego && hasta && desde <= hasta && hasta.diff(desde, 'days').days < MAX_DIAS
  const venueIds = lista(params.get('venues'))
  const orden = params.get('sort')
  return {
    ...(fechas
      ? { period: 'custom', from: desde.toISODate()!, to: hasta.toISODate()! }
      : { period: params.get('period') === 'yesterday' ? 'yesterday' : 'today' }),
    ...(venueIds.length > 0 && { venueIds }),
    vista: params.get('view') === 'list' ? 'lista' : 'negocio',
    orden: orden === 'change' || orden === 'lastSale' ? orden : 'sales',
    abiertos: lista(params.get('open')),
  }
}

/** Sólo se escribe lo que no es lo de siempre. */
function escribir(antes: URLSearchParams, cambio: Partial<VistaDelPanel>): URLSearchParams {
  const params = new URLSearchParams(antes)
  const poner = (llave: string, valor: string | false | undefined) => (valor ? params.set(llave, valor) : params.delete(llave))
  if (cambio.period) {
    poner('period', cambio.period === 'yesterday' && cambio.period)
    poner('from', cambio.from)
    poner('to', cambio.to)
  }
  if ('venueIds' in cambio) poner('venues', cambio.venueIds?.join(','))
  if (cambio.vista) poner('view', cambio.vista === 'lista' && 'list')
  if (cambio.orden) poner('sort', cambio.orden !== 'sales' && cambio.orden)
  if (cambio.abiertos) poner('open', cambio.abiertos.join(','))
  return params
}

/** `zonas`: las de sus sucursales, para saber qué día todavía no llega. */
export function useVistaDelPanel(zonas: string[]): [VistaDelPanel, (cambio: Partial<VistaDelPanel>) => void] {
  const [params, setParams] = useSearchParams()
  const hoy = ultimoHoy(zonas)
  const vista = useMemo(() => leer(params, hoy), [params, hoy])
  const cambiar = useCallback(
    // `replace`: «atrás» sale del panel, no deshace filtros. Y la página no se mueve por cambiar uno.
    (cambio: Partial<VistaDelPanel>) => setParams(antes => escribir(antes, cambio), { replace: true, preventScrollReset: true }),
    [setParams],
  )
  return [vista, cambiar]
}
