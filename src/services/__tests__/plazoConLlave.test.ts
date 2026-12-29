import type { InternalAxiosRequestConfig } from 'axios'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import api from '@/api'
import { commissionService } from '../commission.service'
import { devolverPaquete, registrarDevolucionPorFuera, retirarPaquete } from '../creditPackFolio.service'
import { interVenueTransferService } from '../interVenueTransfer.service'
import { manualPaymentService } from '../manualPayment.service'
import { staffPayService } from '../staffPay.service'
import { teamService } from '../team.service'

/**
 * hz:fefe1a4f:D4: la ventana que guarda no se deja cerrar. Lo que lleva su propia llave no pasa por el guardado seguro del panel, así que
 * necesita su plazo: sin él, una conexión abierta que nunca contesta dejaba a la persona viendo «Guardando…» para siempre.
 */
const salio: InternalAxiosRequestConfig[] = []
const deFabrica = api.defaults.adapter
beforeEach(() => {
  salio.length = 0
  api.defaults.adapter = async config => {
    salio.push(config)
    return { data: {}, status: 200, statusText: 'OK', headers: {}, config }
  }
})
afterAll(() => {
  api.defaults.adapter = deFabrica
})

const vio = { expectedVersion: 1 }
describe('lo que lleva su llave se rinde y la pantalla dice que no se supo', () => {
  it.each<[string, () => Promise<unknown>, number]>([
    ['pago manual', () => manualPaymentService.create('v', { idempotencyKey: 'k', amount: '1', method: 'CASH', source: 'OTHER' }), 45_000],
    ['esquema de comisión', () => commissionService.createConfig('v', {} as never, 'k'), 45_000],
    ['meta de comisión', () => commissionService.createSalesGoal('v', {} as never, 'k'), 45_000],
    [
      'ajuste de una clase',
      () =>
        staffPayService.adjustClass('v', 'c', {
          payCountOverride: 7,
          payAmountOverride: null,
          payExcluded: false,
          reason: 'r',
          clientKey: 'k',
        }),
      45_000,
    ],
    ['ajuste al personal', () => staffPayService.addAdjustment('v', { clientKey: 'k' } as never), 45_000],
    // Su transacción en el SERVIDOR puede tardar 120 s: rendirse antes diría «no se cerró» de un cierre que sigue en curso.
    [
      'cerrar el periodo',
      () => staffPayService.close('v', { fecha: '2026-09-01', huellaEsperada: 'h', confirmarHuerfanas: false }),
      125_000,
    ],
    ['devolver un paquete', () => devolverPaquete('v', 'o', 'i', { idempotencyKey: 'k' } as never), 45_000],
    ['anotar una devolución por fuera', () => registrarDevolucionPorFuera('v', 'o', { idempotencyKey: 'k' } as never), 45_000],
    ['retirar un paquete', () => retirarPaquete('v', 'o', 'i', { idempotencyKey: 'k' } as never), 45_000],
    ['despachar un traslado', () => interVenueTransferService.dispatch('v', 't', [], 'k', vio), 45_000],
    ['buscar la invitación pendiente', () => teamService.getPendingInvitations('v'), 15_000],
  ])('%s', async (_que, mandar, plazo) => {
    await mandar()
    expect(salio).toHaveLength(1)
    expect(salio[0].timeout).toBe(plazo)
  })

  it('sin llave no lleva plazo: de eso se encarga el guardado seguro, que no toca lo que ya trae el suyo', async () => {
    await staffPayService.adjustClass('v', 'c', { payCountOverride: 7, payAmountOverride: null, payExcluded: false, reason: 'r' })
    await commissionService.createConfig('v', {} as never)
    expect(salio.map(c => c.timeout || 0)).toEqual([0, 0])
  })
})
