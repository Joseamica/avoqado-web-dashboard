import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Option } from '@/components/multi-selector'
import { getMenuCategories } from '@/services/menu.service'
import type { FichaDelPrograma } from '@/types/customer'

/**
 * «¿Qué da sello?» y «¿Qué se regala?» del programa de sellos (hz:ca384958:D2).
 *
 * 🔴 Los productos NUNCA se bajan completos: se buscan en el SERVIDOR, de 50 en 50 (el mismo tope lo impone él). Los nombres de lo
 * que YA estaba elegido vienen en la misma respuesta de la configuración (`stampEarnProducts`…): nada de pedir producto por producto
 * (eran hasta 201 lecturas al abrir). Lo recién elegido ya trae su nombre en la mano y se recuerda al elegirlo. Nunca se re-deriva de
 * la lista visible: una lista paginada ya no es el conjunto.
 */
export const PRODUCTOS_POR_PAGINA = 50

/** El nombre con que el SERVIDOR marca un id que ya no existe en el negocio: no es un nombre de verdad. */
const YA_NO_EXISTE = 'Ya no existe'

export interface FichasDelPrograma {
  productos: FichaDelPrograma[]
  categorias: FichaDelPrograma[]
}

export function useCatalogoDeSellos(venueId: string | undefined, fichas: FichasDelPrograma) {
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

  const productoPorId = useMemo(() => new Map(fichas.productos.map(f => [f.id, f])), [fichas.productos])
  const categoriaPorId = useMemo(() => new Map(fichas.categorias.map(f => [f.id, f])), [fichas.categorias])

  const recordar = useCallback((opciones: Option[]) => {
    setElegidos(previos => ({ ...previos, ...Object.fromEntries(opciones.map(o => [o.value, o.label])) }))
  }, [])

  /** El nombre de un producto, o `undefined` si no se sabe (o si ya no se vende: ahí no hay nombre que proponer). */
  const nombreDeProducto = useCallback(
    (id: string) => {
      if (elegidos[id]) return elegidos[id]
      const ficha = productoPorId.get(id)
      return ficha && !ficha.archived ? ficha.name : undefined
    },
    [elegidos, productoPorId],
  )

  /** Lo que dice la ficha de un producto: su nombre; «(archivado)» si ya no se vende; un texto neutro si el SERVIDOR no trajo nombres. */
  const etiquetaDeProducto = useCallback(
    (id: string) => {
      if (elegidos[id]) return elegidos[id]
      const ficha = productoPorId.get(id)
      // Un SERVIDOR anterior sólo manda ids: se muestra el final del id y se sigue, sin pedirlo uno por uno.
      if (!ficha) return t('card.program.productUnnamed', { id: id.slice(-5) })
      if (!ficha.archived) return ficha.name
      return ficha.name === YA_NO_EXISTE ? t('card.program.productMissing') : t('card.program.archivedName', { name: ficha.name })
    },
    [elegidos, productoPorId, t],
  )

  /** ¿Ese producto ya no se vende? Sólo para avisar: el SERVIDOR lo rechaza si se ELIGE ahora, no si se reenvía el ya guardado. */
  const productoArchivado = useCallback(
    (id: string) => !elegidos[id] && productoPorId.get(id)?.archived === true,
    [elegidos, productoPorId],
  )

  const etiquetaDeCategoria = useCallback(
    (id: string) => {
      const ficha = categoriaPorId.get(id)
      if (ficha?.archived)
        return ficha.name === YA_NO_EXISTE ? t('card.program.categoryMissing') : t('card.program.categoryGone', { name: ficha.name })
      const categoria = categorias.find(c => c.id === id)
      if (categoria) return categoria.name
      if (ficha) return ficha.name
      if (categoriasQuery.data !== undefined) return t('card.program.categoryMissing')
      return t(categoriasQuery.isError ? 'card.program.nameUnavailable' : 'card.program.nameLoading')
    },
    [categoriaPorId, categorias, categoriasQuery.data, categoriasQuery.isError, t],
  )

  /** ¿Esa categoría ya no existe? Con SERVIDOR anterior (sin fichas) se sabe por la lista, si llegó. */
  const categoriaArchivada = useCallback(
    (id: string) => {
      const ficha = categoriaPorId.get(id)
      if (ficha) return ficha.archived
      return categoriasQuery.data !== undefined && !categorias.some(c => c.id === id)
    },
    [categoriaPorId, categorias, categoriasQuery.data],
  )

  return {
    categorias,
    categoriasQuery,
    recordar,
    nombreDeProducto,
    etiquetaDeProducto,
    productoArchivado,
    etiquetaDeCategoria,
    categoriaArchivada,
  }
}

export type CatalogoDeSellos = ReturnType<typeof useCatalogoDeSellos>
