// hz:3d4be3d8:D3: qué cajas ya lo hacen es una lectura OPCIONAL en medio del formulario del descuento. Sin `deFondo`, una sesión
// vencida manda al dueño a iniciar sesión y pierde lo que llevaba escrito.
import { expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: m.get } }))

import discountService from '@/services/discount.service'

it('getDiscountPosDevices es una lectura de fondo (`deFondo`)', async () => {
  const respuesta = { supporting: 1, notSupporting: [] }
  m.get.mockResolvedValueOnce({ data: respuesta })

  await expect(discountService.getDiscountPosDevices('v1')).resolves.toEqual(respuesta)

  expect(m.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/discounts/pos-devices', { deFondo: true })
})
