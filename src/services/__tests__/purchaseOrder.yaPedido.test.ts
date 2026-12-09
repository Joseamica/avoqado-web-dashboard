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
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true, data: [{ rawMaterialId: 'a' }] } }
  }

  const datos = await purchaseOrderService.getOnOrder('v1', { rawMaterialIds: ['a', 'b'], productIds: [], excludeOrderId: 'po1' })

  expect(datos).toEqual([{ rawMaterialId: 'a' }])
  expect(vista?.url).toBe('/api/v1/dashboard/venues/v1/inventory/purchase-orders/on-order')
  expect(vista?.params).toEqual({ rawMaterialIds: 'a,b', productIds: undefined, excludeOrderId: 'po1' })
  expect(vista?.deFondo).toBe(true)
  expect(vista?.timeout).toBeGreaterThan(0)
  expect(vista?.timeout).toBeLessThanOrEqual(10_000)
})
