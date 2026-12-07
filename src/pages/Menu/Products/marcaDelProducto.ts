/**
 * «Marca» de un producto (hz:5fad4f26:D18), sólo para reportes («Ventas por artículo → Mostrar por: Marca»). Puro: sin React ni red.
 *
 * Misma regla que las áreas de reportes (`../Categories/areaDeReportes.ts`): dos marcas son la MISMA si coinciden sin mayúsculas, sin
 * acentos y sin espacios de sobra. El servidor la aplica al guardar (`avoqado-server/src/services/menus/marcaDelProducto.ts`) y al
 * agrupar el reporte; aquí sólo se le evita el tropiezo al dueño: si escribe «sabritas» y ya existe «Sabritas», se le ofrece ésa.
 */
import { claveDeNombre, filtrarAreas, limpiarArea } from '../Categories/areaDeReportes'

/** Llave de caché de las marcas del negocio (selector de la ficha): la invalidan los guardados del producto. */
export const marcasKey = (venueId: string | null | undefined) => ['product-brands', venueId] as const

/** Tope del nombre de una marca (el mismo del servidor). */
export const MARCA_MAX = 60

/** La marca tal como se guarda: sin espacios de sobra. Vacía, `null` o sin valor = sin marca. */
export const limpiarMarca = limpiarArea

/** La marca que ya existe y es la misma que `pedida` (como está escrita), o `null` si no hay ninguna equivalente. */
export function marcaEquivalente(pedida: string | null | undefined, existentes: readonly string[]): string | null {
  const limpia = limpiarMarca(pedida)
  if (limpia === null) return null
  const clave = claveDeNombre(limpia)
  return existentes.find(e => claveDeNombre(e) === clave) ?? null
}

/** Las marcas que coinciden con lo que el dueño va escribiendo (sin mayúsculas ni acentos). Sin texto, todas. */
export const filtrarMarcas = filtrarAreas

/** Las marcas del negocio más la del producto abierto (si aún no está en la lista), sin repetir y en orden alfabético. */
export function marcasParaElegir(delNegocio: readonly string[] | null | undefined, actual: string | null | undefined): string[] {
  const porClave = new Map<string, string>()
  for (const m of [...(delNegocio ?? []), actual]) {
    const marca = limpiarMarca(m)
    if (marca !== null && !porClave.has(claveDeNombre(marca))) porClave.set(claveDeNombre(marca), marca)
  }
  return [...porClave.values()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
}
