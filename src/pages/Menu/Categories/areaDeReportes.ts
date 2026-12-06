/**
 * «Área» de una categoría, sólo para reportes (hz:5fad4f26:D1, founder 1-dic-2026). Puro: sin React ni red.
 *
 * Una etiqueta opcional que junta varias categorías en un total del reporte «Ventas por categoría» («Panadería» = tres
 * categorías). No hay catálogo: las áreas de un negocio son las que traen sus categorías. Para que no convivan «Panaderia» y
 * «Panadería», dos nombres son la MISMA área si coinciden sin mayúsculas, sin acentos y sin espacios de sobra. El servidor aplica
 * la misma regla al guardar (`avoqado-server/src/services/menus/areaDeReportes.ts`): aquí sólo se le evita el tropiezo al dueño.
 */

/** Tope del nombre de un área (el mismo del servidor). */
export const AREA_MAX = 40

/** Los signos que NFD separa de su letra (acentos, diéresis, la tilde de la ñ): U+0300 a U+036F. */
const SIGNOS_COMBINADOS = /[\u0300-\u036f]/g

/** Con qué se compara un nombre: sin mayúsculas, sin acentos y con un solo espacio entre palabras. */
export function claveDeNombre(nombre: string): string {
  return nombre.normalize('NFD').replace(SIGNOS_COMBINADOS, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** El área tal como se guarda: sin espacios de sobra. Vacía, `null` o sin valor = sin área. */
export function limpiarArea(valor: string | null | undefined): string | null {
  if (typeof valor !== 'string') return null
  const limpia = valor.replace(/\s+/g, ' ').trim()
  return limpia === '' ? null : limpia
}

/** El área que ya existe y es la misma que `pedida` (como está escrita), o `null` si no hay ninguna equivalente. */
export function areaEquivalente(pedida: string | null | undefined, existentes: readonly string[]): string | null {
  const limpia = limpiarArea(pedida)
  if (limpia === null) return null
  const clave = claveDeNombre(limpia)
  return existentes.find(e => claveDeNombre(e) === clave) ?? null
}

/** Lo que queda elegido cuando el dueño escribe `pedida`: la equivalente que ya existe o, si no hay, la suya ya limpia. */
export function areaElegida(pedida: string | null | undefined, existentes: readonly string[]): string | null {
  return areaEquivalente(pedida, existentes) ?? limpiarArea(pedida)
}

interface CategoriaConArea {
  reportArea?: string | null
  children?: CategoriaConArea[] | null
}

/**
 * Las áreas que ya usa el negocio, sin repetir y en orden alfabético. Recorre también las subcategorías (la lista del servidor
 * trae las raíces con sus hijas adentro). `ademas` = las que la lista no trae: la de la ficha abierta y las que manda el servidor
 * con la ficha (las de categorías eliminadas, que siguen en el reporte y que el guardado reusa).
 */
export function areasDeLasCategorias(
  categorias: readonly CategoriaConArea[] | null | undefined,
  ...ademas: Array<string | null | undefined>
): string[] {
  const porClave = new Map<string, string>()
  const anotar = (valor: string | null | undefined) => {
    const area = limpiarArea(valor)
    if (area !== null && !porClave.has(claveDeNombre(area))) porClave.set(claveDeNombre(area), area)
  }
  const recorrer = (lista: readonly CategoriaConArea[] | null | undefined) => {
    for (const c of lista ?? []) {
      anotar(c.reportArea)
      recorrer(c.children)
    }
  }
  recorrer(categorias)
  ademas.forEach(anotar)
  return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
}

/** Las áreas que coinciden con lo que el dueño va escribiendo (sin mayúsculas ni acentos). Sin texto, todas. */
export function filtrarAreas(areas: readonly string[], busqueda: string): string[] {
  const clave = claveDeNombre(busqueda)
  return clave === '' ? [...areas] : areas.filter(a => claveDeNombre(a).includes(clave))
}
