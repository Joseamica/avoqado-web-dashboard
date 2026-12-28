import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@/api', () => ({ default: api }))

import { getDowngradePreview } from '@/services/features.service'
import { planesLibres } from '@/services/planesLibres.service'

// Planes libres D3b (T1): las rutas de «Tu plan» que mueven dinero. Las que no traen llave no se repiten solas; quitar la tarjeta
// tampoco (su revisión haría que la repetición conteste 409 sobre una baja que sí se hizo).
const BASE = '/api/v1/dashboard/venues/v1/plan'

describe('planesLibres.service (D3b)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.post.mockResolvedValue({ data: { data: { ok: true } } })
    api.delete.mockResolvedValue({ data: { data: { mensaje: 'Listo', quitada: true } } })
    api.get.mockResolvedValue({ data: { data: { required: false } } })
  })

  it('cotiza un plan con lo que se queda y lo que se deja', async () => {
    await planesLibres.cotizar('v1', {
      planId: 'BASICO_2',
      intervalo: 'YEARLY',
      keepStaffVenueIds: ['sv1'],
      dropFeatureCodes: ['RESERVATIONS'],
    })
    expect(api.post).toHaveBeenCalledWith(`${BASE}/compra/cotizar`, {
      planId: 'BASICO_2',
      intervalo: 'YEARLY',
      keepStaffVenueIds: ['sv1'],
      dropFeatureCodes: ['RESERVATIONS'],
    })
  })

  it('acepta con su hash y su llave (la llave hace que repetirla sea seguro)', async () => {
    await expect(planesLibres.aceptar('v1', 'q/1', { quoteHash: 'a'.repeat(64), clientKey: 'llave-12345' })).resolves.toEqual({ ok: true })
    expect(api.post).toHaveBeenCalledWith(`${BASE}/compra/q%2F1/aceptar`, { quoteHash: 'a'.repeat(64), clientKey: 'llave-12345' })
  })

  it('prepara y confirma la tarjeta', async () => {
    await planesLibres.prepararTarjeta('v1', { planId: 'PRO', intervalo: 'MONTHLY' })
    expect(api.post).toHaveBeenCalledWith(`${BASE}/tarjeta/preparar`, { planId: 'PRO', intervalo: 'MONTHLY' })
    await planesLibres.confirmarTarjeta('v1', 'seti_123')
    expect(api.post).toHaveBeenCalledWith(`${BASE}/tarjeta/confirmar`, { setupIntentId: 'seti_123' }, { deFondo: false })
    // La revisión que sale sola al abrir «Tu plan» no le quita el turno a un guardado que se está averiguando (hz:dffff673:D9).
    await planesLibres.confirmarTarjeta('v1', 'seti_123', true)
    expect(api.post).toHaveBeenLastCalledWith(`${BASE}/tarjeta/confirmar`, { setupIntentId: 'seti_123' }, { deFondo: true })
  })

  it('pasa a 12 meses con el apunte y la revisión que vio la dueña', async () => {
    await planesLibres.cambiarIntervalo('v1', { intervalo: 'YEARLY', apunteId: 'ap1', revision: 3 })
    expect(api.post).toHaveBeenCalledWith(`${BASE}/tarjeta/intervalo`, { intervalo: 'YEARLY', apunteId: 'ap1', revision: 3 })
  })

  it('🔴 quitar la tarjeta no se repite sola', async () => {
    await expect(planesLibres.quitarTarjeta('v1', { obligacionId: 'ob1', revision: 2 })).resolves.toEqual({
      mensaje: 'Listo',
      quitada: true,
    })
    expect(api.delete).toHaveBeenCalledWith(`${BASE}/tarjeta`, { data: { obligacionId: 'ob1', revision: 2 }, repetible: false })
  })

  it('«Pagar ahora» lleva su llave', async () => {
    await planesLibres.pagarAhora('v1', 'llave-12345')
    expect(api.post).toHaveBeenCalledWith(`${BASE}/pagar-ahora`, { clientKey: 'llave-12345' })
  })

  it('el toque a una función cerrada va de fondo: si falla, la pantalla sigue como si nada', async () => {
    await planesLibres.toqueCerrado('v1', 'CFDI')
    expect(api.post).toHaveBeenCalledWith(`${BASE}/toque-cerrado`, { featureCode: 'CFDI' }, { deFondo: true })
  })

  it('la vista previa de quién se queda puede ser la de un plan', async () => {
    await getDowngradePreview('v1', { planId: 'BASICO_2', intervalo: 'MONTHLY' })
    expect(api.get).toHaveBeenCalledWith(`${BASE}/downgrade-preview`, { params: { planId: 'BASICO_2', intervalo: 'MONTHLY' } })
    await getDowngradePreview('v1')
    expect(api.get).toHaveBeenLastCalledWith(`${BASE}/downgrade-preview`, { params: {} })
  })
})
