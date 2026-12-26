import { useEffect } from 'react'

/**
 * Una lista por páginas se pide por posición: si entra o sale un renglón entre una página y la siguiente, uno se repite o falta. El
 * total de cada página lo delata, y se relee todo lo cargado.
 */
export function useReleerSiSeCorrio(paginas: Array<{ meta?: { total?: number } }> | undefined, refetch: () => unknown) {
  useEffect(() => {
    if (new Set(paginas?.map(p => p.meta?.total)).size > 1) void refetch()
  }, [paginas, refetch])
}
