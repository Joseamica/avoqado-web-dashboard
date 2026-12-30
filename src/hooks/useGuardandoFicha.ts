import { hashKey, useIsFetching, useIsMutating, type QueryKey } from '@tanstack/react-query'

/**
 * ¿Se está guardando una ficha de éstas, o releyendo algo que un guardado dejó viejo? Para una ventana que no se cierra al guardar y repone sus campos con
 * esa lectura: lo que se escriba antes de que llegue se borra (hz:3558a552:D2). El guardado lleva `mutationKey: ficha`, la misma llave de su lectura; así
 * lo sabe también la ventana que se cerró, o de la que se salió, y se vuelve a abrir. Sin excepciones a propósito: el guardado de OTRO grupo también trae
 * lecturas que reponen éste, y una lectura que falló puede ser la de un guardado.
 */
export function useGuardandoFicha(ficha: QueryKey, otraLectura = ficha) {
  const guardando = useIsMutating({ mutationKey: ficha.slice(0, 1) })
  const releyendo = useIsFetching({
    predicate: ({ queryHash, state }) => state.isInvalidated && [ficha, otraLectura].some(k => hashKey(k) === queryHash),
  })
  return guardando + releyendo > 0
}
