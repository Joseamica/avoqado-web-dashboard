import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: vi.fn() } }))
vi.mock('@/services/permissionSet.service', () => ({ default: { getAll: vi.fn().mockResolvedValue({ data: [] }), assignToStaff: vi.fn() } }))

import EditTeamMemberForm from '../EditTeamMemberForm'

describe('Editar miembro: campo PIN', () => {
  it('teclear ab12 deja 12', async () => {
    const miembro: any = {
      id: 's1', firstName: 'Ana', lastName: 'López', email: 'ana@example.com', role: 'WAITER', active: true, permissionSetId: null, startDate: '2026-01-01', endDate: null, pin: null, totalSales: 0, totalTips: 0, totalOrders: 0, averageRating: 0,
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditTeamMemberForm venueId="v1" teamMember={miembro} onSuccess={() => undefined} />
      </QueryClientProvider>,
    )
    const campo = document.querySelector('#pin') as HTMLInputElement
    await userEvent.type(campo, 'ab12')
    expect(campo.value).toBe('12')
    expect(screen.queryByText('edit.validation.pinOnlyDigits')).not.toBeInTheDocument()
  })
})
