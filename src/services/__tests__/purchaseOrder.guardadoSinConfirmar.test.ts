import { describe, expect, it, vi } from 'vitest'
import api from '@/api'
import { guardadoSinConfirmar, purchaseOrderService } from '@/services/purchaseOrder.service'

// D51 (Codex r2 #6): «No se pudo confirmar si se guardó» cuando no se sabe si el SERVIDOR guardó. Un 502/503/504 lo pone el
// intermediario (Cloudflare, Render) y puede llegar después de que el SERVIDOR ya guardó: tampoco se sabe.
describe('guardadoSinConfirmar', () => {
  it('sin respuesta (red caída o tiempo agotado) no se sabe si guardó', () => {
    expect(guardadoSinConfirmar({ code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
    expect(guardadoSinConfirmar({ code: 'ECONNABORTED' })).toBe(true)
  })

  it('🔴 un 502, 503 o 504 del intermediario tampoco dice si guardó', () => {
    for (const status of [408, 500, 501, 502, 503, 504]) expect(guardadoSinConfirmar({ response: { status } })).toBe(true)
  })

  it('una respuesta del SERVIDOR sí dice que no guardó (400, 409, 500)', () => {
    for (const status of [400, 409]) expect(guardadoSinConfirmar({ response: { status } })).toBe(false)
    expect(guardadoSinConfirmar(null)).toBe(true)
  })
})

// D56 (#18): sin red la orden no sale del navegador; así la pantalla puede decir «no se guardó».
describe('guardar una orden sin red', () => {
  it('rechaza como «sin conexión» sin llamar al SERVIDOR', async () => {
    const conexion = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const post = vi.spyOn(api, 'post')
    const put = vi.spyOn(api, 'put')
    try {
      const orden = { operationId: 'op-1' } as never
      await expect(purchaseOrderService.createPurchaseOrder('ven1', orden)).rejects.toMatchObject({ code: 'ERR_INTERNET_DISCONNECTED' })
      await expect(purchaseOrderService.updatePurchaseOrder('ven1', 'po1', orden)).rejects.toMatchObject({
        code: 'ERR_INTERNET_DISCONNECTED',
      })
      expect(post).not.toHaveBeenCalled()
      expect(put).not.toHaveBeenCalled()
    } finally {
      conexion.mockRestore()
    }
  })
})
