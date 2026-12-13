import { renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const navigate = vi.fn()
const toast = vi.fn()
const acceso = { tiene: true }
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string, o?: { name?: string }) => (o?.name ? `${k}:${o.name}` : k) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkVenueAccess: () => acceso.tiene }) }))

import { useAbrirSucursalDeLaOrg } from '../useAbrirSucursalDeLaOrg'

beforeEach(() => {
  vi.clearAllMocks()
  acceso.tiene = true
})

it('con puesto en la sucursal, la abre', () => {
  const { result } = renderHook(() => useAbrirSucursalDeLaOrg())
  result.current({ slug: 'centro', name: 'Centro' }, '/wl/venues/centro')
  expect(navigate).toHaveBeenCalledWith('/wl/venues/centro')
  expect(toast).not.toHaveBeenCalled()
})

it('🔴 sin puesto, no navega (el panel la regresaría en silencio) y dice por qué (hz:f65dda20:D4)', () => {
  acceso.tiene = false
  const { result } = renderHook(() => useAbrirSucursalDeLaOrg())
  result.current({ slug: 'centro', name: 'Centro' }, '/wl/venues/centro')
  expect(navigate).not.toHaveBeenCalled()
  expect(toast).toHaveBeenCalledWith({ title: 'sinPuestoEnSucursal.title:Centro', description: 'sinPuestoEnSucursal.description' })
})
