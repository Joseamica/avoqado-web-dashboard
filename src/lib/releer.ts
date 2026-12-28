/**
 * Quien acaba de guardar espera a que se vuelva a leer lo que cambió: si la persona reabre la ficha con los datos de antes y guarda, deshace lo que
 * acababa de hacer. Y como mientras tanto la ventana no se deja cerrar, nunca espera más de 10 s: con la red caída la lectura no contesta hasta que
 * vuelva (hz:fefe1a4f:D4). `undefined`: se acabó la espera; la lectura sigue por su cuenta.
 */
export const releer = <T,>(lectura: Promise<T>): Promise<T | undefined> =>
  Promise.race([lectura, new Promise<undefined>(listo => setTimeout(listo, 10_000))])
