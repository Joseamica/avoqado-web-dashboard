import type { QueryClient } from '@tanstack/react-query'

import { onlineOrderingKeys } from '@/services/onlineOrdering.service'
import type { ToPayResponse } from '@/types/onlineOrdering'

/**
 * R88 · El MODO de la consulta `to-pay` (VIVO: 10 s y releer con eventos · LENTO: 120 s y sin eventos) sale ÚNICAMENTE de la última
 * respuesta buena de to-pay: `showTile` (la lectura fresca de los ajustes en el SERVIDOR; también lo enciende un apartado de tarjeta
 * por abrir, aun en «Mi equipo»), conteos > 0, una primera página con folios o guardados «Se prepara al llegar» (cuentan una cancelación
 * desde otra caja y el vencimiento). Ni los ajustes guardados en el panel ni la historia de la Bandeja deciden el modo (se quedaban
 * pegados). Sin respuesta (arranque en frío) o con la última lectura en error (aunque queden datos en caché, R90) es LENTO, con el
 * reintento normal; nunca se apaga.
 */
export const toPayModeIsLive = (d: ToPayResponse | undefined, isError = false): boolean =>
  !isError &&
  !!d &&
  (d.showTile ||
    d.counts.toPay + d.counts.toDeliver > 0 ||
    d.toPay.length > 0 ||
    d.toDeliver.length > 0 ||
    (d.counts.alLlegar ?? 0) > 0 ||
    (d.alLlegar?.length ?? 0) > 0)

/**
 * Sólo para PINTAR «Por pagar»/«Por entregar» (no decide el sondeo): `showTile` cuenta únicamente en «Nadie», porque en «Mi equipo»
 * un guardado «al llegar» (servidores que lo encienden) no debe pintar esas secciones vacías; con folios de verdad siempre se pintan.
 */
export const foliosModeIsLive = (d: ToPayResponse | undefined, isError = false): boolean =>
  !isError &&
  !!d &&
  ((d.showTile && !d.requiresAcceptance) || d.counts.toPay + d.counts.toDeliver > 0 || d.toPay.length > 0 || d.toDeliver.length > 0)

export const toPayIsLive = (queryClient: QueryClient, venueId: string): boolean =>
  toPayModeIsLive(
    queryClient.getQueryData<ToPayResponse>(onlineOrderingKeys.toPay(venueId)),
    queryClient.getQueryState(onlineOrderingKeys.toPay(venueId))?.status === 'error',
  )

/** Un evento o una acción relee `to-pay` sólo en modo vivo; en modo lento espera su repaso de 120 s. */
export const invalidateToPay = (queryClient: QueryClient, venueId: string) =>
  toPayIsLive(queryClient, venueId) ? queryClient.invalidateQueries({ queryKey: onlineOrderingKeys.toPay(venueId) }) : Promise.resolve()
