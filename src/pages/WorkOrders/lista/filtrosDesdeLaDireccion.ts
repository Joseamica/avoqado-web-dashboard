import { useLocation, useNavigate } from 'react-router-dom'
import type { FiltrosDeEncargos } from '@/services/workOrder.service'
import type { EtapaVista } from '@/types/workOrder'

export const VISTAS = [
  'active',
  'today',
  'tomorrow',
  'overdue',
  'owed',
  'quoted',
  'cancelled',
  'all',
] as const satisfies FiltrosDeEncargos['view'][]
/** Lo más que acepta el SERVIDOR; más largo contesta 400. */
export const MAX_BUSQUEDA = 100

/** Lo que se le puede mandar: sin el carácter nulo, que rechaza, y cortado sin dejar medio emoji. */
export const loQueSeBusca = (texto: string) =>
  texto
    .split('\0')
    .join('')
    .trim()
    .slice(0, MAX_BUSQUEDA)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim()

/** Lo que se está viendo va en la dirección: «atrás», recargar o compartir la liga abren lo mismo. Sólo cambia lo que se le da. */
export function useParametros(): [URLSearchParams, (cambio: Record<string, string | undefined>) => void] {
  const { search, hash } = useLocation()
  const navigate = useNavigate()
  const cambiar = (cambio: Record<string, string | undefined>) => {
    const params = new URLSearchParams(search)
    for (const [llave, valor] of Object.entries(cambio)) {
      if (valor) params.set(llave, valor)
      else params.delete(llave)
    }
    // `replace`: «atrás» sale de la página, no deshace filtros. Con `setSearchParams` se perdería la pestaña, que va en el hash.
    navigate({ search: params.toString(), hash }, { replace: true, preventScrollReset: true })
  }
  return [new URLSearchParams(search), cambiar]
}

/** La dirección la puede escribir cualquiera: lo que no se entiende es lo de siempre, y nunca llega al SERVIDOR. */
export function useFiltrosDesdeLaDireccion(
  etapas: Pick<EtapaVista, 'id'>[],
): [FiltrosDeEncargos, (cambio: Partial<FiltrosDeEncargos>) => void] {
  const [params, cambiar] = useParametros()
  const filtros: FiltrosDeEncargos = {
    view: VISTAS.find(v => v === params.get('view')) ?? 'active',
    stageId: etapas.find(e => e.id === params.get('stage'))?.id,
    q: loQueSeBusca(params.get('q') ?? '') || undefined,
  }
  return [
    filtros,
    cambio => {
      const { view, stageId, q } = { ...filtros, ...cambio }
      cambiar({ view: view === 'active' ? undefined : view, stage: stageId, q })
    },
  ]
}
