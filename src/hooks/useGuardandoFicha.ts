import { hashKey, useIsFetching, useIsMutating, type QueryKey } from '@tanstack/react-query'

/**
 * ¿Se está guardando esta ficha, o releyendo lo que se acaba de guardar? Para una ventana que no se cierra al guardar y repone sus campos con esa lectura:
 * lo que se escriba antes de que llegue se borra (hz:3558a552:D2). El guardado lleva `mutationKey: ficha`, la misma llave de su lectura; así lo sabe
 * también la ventana que se cerró, o de la que se salió, y se vuelve a abrir. Las lecturas de siempre, y las que fallaron, no cuentan.
 */
export function useGuardandoFicha(ficha: QueryKey, otraLectura = ficha) {
  const guardando = useIsMutating({ mutationKey: ficha, exact: true })
  const releyendo = useIsFetching({
    predicate: ({ queryHash, state }) =>
      state.isInvalidated && state.status !== 'error' && [ficha, otraLectura].some(k => hashKey(k) === queryHash),
  })
  return guardando + releyendo > 0
}
