/**
 * Tarjeta `hz:nube0000:na1d52b5` (17-nov-2026), Codex r3 #7: la recomendación del asistente «Nuevo producto» lleva tiempo límite. Sin él,
 * una petición colgada dejaba la sección en «Cargando…» sin fin (el cliente HTTP no tiene un tiempo límite general).
 */
import { describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({ get: vi.fn().mockResolvedValue({ data: { data: {} } }), put: vi.fn() }))
vi.mock('@/api', () => ({ default: http }))

import { getRawMaterialPresentations, productWizardApi, setRawMaterialPresentations } from '@/services/inventory.service'

describe('productWizardApi.shouldUseInventory', () => {
  it('pide la recomendación con un tiempo límite de 10 s y sin el reintento automático de la red (Codex r5 #3)', async () => {
    await productWizardApi.shouldUseInventory('v1')
    expect(http.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/inventory/should-use-inventory', { timeout: 10_000, _retry: true })
  })
})

// hz:5e629f81:D4, Codex r6 #3: la ficha queda apagada mientras guarda o vuelve a leer; sin plazo se quedaba así.
it('las presentaciones del insumo se leen y se guardan con un tiempo límite de 15 s', async () => {
  const ruta = '/api/v1/dashboard/venues/v1/inventory/raw-materials/rm1/presentations'
  http.get.mockResolvedValue({ data: { data: [] } })
  http.put.mockResolvedValue({ data: { data: [] } })
  await getRawMaterialPresentations('v1', 'rm1')
  expect(http.get).toHaveBeenCalledWith(ruta, { timeout: 15_000 })
  await setRawMaterialPresentations('v1', 'rm1', [], [])
  expect(http.put).toHaveBeenCalledWith(ruta, { presentations: [], expectedPresentations: [] }, { timeout: 15_000 })
})
