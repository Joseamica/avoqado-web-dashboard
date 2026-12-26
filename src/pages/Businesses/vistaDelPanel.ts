import { useCallback, useMemo } from 'react'
import { DateTime } from 'luxon'
import { useSearchParams } from 'react-router-dom'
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

const lista = (valor: string | null) => [...new Set(valor?.split(',').filter(Boolean))]

const dia = (valor: string | null) => {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(valor ?? '') ? DateTime.fromISO(valor!, { zone: 'utc' }) : null
  return fecha?.isValid ? fecha : null
}

/** La dirección la puede escribir cualquiera: lo que no se entiende se ignora, y nunca llega al SERVIDOR. */
function leer(params: URLSearchParams): VistaDelPanel {
  const [desde, hasta] = [dia(params.get('from')), dia(params.get('to'))]
  // Ya es ese día en algún lugar del mundo: la zona del negocio todavía no se sabe.
  const yaLlego = desde && desde <= DateTime.utc().plus({ hours: 14 })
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

export function useVistaDelPanel(): [VistaDelPanel, (cambio: Partial<VistaDelPanel>) => void] {
  const [params, setParams] = useSearchParams()
  const vista = useMemo(() => leer(params), [params])
  const cambiar = useCallback(
    // `replace`: «atrás» sale del panel, no deshace filtros. Y la página no se mueve por cambiar uno.
    (cambio: Partial<VistaDelPanel>) => setParams(antes => escribir(antes, cambio), { replace: true, preventScrollReset: true }),
    [setParams],
  )
  return [vista, cambiar]
}
