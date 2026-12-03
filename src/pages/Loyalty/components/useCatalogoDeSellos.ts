import { useQueries, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Option } from '@/components/multi-selector'
import { esNoEncontrado } from '@/lib/falloDeCarga'
import { getMenuCategories, getProduct } from '@/services/menu.service'

/**
 * «¿Qué da sello?» y «¿Qué se regala?» del programa de sellos (hz:ca384958:D2).
 *
 * 🔴 Los productos NUNCA se bajan completos: se buscan en el SERVIDOR, de 50 en 50 (el mismo tope lo impone él). El servidor sólo
 * devuelve ids de lo guardado, así que los nombres se resuelven de dos maneras: lo que se acaba de elegir ya trae su nombre en
 * la mano (se recuerda al elegirlo) y lo que viene guardado se lee de uno en uno. Nunca se re-deriva de la lista visible: una
 * lista paginada ya no es el conjunto.
 */
export const PRODUCTOS_POR_PAGINA = 50

type Lectura = { name?: string; missing?: boolean; failed?: boolean }

export function useCatalogoDeSellos(venueId: string | undefined, idsDeProductos: string[]) {
  const { t } = useTranslation('loyalty')
  // id → nombre de lo que se eligió en esta visita a la pantalla.
  const [elegidos, setElegidos] = useState<Record<string, string>>({})

  // Las categorías son pocas: se bajan todas (misma llave que el resto del panel, así se comparte la copia).
  const categoriasQuery = useQuery({
    queryKey: ['categories', venueId],
    queryFn: () => getMenuCategories(venueId!),
    enabled: !!venueId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
  const categorias = useMemo(() => (Array.isArray(categoriasQuery.data) ? categoriasQuery.data : []), [categoriasQuery.data])

  const pendientes = useMemo(() => [...new Set(idsDeProductos.filter(id => id && !elegidos[id]))], [idsDeProductos, elegidos])
  const leidos = useQueries({
    // Misma llave que `ReferralCard`: el nombre de un producto se comparte entre pantallas.
    queries: pendientes.map(id => ({
      queryKey: ['product-name', venueId, id],
      queryFn: () => getProduct(venueId!, id),
      enabled: !!venueId,
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      // Un 404 es una respuesta («ya no existe»), no un fallo que se reintente.
      retry: (veces: number, error: unknown) => !esNoEncontrado(error) && veces < 1,
    })),
    combine: resultados =>
      Object.fromEntries(
        resultados.map((r, i): [string, Lectura] => [
          pendientes[i],
          r.data?.name ? { name: r.data.name } : esNoEncontrado(r.error) ? { missing: true } : r.isError ? { failed: true } : {},
        ]),
      ),
  })

  const recordar = useCallback((opciones: Option[]) => {
    setElegidos(previos => ({ ...previos, ...Object.fromEntries(opciones.map(o => [o.value, o.label])) }))
  }, [])

  /** El nombre de un producto, o `undefined` mientras no se sepa. */
  const nombreDeProducto = useCallback((id: string) => elegidos[id] ?? leidos[id]?.name, [elegidos, leidos])

  /** Lo que dice la ficha de un producto: su nombre, o por qué no hay nombre. */
  const etiquetaDeProducto = useCallback(
    (id: string) => {
      const nombre = nombreDeProducto(id)
      if (nombre) return nombre
      const lectura = leidos[id]
      if (lectura?.missing) return t('card.program.productMissing')
      return t(lectura?.failed ? 'card.program.nameUnavailable' : 'card.program.nameLoading')
    },
    [nombreDeProducto, leidos, t],
  )

  const etiquetaDeCategoria = useCallback(
    (id: string) => {
      const categoria = categorias.find(c => c.id === id)
      if (categoria) return categoria.name
      if (categoriasQuery.data !== undefined) return t('card.program.categoryMissing')
      return t(categoriasQuery.isError ? 'card.program.nameUnavailable' : 'card.program.nameLoading')
    },
    [categorias, categoriasQuery.data, categoriasQuery.isError, t],
  )

  return { categorias, categoriasQuery, recordar, nombreDeProducto, etiquetaDeProducto, etiquetaDeCategoria }
}

export type CatalogoDeSellos = ReturnType<typeof useCatalogoDeSellos>
