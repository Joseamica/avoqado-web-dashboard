import type {
  InterVenueTransferDetail,
  InterVenueTransferItem,
  InterVenueTransferVarianceReason,
} from '@/services/interVenueTransfer.service'

/**
 * Lo que queda por recibir o por cerrar de cada insumo de un traslado.
 * El SERVIDOR guarda las cantidades con 3 decimales; restarlas con Number() deja residuos como 0.4 − 0.1 − 0.3 = 5.5e-17,
 * que el panel leía como «falta algo» y enseñaba «Recibir» sin nada por recibir (hz:b36914c8:D2). Se redondea a 3, como
 * `pendienteDeRecibir` de ANDROID.
 */
const a3 = (n: number) => Math.max(0, Math.round(n * 1000) / 1000)

export function pendingReceipt(item: InterVenueTransferItem): number {
  return a3(Number(item.quantityDispatched) - Number(item.quantityReceived))
}

function priorVariance(transfer: InterVenueTransferDetail, itemId: string, notDispatched: boolean): number {
  return transfer.varianceResolutions.reduce(
    (total, resolution) =>
      total +
      resolution.lines
        .filter(line => line.itemId === itemId && (line.reason === 'NOT_DISPATCHED') === notDispatched)
        .reduce((lineTotal, line) => lineTotal + Number(line.quantity), 0),
    0,
  )
}

export function varianceAvailable(
  transfer: InterVenueTransferDetail,
  item: InterVenueTransferItem,
  reason: InterVenueTransferVarianceReason,
): number {
  if (reason === 'NOT_DISPATCHED') {
    return a3(Number(item.quantityRequested) - Number(item.quantityDispatched) - priorVariance(transfer, item.id, true))
  }
  return a3(pendingReceipt(item) - priorVariance(transfer, item.id, false))
}

export function receiptAvailable(transfer: InterVenueTransferDetail, item: InterVenueTransferItem): number {
  return a3(pendingReceipt(item) - priorVariance(transfer, item.id, false))
}
