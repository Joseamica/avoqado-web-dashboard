// src/hooks/__tests__/useAutoLaunchPlatformWelcomeTour.test.tsx
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StaffRole } from '@/types'
import { useAutoLaunchPlatformWelcomeTour } from '../useAutoLaunchPlatformWelcomeTour'

const m = vi.hoisted(() => ({ start: vi.fn(), cancel: vi.fn(), setValue: vi.fn(), mobile: false, venueId: 'venue_1', status: 'ACTIVE' }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, staffInfo: { role: StaffRole.OWNER } }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ fullBasePath: '/venues/cafe', venue: { id: m.venueId, status: m.status } }),
}))
vi.mock('@/hooks/usePlatformWelcomeTour', () => ({ usePlatformWelcomeTour: () => ({ start: m.start, cancel: m.cancel }) }))
vi.mock('@/hooks/useOnboardingState', () => ({ useOnboardingKey: () => ({ value: false, isLoaded: true, setValue: m.setValue }) }))
vi.mock('@/lib/platform-tour-state', () => ({ getPlatformTourState: () => null }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => m.mobile }))

/** El dueño recién dado de alta llega al Home de su negocio por primera vez. */
const enElHome = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/venues/cafe/home']}>{children}</MemoryRouter>

describe('useAutoLaunchPlatformWelcomeTour', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    m.start.mockReset()
    m.venueId = 'venue_1'
    m.status = 'ACTIVE'
    m.mobile = false
  })
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.removeItem('trial-welcome:u1:venue_2')
    vi.useRealTimers()
  })

  it('cancela el recorrido de la sucursal previa antes de que tape la bienvenida', () => {
    sessionStorage.setItem('trial-welcome:u1:venue_2', 'new')
    const { rerender } = renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
    m.venueId = 'venue_2'
    rerender()
    act(() => vi.advanceTimersByTime(2000))
    expect(m.start).not.toHaveBeenCalled()
  })

  it('sin acceso al almacenamiento no lanza ni bloquea el panel', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError')
    })
    renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
    act(() => vi.advanceTimersByTime(2000))
    expect(m.start).not.toHaveBeenCalled()
  })

  it('en computadora, el tour se abre solo la primera vez', () => {
    m.mobile = false
    renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
    act(() => vi.advanceTimersByTime(2000))
    expect(m.start).toHaveBeenCalledTimes(1)
  })

  it('no tapa el video con el recorrido ni lo marca como hecho', () => {
    m.mobile = false
    sessionStorage.setItem('trial-welcome:u1:venue_1', 'new')
    try {
      m.setValue.mockClear()
      renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
      act(() => vi.advanceTimersByTime(2000))
      expect(m.start).not.toHaveBeenCalled()
      expect(m.setValue).not.toHaveBeenCalled()
    } finally {
      sessionStorage.removeItem('trial-welcome:u1:venue_1')
    }
  })

  it('en celular no se abre solo: taparía la lista de «siguientes pasos» (D18)', () => {
    m.mobile = true
    renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
    act(() => vi.advanceTimersByTime(2000))
    expect(m.start).not.toHaveBeenCalled()
  })

  it('con la sucursal suspendida no se abre: taparía «Reactivar sucursal» (hz:627e2d60:D8)', () => {
    m.mobile = false
    m.status = 'SUSPENDED'
    renderHook(() => useAutoLaunchPlatformWelcomeTour(), { wrapper: enElHome })
    act(() => vi.advanceTimersByTime(2000))
    expect(m.start).not.toHaveBeenCalled()
  })
})
