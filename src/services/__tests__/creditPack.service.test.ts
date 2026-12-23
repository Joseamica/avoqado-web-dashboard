import { beforeEach, describe, expect, it, vi } from 'vitest'

// El SERVIDOR manda los Decimal de Prisma como TEXTO («1450»). Si el formulario de editar los recibe así, los devuelve
// así al guardar y la validación del servidor (`price: z.number()`) contesta «Se esperaba un número y llegó texto»
// (Mindform BSF, 22-nov-2026). El servicio es la única puerta por la que entran los paquetes al panel.
const mockGet = vi.fn()
const mockPost = vi.fn()
vi.mock('@/api', () => ({
  default: { get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args) },
}))

import { sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { creditPackService } from '@/services/creditPack.service'

const paqueteDelServidor = {
  id: 'cp1',
  name: '5',
  price: '1450',
  currency: 'MXN',
  validityDays: 15,
  maxPerCustomer: null,
  items: [{ id: 'i1', productId: 'p1', quantity: 4, product: { id: 'p1', name: '5 Sesiones', type: 'SERVICE', price: '290.5' } }],
}

describe('creditPackService: el precio llega como número', () => {
  beforeEach(() => mockGet.mockReset())

  it('getCreditPack convierte el precio del paquete y el de sus productos a número', async () => {
    mockGet.mockResolvedValue({ data: paqueteDelServidor })
    const pack = await creditPackService.getCreditPack('v1', 'cp1')
    expect(pack.price).toBe(1450)
    expect(pack.items[0].product.price).toBe(290.5)
  })

  it('getCreditPacks convierte el precio de cada paquete', async () => {
    mockGet.mockResolvedValue({ data: [paqueteDelServidor, { ...paqueteDelServidor, id: 'cp2', price: 99 }] })
    const packs = await creditPackService.getCreditPacks('v1')
    expect(packs.map(p => p.price)).toEqual([1450, 99])
  })

  it('no inventa campos ni toca el resto del paquete', async () => {
    mockGet.mockResolvedValue({ data: paqueteDelServidor })
    const pack = await creditPackService.getCreditPack('v1', 'cp1')
    expect(pack.validityDays).toBe(15)
    expect(pack.maxPerCustomer).toBeNull()
    expect(pack.items[0].quantity).toBe(4)
  })
})

// hz:cf6cbc51:D5: un renglón para varias clases. Al leer llegan `alsoProductIds` y `covers`; al guardar, `alsoProductIds` va aunque sea `[]`.
it('los renglones de varias clases pasan tal cual, al leer y al guardar', async () => {
  const [hatha] = paqueteDelServidor.items
  const compartido = { ...hatha, alsoProductIds: ['p2'], covers: [{ id: 'p1', name: 'Hatha', type: 'CLASS' }, { id: 'p2', name: 'Yin', type: 'CLASS' }] }
  mockGet.mockResolvedValue({ data: { ...paqueteDelServidor, items: [compartido, hatha] } })
  const { items } = await creditPackService.getCreditPack('v1', 'cp1')
  const conPrecio = { product: { ...hatha.product, price: 290.5 } }
  expect(items).toEqual([{ ...compartido, ...conPrecio }, { ...hatha, ...conPrecio }])

  mockPost.mockResolvedValue({ data: { id: 'cp1' } })
  const nuevo = {
    name: '8 CLASES',
    price: 1000,
    items: [
      { productId: 'p1', alsoProductIds: ['p2'], quantity: 8, unlimited: false },
      { productId: 'p3', alsoProductIds: [], quantity: 1, unlimited: false },
    ],
  }
  await creditPackService.createCreditPack('v1', nuevo)
  expect(mockPost.mock.calls).toEqual([['/api/v1/dashboard/venues/v1/credit-packs', nuevo]])
})

// hz:16b4e757:D3: sin la llave, el SERVIDOR descuenta en cada envío; sin plazo, la ventana giraba sin fin con el SERVIDOR colgado.
it('«Redimir» y «Ajustar» mandan su Idempotency-Key, lo último que enseñaron y un plazo', async () => {
  mockPost.mockResolvedValue({ data: { id: 'mov-1' } })
  await creditPackService.redeemItem('v1', 'b1', { quantity: 1, lastSeenTransactionId: null }, 'llave-1')
  await creditPackService.adjustBalance('v1', 'b1', { quantity: 2, reason: 'Cortesía', lastSeenTransactionId: 't1' }, 'llave-2')
  const base = '/api/v1/dashboard/venues/v1/credit-packs/balances/b1'
  const con = (llave: string) => ({ headers: { 'Idempotency-Key': llave }, signal: expect.any(AbortSignal) })
  expect(mockPost.mock.calls).toEqual([
    [`${base}/redeem`, { quantity: 1, lastSeenTransactionId: null }, con('llave-1')],
    [`${base}/adjust`, { quantity: 2, reason: 'Cortesía', lastSeenTransactionId: 't1' }, con('llave-2')],
  ])
})

// Codex código r10: la página de un intermediario con 200 decía «Crédito redimido exitosamente» sin que se moviera nada.
it.each(['<html>Acepta los términos del WiFi</html>', '', {}, null])('un 200 que no trae el movimiento (%j) no es un «sí»: queda en duda', async cuerpo => {
  mockPost.mockResolvedValue({ data: cuerpo })
  const rechazos = await Promise.all([
    creditPackService.redeemItem('v1', 'b1', { quantity: 1, lastSeenTransactionId: null }, 'llave-1').catch(e => e),
    creditPackService.adjustBalance('v1', 'b1', { quantity: 2, reason: 'Cortesía', lastSeenTransactionId: null }, 'llave-2').catch(e => e),
  ])
  expect(rechazos.map(e => e instanceof Error && sinRespuestaClara(e))).toEqual([true, true])
})
