/**
 * Historial de cocina (hz:nube0000:na45839e): la lectura lleva plazo. El cliente HTTP no tiene uno general, y con un servidor que no
 * contesta la página se quedaba cargando para siempre; al vencer, falla y sale el aviso con «Reintentar».
 */
import { expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { get } }))

import { fetchKitchenHistory } from '../kitchenHistory.service'

it('espera a lo más 30 s', async () => {
  get.mockResolvedValue({ data: { data: {} } })
  await fetchKitchenHistory('v1', { from: 'a', to: 'b', page: 1 })
  expect(get).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ timeout: 30_000 }))
})
