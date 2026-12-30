import { useIsFetching, type QueryKey } from '@tanstack/react-query'

/**
 * ¿Se está releyendo algo que un guardado dejó viejo? Va en el `guarda` de una ventana que repone sus campos con esa lectura (hz:3558a552:D2): si el
 * guardado terminó con la ventana cerrada, o se salió de la sección, al reabrirla nadie recuerda el guardado y lo escrito se borraba al llegar la
 * lectura. Las lecturas de siempre (abrir, volver a la pestaña) no cuentan.
 */
export const useReleyendo = (queryKey: QueryKey) => useIsFetching({ queryKey, exact: true, predicate: q => q.state.isInvalidated }) > 0
