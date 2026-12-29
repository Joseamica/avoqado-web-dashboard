import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import * as svc from '@/services/productGroups.service'
import type { Paged } from '@/types/productGroup'
import { productGroupKeys } from './queryKeys'

const CONSULTA = { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } as const
// Tolerante a una respuesta sin la forma paginada (un server viejo o una simulación): sin esto, React Query llama esto al pintar y
// la excepción tumbaba la pantalla de Productos entera por culpa del aviso de sugerencias.
const siguiente = <T>(last: Paged<T> | undefined) => (last?.page && last.page * last.pageSize < last.total ? last.page + 1 : undefined)

/** Une las páginas sin repetidos (una página puede moverse si alguien agrega mientras tanto). */
export function unirPaginas<T>(
  data: InfiniteData<Pick<Paged<T>, 'items' | 'total'>> | undefined,
  id: (x: T) => string,
): { items: T[]; total: number } {
  const vistos = new Set<string>()
  const items: T[] = []
  for (const p of data?.pages ?? [])
    for (const x of p?.items ?? []) {
      const k = id(x)
      if (vistos.has(k)) continue
      vistos.add(k)
      items.push(x)
    }
  const ultima = data?.pages[data.pages.length - 1] // `lib` del repo es ES2020: sin Array.prototype.at
  return { items, total: ultima?.total ?? 0 }
}

export function useProductGroup(venueId: string | null | undefined, groupId: string | null | undefined) {
  return useQuery({
    queryKey: productGroupKeys.detail(venueId ?? '', groupId ?? ''),
    queryFn: () => svc.getProductGroup(venueId!, groupId!),
    enabled: !!venueId && !!groupId,
    ...CONSULTA,
  })
}

export function useArchivedVariants(venueId: string | null | undefined, groupId: string | null | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: productGroupKeys.archived(venueId ?? '', groupId ?? ''),
    queryFn: ({ pageParam }) => svc.getArchivedVariants(venueId!, groupId!, { page: pageParam, pageSize: 25 }),
    initialPageParam: 1,
    getNextPageParam: siguiente,
    enabled: !!venueId && !!groupId && enabled,
    ...CONSULTA,
  })
}

export function useGroupSuggestions(venueId: string | null | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: productGroupKeys.suggestions(venueId ?? ''),
    queryFn: ({ pageParam }) => svc.getGroupSuggestions(venueId!, { page: pageParam, pageSize: 20 }),
    initialPageParam: 1,
    getNextPageParam: siguiente,
    enabled: !!venueId && enabled,
    ...CONSULTA,
    staleTime: 5 * 60_000,
  })
}

/** «Desde Shopify»: por cursor (el id de Shopify), de 20 en 20. Cuelga de ['products', venueId]: agrupar la refresca sola. */
export function useShopifyProposals(venueId: string | null | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: productGroupKeys.shopifyProposals(venueId ?? ''),
    queryFn: ({ pageParam }) => svc.listShopifyProposals(venueId!, { cursor: pageParam, limit: 20 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: last => last?.nextCursor ?? undefined,
    enabled: !!venueId && enabled,
    ...CONSULTA,
  })
}

export function useOptionLibrary(venueId: string | null | undefined, enabled: boolean) {
  const queryKey = productGroupKeys.optionLibrary(venueId ?? '')
  return useConVieja(
    useInfiniteQuery({
      queryKey,
      queryFn: ({ pageParam, signal }) => leerConPlazoTotal(c => svc.listOptionLibrary(venueId!, { page: pageParam, pageSize: 25 }, c))({ signal }),
      initialPageParam: 1,
      getNextPageParam: siguiente,
      enabled: !!venueId && enabled,
      ...CONSULTA,
      retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
    }),
    queryKey,
  )
}

/**
 * Las consultas que muestran nombres, familias o existencias de productos de un negocio. Agrupar, renombrar, separar, archivar o crecer
 * cambia lo que cualquiera de ellas pinta; sin esto, el reporte o el ruteo enseñan los nombres de antes hasta 5 min (Codex C3).
 */
export const lectoresDelCatalogo = (venueId: string) => [
  ['products', venueId], // lista, familias (detalle, archivadas, sugerencias), Stock de productos, Resumen de existencias
  ['product', venueId], // ficha /menumaker/products/:id
  ['product-detail', venueId], // asistente de producto en modo edición
  ['salesByItem', 'report', { venueId }], // Ventas por producto (el negocio va dentro de los filtros)
  ['chart', 'best-selling-products', venueId], // Más vendidos del inicio
  ['printRouting', venueId], // Ruteo de impresoras
  ['products-with-recipes', venueId], // Recetas (nombres de las variantes)
  ['productInventoryMovements', venueId], // Movimientos recientes de un producto
]

/** Después de CUALQUIER escritura de familia: relee todo lo que la muestra (sólo se vuelve a pedir lo que está en pantalla). */
export function useInvalidarCatalogo() {
  const qc = useQueryClient()
  return useCallback(
    (venueId: string) =>
      Promise.all(
        lectoresDelCatalogo(venueId).map(queryKey => {
          void qc.cancelQueries({ queryKey }) // una primera lectura que salió antes de guardar llegaría con lo de antes y pasaría por nueva
          return qc.invalidateQueries({ queryKey })
        }),
      ),
    [qc],
  )
}

/**
 * Agrupar es de lo poco que NO se cierra en cuanto guardó: espera a que la lista de atrás ya enseñe la familia, tarde lo que tarde. Cerrarla antes, con
 * la lista vieja a la vista, dejaba volver a elegir los mismos productos (hz:fefe1a4f:D4, Codex código r11 a r16). A los 30 s dice que ya quedó y da
 * `salir`, para no encerrar a nadie: quien la cierra sigue igual que si la lista hubiera llegado. `avisar` sale una vez.
 */
export function useEsperarCatalogo(venueId: string) {
  const invalidar = useInvalidarCatalogo()
  const [salir, setSalir] = useState<(() => void) | null>(null)
  const esperar = useCallback(
    async (avisar: () => void) => {
      let reloj: ReturnType<typeof setTimeout> | undefined
      let avisado = false
      const laCierran = new Promise<void>(cerrar => {
        reloj = setTimeout(() => {
          avisado = true
          avisar()
          setSalir(() => cerrar)
        }, 30_000)
      })
      await Promise.race([invalidar(venueId), laCierran])
      clearTimeout(reloj)
      if (!avisado) avisar()
    },
    [venueId, invalidar],
  )
  return { esperar, salir }
}
