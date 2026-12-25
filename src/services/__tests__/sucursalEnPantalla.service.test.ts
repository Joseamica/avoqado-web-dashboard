/**
 * 🔴 Tokens de IA y Google Calendar no llevan la sucursal en la dirección: el panel la manda en `x-venue-id` (hz:99e19f75:D21). Sin eso, el
 * SERVIDOR usa la de la sesión, que puede ser otra (volver a entrar, dos pestañas), y le cobraba o conectaba a la que no se está viendo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }))
vi.mock('@/api', () => ({ default: api }))

import { getTokenBudgetStatus, getTokenHistory, purchaseTokens, updateAutoRecharge } from '../chatService'
import googleCalendarService from '../googleCalendar.service'

const headers = { 'x-venue-id': 'sucursal-b' }
beforeEach(() => Object.values(api).forEach(m => m.mockReset().mockResolvedValue({ data: { data: {} } })))

describe('cada petición dice la sucursal que está en pantalla', () => {
  it('🔴 comprar tokens', async () => {
    await purchaseTokens('sucursal-b', 20000, 'pm_1')
    expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/tokens/purchase', { tokenAmount: 20000, paymentMethodId: 'pm_1' }, { headers })
  })

  it('🔴 prender la recarga automática', async () => {
    await updateAutoRecharge('sucursal-b', { enabled: true })
    expect(api.put).toHaveBeenCalledWith('/api/v1/dashboard/tokens/auto-recharge', { enabled: true }, { headers })
  })

  it('🔴 el saldo y el historial', async () => {
    await getTokenBudgetStatus('sucursal-b')
    await getTokenHistory('sucursal-b', { limit: 100 })
    expect(api.get.mock.calls).toEqual([
      ['/api/v1/dashboard/tokens/status', { headers }],
      ['/api/v1/dashboard/tokens/history?limit=100', { headers }],
    ])
  })

  it('🔴 conectar, ver y desconectar Google Calendar', async () => {
    await googleCalendarService.initOAuth('venue_master', 'sucursal-b')
    await googleCalendarService.listConnections('sucursal-b')
    await googleCalendarService.getConnectionDetail('c1', 'sucursal-b')
    await googleCalendarService.disconnectConnection('c1', 'sucursal-b')
    expect(api.get.mock.calls).toEqual([
      ['/api/v1/google-calendar/oauth/init', { params: { intent: 'venue_master' }, headers }],
      ['/api/v1/google-calendar/connections', { headers }],
      ['/api/v1/google-calendar/connections/c1', { headers }],
    ])
    expect(api.delete).toHaveBeenCalledWith('/api/v1/google-calendar/connections/c1', { headers })
  })

  it('sin sucursal todavía (al cargar), no manda un encabezado vacío', async () => {
    await googleCalendarService.listConnections(null)
    expect(api.get).toHaveBeenCalledWith('/api/v1/google-calendar/connections', { headers: {} })
  })
})
