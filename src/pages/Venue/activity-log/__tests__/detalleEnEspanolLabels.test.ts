import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'

type Bitacora = { activityLog: { detailKeys: Record<string, string> } }

// hz:bbceb700:D8 — datos que el SERVIDOR ya escribía y el detalle de la Bitácora enseñaba con el nombre del campo en inglés.
const CAMPOS = `
newOrderNumber newOrderId differenceAmount terminal channel saleShiftId ordersCleared number originalPaymentId
originalMethod refundMethod refundedItemCount orderItemId itemIds cortesiaReason lineSubtotalGivenAway manual
performedBy sweep effects stage issues script campo field ticketId ticketIds errorCode fulfillmentAreaId expiresAt
expiraAt startingCash startingAmount startTime openedAt openedAtDelAparato closedAtLocal ajusteDeReloj desfaseMs
deviceName isIntegratedPOS openingDisposition sessionId cashDrawerSessionId shiftId operationId expectedCash
expectedAmount expectedSource countedCash actualAmount endingCash cashDifference overShort sinConteo totalSales
totalTips action outcome closedById declaredStaffId declaredStaffIdVerified isOfflineReplay note requestId amountCents
tipCents totalCents attemptId priorStatus priorFailureCode noChargeCause noResponseAt historico evidence deliveries
acknowledgedAt executionVersion socketId resolutionId sessionStaffId sinSolicitud by by_TerminalAttemptResolution by_TerminalPaymentRequest type defaultRate niveles tables
areas elements comandas kdsOrderId desdeTerminar liberadoDesdeLaCocina HELD PENDING PREPARING READY DELIVERED CANCELLED
productName producto sku skus codigo foto category categoria precio valor variants variantCount members grupo opciones
fudo_id fudo_grupo autoriza created skipped failed ivaTratamiento inventoryMethod rawMaterialId rawMaterialCount itemId
itemName itemType itemCount unit declared deducted unrecorded reasonCode costImpact costState quantitySold portionsSold
previousStock newStock delta adjustments adjustmentsCount batchNumber costPerUnit oldCostPerUnit newCostPerUnit oldCost
newCost costChanged unitChanged ivaCompra ivaCompraChanged stockCostCorrection ingredient ingredients recipes
recipesAffected trigger costPerServing costPerServingRemoved oldQuantity newQuantity oldUnit newUnit oldCostPerServing
newCostPerServing terminalSerialNumber allDevices sesionSaliente staffSaliente email grantedStaffId viaPin orgId
venuesUpdated roles totalFilas permissionCount denied aparatoId marca modelo versionApp assignedMerchantIds
updatedFields commandId procedencia cashRegisterId sinCaja showTipScreen showReviewScreen clockInTime clockOutTime
totalHours personaStaffId disparador salidaReal horasAntes horasDespues validacionAnterior cierreAutomatico llaveSalida
origenHora salidaOlvidadaCorte published cleared cells weekdays assignedStaffId confirmationCode actor origin
cancelledAt creditsRefunded estimateNumber minutes paused pausedUntil changed patch updatedAt enabled active maxAmount
minAmount suggestedAmounts topePorOperacion termsVersion validityMonths llavesConfiguradas compradoEl venceEl quedan
 ilimitado desdeLaPrimera avisosAceptados points newBalance stampCardId completed rewardLabel
corregidoAMano decision stamped otorgo otorgoSello otorgoPuntos ligaNueva minutosDesdeElCobro quedaId seVan movidos rfc
lines sector uuid accessKey flow destination capturedAt captureDeviceId captureSeq rejectionReasons reviewNotes
promoterId importBatch rowIndex viaExcepcionEfectivoManual isPortabilidad portedNumber iccid storeName saleStatus
sellerStaffId serialNumber fromState toState fromStaffId toStaffId documentKey mcpClientId mcpClientName isDefault
isPacking sendsComanda printerId before after manualAdjustment
`
  .trim()
  .split(/\s+/)

describe('bitácora: el detalle se lee en los dos idiomas', () => {
  const texto = (bundle: unknown, c: string) => (bundle as Bitacora).activityLog.detailKeys[c]

  it('cada dato tiene etiqueta en español y en inglés', () => {
    expect(CAMPOS.filter(c => !texto(es, c)?.trim() || !texto(en, c)?.trim())).toEqual([])
  })

  it('en español no es el nombre del campo', () => {
    // La comparación es exacta: sin etiqueta, la pantalla pinta la llave tal cual («comandas», «rfc»).
    expect(CAMPOS.filter(c => texto(es, c) === c)).toEqual([])
  })
})
