import api from '@/api'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { conSigno } from '@/lib/redondeoDeEfectivo'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { conLoQueLlego, identidadDelMovimiento, juntarPaginas, tipoDelMovimiento, type MovimientoQueLlegoDespues } from './cajaDespuesDelCorte'

/** Lo que el servidor agrega a una sesión CERRADA (hz:de3ca3e4:D1, plan v12 §5 + B9). Todo opcional: un servidor viejo no lo manda. */
export interface LoQueLlegoDespues {
  llegoDespues?: MovimientoQueLlegoDespues[]
  llegoDespuesSiguiente?: string | null
  totalLlegoDespues?: number
  diferenciaConLoQueLlego?: number | null
}

type Pagina = { llegoDespues: MovimientoQueLlegoDespues[]; llegoDespuesSiguiente: string | null }

/**
 * «Llegó después de cerrar»: debajo de un corte firmado, lo que entró a esa caja después de firmarla. El corte de arriba NO cambia;
 * esto es informativo (sin rojo de error). La primera página viene con la sesión; «Ver más» pide la siguiente con el cursor del
 * servidor (`?sesionId=&llegoDespuesCursor=`). El total y la línea «Con lo que llegó después» son del servidor (exactos).
 */
export function LlegoDespues({ sessionId, datos }: { sessionId: string; datos: LoQueLlegoDespues }) {
  const { t } = useTranslation('shifts')
  const { venueId } = useCurrentVenue()
  const { formatDateTime } = useVenueDateTime()
  const primera: Pagina = { llegoDespues: datos.llegoDespues ?? [], llegoDespuesSiguiente: datos.llegoDespuesSiguiente ?? null }

  const paginas = useInfiniteQuery({
    // La firma de la primera página va en la llave: si la sesión se relee con algo nuevo, la lista vuelve a empezar.
    queryKey: ['cash-drawer', 'llego-despues', venueId, sessionId, datos.totalLlegoDespues, primera.llegoDespues.length, primera.llegoDespuesSiguiente],
    queryFn: async ({ pageParam }): Promise<Pagina> => {
      const params: Record<string, string | number> = { page: 1, pageSize: 1, sesionId: sessionId }
      if (pageParam) params.llegoDespuesCursor = pageParam
      const r = await api.get<{ sessions: Array<LoQueLlegoDespues> }>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/sessions`, { params })
      const s = r.data.sessions[0]
      return { llegoDespues: s?.llegoDespues ?? [], llegoDespuesSiguiente: s?.llegoDespuesSiguiente ?? null }
    },
    initialPageParam: null as string | null,
    initialData: { pages: [primera], pageParams: [null] },
    getNextPageParam: last => last.llegoDespuesSiguiente ?? undefined,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
    enabled: !!venueId,
  })

  const filas = juntarPaginas(
    (paginas.data?.pages ?? [primera]).map(p => p.llegoDespues),
    identidadDelMovimiento,
  )
  if (filas.length === 0) return null
  const linea = conLoQueLlego(datos.diferenciaConLoQueLlego)

  // En el celular la tabla se desliza de lado: el bloque se queda a la vista, con el ancho de lo que se ve (100cqw).
  return (
    <div className="sticky left-4 max-w-[calc(100cqw-2rem)] rounded-md border border-input bg-muted/30 p-3" data-tour="cash-drawer-llego-despues">
      <p className="text-sm font-medium">{t('drawer.after.title')}</p>
      <p className="mb-2 text-xs text-muted-foreground">{t('drawer.after.hint')}</p>
      <ul className="divide-y divide-border text-sm">
        {filas.map(m => (
          <li key={identidadDelMovimiento(m)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5">
            <span className="min-w-0">
              <span className="font-medium">{t(`drawer.after.type.${tipoDelMovimiento(m)}`)}</span>
              {/* Sin aparato no se dice nada: lo anotado desde el panel tampoco lo trae, y el SERVIDOR no dice cuál de las dos es. */}
              <span className="text-muted-foreground">
                {' · '}
                {formatDateTime(m.hora)}
                {m.aparato && ` · ${m.aparato}`}
              </span>
            </span>
            <span className="tabular-nums">{conSigno(m.monto)}</span>
          </li>
        ))}
      </ul>
      <AvisoDeCarga query={paginas} hayDatos />
      {paginas.hasNextPage && (
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          disabled={paginas.isFetchingNextPage}
          onClick={() => paginas.fetchNextPage()}
        >
          {paginas.isFetchingNextPage ? t('drawer.loading') : t('drawer.after.more')}
        </Button>
      )}
      <div className="mt-2 flex flex-wrap justify-between gap-2 border-t border-border pt-2 text-sm">
        <span>{t('drawer.after.total')}</span>
        <span className="font-medium tabular-nums">{conSigno(datos.totalLlegoDespues ?? 0)}</span>
      </div>
      {linea && (
        <p className="mt-1 text-sm text-muted-foreground" data-testid="con-lo-que-llego">
          {linea.clave === 'balanced'
            ? t('drawer.after.withBalanced', { amount: Currency(0) })
            : t(linea.clave === 'over' ? 'drawer.after.withOver' : 'drawer.after.withShort', { amount: Currency(linea.monto) })}
        </p>
      )}
    </div>
  )
}
