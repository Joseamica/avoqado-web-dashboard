import type {
  InterVenueTransferDetail,
  InterVenueTransferItem,
  InterVenueTransferVarianceReason,
} from '@/services/interVenueTransfer.service'

/**
 * Lo que queda por recibir o por cerrar de cada insumo de un traslado.
 * El SERVIDOR guarda las cantidades con 3 decimales; restarlas con Number() dejaba residuos como 0.4 − 0.1 − 0.3 = 5.5e-17,
 * que el panel leía como «falta algo» y enseñaba «Recibir» sin nada por recibir (hz:b36914c8:D2). Se cuenta en milésimas
 * enteras (como `pendienteDeRecibir` de ANDROID, con escala 3), así ni un historial largo acumula error.
 */
const mil = (cantidad: string) => Math.round(Number(cantidad) * 1000)
const saldo = (milesimas: number) => Math.max(0, milesimas) / 1000

function pendingMil(item: InterVenueTransferItem): number {
  return Math.max(0, mil(item.quantityDispatched) - mil(item.quantityReceived))
}

function priorVarianceMil(transfer: InterVenueTransferDetail, itemId: string, notDispatched: boolean): number {
  return transfer.varianceResolutions.reduce(
    (total, resolution) =>
      total +
      resolution.lines
        .filter(line => line.itemId === itemId && (line.reason === 'NOT_DISPATCHED') === notDispatched)
        .reduce((lineTotal, line) => lineTotal + mil(line.quantity), 0),
    0,
  )
}

export function pendingReceipt(item: InterVenueTransferItem): number {
  return saldo(pendingMil(item))
}

export function varianceAvailable(
  transfer: InterVenueTransferDetail,
  item: InterVenueTransferItem,
  reason: InterVenueTransferVarianceReason,
): number {
  if (reason === 'NOT_DISPATCHED') {
    return saldo(mil(item.quantityRequested) - mil(item.quantityDispatched) - priorVarianceMil(transfer, item.id, true))
  }
  return receiptAvailable(transfer, item)
}

export function receiptAvailable(transfer: InterVenueTransferDetail, item: InterVenueTransferItem): number {
  return saldo(pendingMil(item) - priorVarianceMil(transfer, item.id, false))
}
