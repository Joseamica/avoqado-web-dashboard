import { expect, it, vi } from 'vitest'

import api from '@/api'
import { attendanceService } from '@/services/attendance.service'

vi.mock('@/api', () => ({ default: { put: vi.fn() } }))

it('🔴 autorizar horas extra tiene un plazo: sin él, una petición que nunca contesta apaga el botón para todos hasta recargar', async () => {
  vi.mocked(api.put).mockResolvedValue({ data: {} })
  await attendanceService.approveOvertime('v1', 'sv1', { date: '2026-08-24', minutesApproved: 15 })
  expect(vi.mocked(api.put).mock.calls[0][2]?.timeout).toBeGreaterThan(0)
})
