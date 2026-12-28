import type { InvalidateQueryFilters, QueryClient } from '@tanstack/react-query'

type Lecturas = Pick<InvalidateQueryFilters, 'queryKey' | 'predicate'>

/** Espera 10 s como mucho. `undefined`: se acabó la espera; la lectura sigue por su cuenta. */
export const conTope = <T,>(lectura: Promise<T>): Promise<T | undefined> =>
  Promise.race([lectura, new Promise<undefined>(listo => setTimeout(listo, 10_000))])

/**
 * Lo que está en pantalla, ya se sabe viejo y no se ha podido releer, se quita: queda «Cargando…» o su aviso de carga. Con lo viejo a la vista, reabrir
 * y guardar deshacía lo recién guardado, y lo que se empezaba a escribir se perdía al llegar lo nuevo (hz:fefe1a4f:D4).
 */
export function olvidarLoViejo(qc: QueryClient, ...cuales: Lecturas[]) {
  const viejas = new Set(
    cuales
      .flatMap(c => qc.getQueryCache().findAll({ ...c, type: 'active' }))
      .filter(q => q.state.isInvalidated && q.state.data !== undefined),
  )
  void qc.resetQueries({ predicate: q => viejas.has(q) })
}

/**
 * Vuelve a leer sin quitar nada: el guardado falló y la ventana sigue abierta con lo escrito, o es un interruptor suelto y la persona ya puede estar
 * escribiendo en otra ventana. Quitar lo de atrás se la llevaría.
 */
export const releerSinQuitar = (qc: QueryClient, ...cuales: Lecturas[]) => conTope(Promise.all(cuales.map(c => qc.invalidateQueries(c))))

/**
 * Quedó guardado, desde una ventana con `NoCerrarMientras`: espera a que se vuelva a leer lo que cambió, y lo que no llegó a tiempo se quita de la
 * pantalla. Nunca espera sin tope: mientras tanto la ventana no se deja cerrar.
 */
export async function releer(qc: QueryClient, ...cuales: Lecturas[]) {
  await releerSinQuitar(qc, ...cuales)
  olvidarLoViejo(qc, ...cuales)
}
