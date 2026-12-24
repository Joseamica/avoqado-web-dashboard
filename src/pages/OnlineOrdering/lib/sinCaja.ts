import type { OnlineOrderingSettings } from '@/types/onlineOrdering'

/**
 * hz:be9ff982:D1 · Sin caja conectada (tienda OFFLINE), qué se dice si de todos modos recibe pedidos por «Recibir pedidos aunque no haya
 * nadie en caja»; `null` si no los recibe (los textos de siempre). Sale de lo guardado y de lo que mide el SERVIDOR: que haya una caja
 * que los pueda recibir y que la tarjeta se ofrezca ahora (sólo así se cobra al pedir).
 */
export const textoSinCaja = (a: OnlineOrderingSettings) =>
  a.requiresAcceptance === false && a.prepareOnArrival && !a.alLlegarBloqueo
    ? a.cardLlegada?.offeredNow
      ? 'settings.status.sinCajaConTarjeta'
      : 'settings.status.sinCaja'
    : null
