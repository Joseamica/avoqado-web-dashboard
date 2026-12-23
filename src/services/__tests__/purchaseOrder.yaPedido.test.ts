/**
 * D54 (hz:77bc0e80:D54, Codex r2 #2, #3 y #7): la petición del aviso «Ya pedido», con el servicio y el cliente HTTP de verdad
 * (adaptador falso). Es opcional y de fondo: lleva plazo propio y la marca que evita el salto a iniciar sesión.
 */
import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, it } from 'vitest'
import api from '@/api'
import { purchaseOrderService } from '@/services/purchaseOrder.service'

const adaptadorOriginal = api.defaults.adapter
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
})

it('🔴 sale a la ruta del aviso (un solo /api/v1), de fondo, con plazo y los ids separados por coma', async () => {
  let vista: InternalAxiosRequestConfig | undefined
  api.defaults.adapter = async config => {
    vista = config
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { success: true, data: [{ rawMaterialId: 'a', totalDeOrdenes: 0, ordenes: [] }] },
    }
  }

  const datos = await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a', 'b'], productIds: [], excludeOrderId: 'po1' })

  expect(datos).toEqual([{ rawMaterialId: 'a', totalDeOrdenes: 0, ordenes: [] }])
  expect(vista?.url).toBe('/api/v1/dashboard/venues/v1/inventory/purchase-orders/on-order')
  expect(vista?.params).toEqual({ rawMaterialIds: 'a,b', productIds: undefined, excludeOrderId: 'po1' })
  expect(vista?.deFondo).toBe(true)
  expect(vista?.timeout).toBeGreaterThan(0)
  expect(vista?.timeout).toBeLessThanOrEqual(10_000)
})

it('🔴 un 200 con otro cuerpo (la página de un portal, un proxy) es una lectura fallida, no un aviso roto (Codex r3 #8)', async () => {
  api.defaults.adapter = async config => ({
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    data: '<html>Inicia sesión en el WiFi</html>',
  })

  await expect(purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a'] })).rejects.toThrow()
})

it('un artículo sin su lista de órdenes no llega a la pantalla', async () => {
  const bueno = { rawMaterialId: 'a', productId: null, totalDeOrdenes: 1, ordenes: [] }
  api.defaults.adapter = async config => ({
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    data: { success: true, data: [null, { rawMaterialId: 'b' }, bueno] },
  })

  expect(await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a', 'b'] })).toEqual([bueno])
})

it('un artículo con una orden mal formada (nula o sin folio) tampoco llega a la pantalla (Codex r4 #4)', async () => {
  const orden = { id: 'o1', orderNumber: 'OC-1', status: 'SENT', pendiente: 2, unit: 'KILOGRAM', presentationName: null }
  const bueno = { rawMaterialId: 'a', productId: null, totalDeOrdenes: 1, ordenes: [orden] }
  api.defaults.adapter = async config => ({
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    data: {
      success: true,
      data: [{ rawMaterialId: 'b', ordenes: [null] }, { rawMaterialId: 'c', ordenes: [{ id: 'o2' }] }, bueno],
    },
  })

  expect(await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a', 'b', 'c'] })).toEqual([bueno])
})

it('🔴 una orden con la cantidad, la unidad o el estado de otro tipo tampoco llega a pintarse (Codex r5 #4)', async () => {
  const orden = { id: 'o1', orderNumber: 'OC-1', status: 'SENT', pendiente: 2, unit: 'KILOGRAM', presentationName: null }
  const bueno = { rawMaterialId: 'a', productId: null, totalDeOrdenes: 1, ordenes: [orden] }
  const malas = [
    { ...orden, pendiente: { valor: 2 } },
    { ...orden, pendiente: '2' },
    { ...orden, pendiente: null },
    { ...orden, unit: 7 },
    { ...orden, status: null },
    { ...orden, presentationName: { nombre: 'Caja' } },
  ]
  api.defaults.adapter = async config => ({
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    data: {
      success: true,
      data: [...malas.map((o, k) => ({ rawMaterialId: `m${k}`, productId: null, totalDeOrdenes: 1, ordenes: [o] })), bueno],
    },
  })

  expect(await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a'] })).toEqual([bueno])
})

it('🔴 un artículo cuyo total de órdenes no es un número tampoco llega a pintarse (Codex r6 #4)', async () => {
  const orden = { id: 'o1', orderNumber: 'OC-1', status: 'SENT', pendiente: 2, unit: 'KILOGRAM', presentationName: null }
  const bueno = { rawMaterialId: 'a', productId: null, totalDeOrdenes: 1, ordenes: [orden] }
  const malos = [{ toString: null }, '1', null, undefined].map((totalDeOrdenes, k) => ({
    ...bueno,
    rawMaterialId: `m${k}`,
    totalDeOrdenes,
  }))
  api.defaults.adapter = async config => ({
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
    data: { success: true, data: [...malos, bueno] },
  })

  expect(await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a'] })).toEqual([bueno])
})
