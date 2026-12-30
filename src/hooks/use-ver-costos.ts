import { useAccess } from './use-access'

/**
 * ¿Esta persona ve costos, márgenes y precios de compra en esta sucursal? (hz:e255fb63:D1) Sin la casilla el SERVIDOR los manda en `null`: la
 * pantalla no pinta la columna, la tarjeta ni el campo; nunca «$0.00», «0 %» ni «100 %». Un SERVIDOR que no lo sabe no manda la marca.
 * Mientras llegan los permisos no se pinta, como los botones con `can()`: con la red lenta salía «$0.00» unos segundos.
 */
export function useVerCostos(): boolean {
  const { access, isLoading } = useAccess()
  return !isLoading && !access?.costosOcultos
}
