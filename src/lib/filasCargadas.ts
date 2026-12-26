/** Las filas de todas las páginas cargadas, cada una una vez: si entra un cobro entre una página y la siguiente, el último de la primera vuelve a venir. */
export function filasCargadas<T extends { id: string }>(paginas?: Array<{ data?: T[] | null }>): T[] {
  return [...new Map((paginas ?? []).flatMap(p => p.data ?? []).map(f => [f.id, f])).values()]
}
