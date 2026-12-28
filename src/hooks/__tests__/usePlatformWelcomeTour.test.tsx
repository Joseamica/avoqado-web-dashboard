import { act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { getPlatformTourState, clearPlatformTourState } from '@/lib/platform-tour-state'
import { usePlatformWelcomeTour } from '../usePlatformWelcomeTour'

const m = vi.hoisted(() => ({ user: 'owner', venue: 'b', completed: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: m.user } }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: m.venue, fullBasePath: '/venues/' + m.venue }),
}))
vi.mock('@/hooks/use-access', () => ({ default: () => ({ can: () => true, canFeature: () => true }) }))
vi.mock('@/hooks/useOnboardingState', () => ({ useOnboardingKey: () => ({ setValue: m.completed }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

afterEach(() => {
  clearPlatformTourState()
  vi.useRealTimers()
})

it.each(['venue', 'user'] as const)('retira el recorrido activo al cambiar %s, sin darlo por completado', async field => {
  vi.useFakeTimers()
  m.user = 'owner'
  m.venue = 'b'
  m.completed.mockClear()
  const { result, rerender } = renderHook(() => usePlatformWelcomeTour(), { wrapper: MemoryRouter })
  act(() => result.current.start())
  expect(getPlatformTourState()?.active).toBe(true)
  expect(document.body.classList.contains('tour-active')).toBe(true)
  m[field] = 'a'
  rerender()
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(getPlatformTourState()).toBeNull()
  expect(document.body.classList.contains('tour-active')).toBe(false)
  expect(m.completed).not.toHaveBeenCalled()
  act(() => result.current.start())
  expect(getPlatformTourState()?.active).toBe(true)
  act(() => result.current.cancel())
  expect(getPlatformTourState()).toBeNull()
})
