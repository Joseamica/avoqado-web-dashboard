// Las peticiones de dinero de un encargo salen por el guardado seguro (`/dashboard/una-vez/…`), que averigua lo que se corta. Un `timeout`, un `signal`
// o un campo `idempotencyKey` en el cuerpo las sacaría de ahí sin que nadie lo note (`api.ts`): con `api.ts` de verdad, aquí saldrían por otra dirección.
import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const salieron = vi.hoisted((): InternalAxiosRequestConfig[] => [])
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  const mandar = async (config: InternalAxiosRequestConfig) => {
    salieron.push(config)
    const headers = { 'content-type': 'application/json', 'x-envio-unico': 'sesion-a', 'x-envio-estado': 'nuevo' }
    return { status: 200, statusText: '', headers, config, data: '{"id":"w1","version":8}' }
  }
  return { ...real, default: Object.assign(real.default, { getAdapter: () => mandar }) }
})

import {
  addWorkOrderPayment,
  cancelWorkOrder,
  correctWorkOrderPayment,
  deliverWorkOrder,
  forgiveWorkOrder,
  getCashRegisters,
  getWorkOrder,
  markStillOwed,
  refundWorkOrderPayment,
  removeFromTerminal,
  sendToTerminal,
  setReceivedBefore,
  undoDelivery,
} from '../workOrder.service'

const ABONO = { moneyKey: 'k1', amount: 300, method: 'CASH' as const, cashRegister: 'PRINCIPAL', expectedRemaining: 1000, note: 'Anticipo' }
const CORRECCION = { moneyKey: 'k2', seenAmount: 1000, actualAmount: 100, dueOn: '2027-01-12' }
const REGRESO = { moneyKey: 'k3', seenRefundable: 220, amount: 220, how: 'SAME' as const, dueOn: '2027-01-12' }
const ENTREGA = { expectedVersion: 7, expectedRemaining: 700, dueOn: '2027-01-12' }

describe('el dinero de un encargo', () => {
  beforeEach(() => void (salieron.length = 0))

  it.each<[string, string, () => Promise<unknown>, object]>([
    ['post', '/payments', () => addWorkOrderPayment('v1', 'w1', ABONO), ABONO],
    ['post', '/payments/p1/correct', () => correctWorkOrderPayment('v1', 'w1', 'p1', CORRECCION), CORRECCION],
    ['post', '/payments/p1/refund', () => refundWorkOrderPayment('v1', 'w1', 'p1', REGRESO), REGRESO],
    ['post', '/refunds/r1/still-owed', () => markStillOwed('v1', 'w1', 'r1', { expectedVersion: 7 }), { expectedVersion: 7 }],
    ['post', '/deliver', () => deliverWorkOrder('v1', 'w1', ENTREGA), ENTREGA],
    ['post', '/undo-delivery', () => undoDelivery('v1', 'w1', { expectedVersion: 7 }), { expectedVersion: 7 }],
    [
      'post',
      '/forgive',
      () => forgiveWorkOrder('v1', 'w1', { expectedVersion: 7, amount: 300, reason: 'Cliente de siempre' }),
      { expectedVersion: 7, amount: 300, reason: 'Cliente de siempre' },
    ],
    [
      'post',
      '/terminal',
      () => sendToTerminal('v1', 'w1', { expectedVersion: 7, expectedRemaining: 700 }),
      { expectedVersion: 7, expectedRemaining: 700 },
    ],
    ['put', '/received-before', () => setReceivedBefore('v1', 'w1', { expectedVersion: 7, amount: 0 }), { expectedVersion: 7, amount: 0 }],
    [
      'post',
      '/cancel',
      () => cancelWorkOrder('v1', 'w1', { expectedVersion: 7, reason: 'Ya no lo quiso', keep: 200 }),
      { expectedVersion: 7, reason: 'Ya no lo quiso', keep: 200 },
    ],
  ])('🔴 %s %s: una petición, con su cuerpo exacto y por el guardado seguro', async (metodo, ruta, mandar, cuerpo) => {
    await getWorkOrder('v1', 'w1') // de aquí sabe el panel que este SERVIDOR lo ofrece
    salieron.length = 0
    expect(await mandar()).toEqual({ id: 'w1', version: 8 })
    expect(salieron).toHaveLength(1)
    const [{ url, method, data, headers }] = salieron
    expect([method, new URL(url!, 'http://x').pathname]).toEqual([metodo, `/api/v1/dashboard/una-vez/venues/v1/work-orders/w1${ruta}`])
    expect(JSON.parse(data)).toEqual(cuerpo)
    expect(AxiosHeaders.from(headers).get('Idempotency-Key')).toMatch(/^envio_/)
  })

  it('🔴 quitar de la terminal no lleva nada que comprobar: va directo, con plazo, y se puede repetir', async () => {
    await getWorkOrder('v1', 'w1')
    salieron.length = 0
    await removeFromTerminal('v1', 'w1')
    expect(salieron).toHaveLength(1)
    expect(new URL(salieron[0].url!, 'http://x').pathname).toBe('/api/v1/dashboard/venues/v1/work-orders/w1/terminal/remove')
    expect(JSON.parse(salieron[0].data)).toEqual({})
    expect(salieron[0]).toMatchObject({ method: 'post', repetible: true, timeout: 30_000 })
  })

  it('las cajas abiertas se leen con el plazo que diga quien las pide', async () => {
    await getCashRegisters('v1', { timeout: 30_000 })
    expect(new URL(salieron[0].url!, 'http://x').pathname).toBe('/api/v1/dashboard/venues/v1/work-orders/cash-registers')
    expect(salieron[0].timeout).toBe(30_000)
  })
})
