/**
 * Lo que devuelve un `onSuccess` para seguir «Guardando...» hasta releer, cuando la lectura repone los campos y borraría lo que se escriba en medio
 * (hz:3558a552:D2). Con tope: si se va la red justo ahí, la lectura se queda en pausa y el guardado, que ya terminó, no debe quedarse esperándola.
 */
export const hastaReleer = (lectura: Promise<unknown>) => Promise.race([lectura, new Promise(listo => setTimeout(listo, 5_000))])
