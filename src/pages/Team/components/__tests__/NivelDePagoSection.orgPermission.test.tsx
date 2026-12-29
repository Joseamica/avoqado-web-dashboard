// E6a-fix3 C2 (hermano de `manage`): el selector de nivel del perfil del miembro también exige «Configurar pago al personal» en
// todas las sedes (asignar nivel, `niveles.service`).
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NivelDePagoSection } from '../NivelDePagoSection'

const m = vi.hoisted(() => ({ can: vi.fn(), access: vi.fn(), asignaciones: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: m.can }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City', formatCalendarDate: (d: string) => d }) }))
vi.mock('@/pages/StaffPay/components/AsignarNivelModal', () => ({ AsignarNivelModal: () => null }))
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, disabled, children }: any) => <select aria-label="member.title" value={value} disabled={disabled} onChange={() => {}}><option value="" />{children}</select>,
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => <option value={value}>{children}</option>,
}))
vi.mock('@/hooks/useStaffPay', () => ({
  useStaffPayAccess: () => ({ data: m.access() }),
  useStaffPayLevels: () => ({ data: [{ id: 'hc', name: 'Head Coach', sortOrder: 0, archivedAt: null }] }),
  useStaffPayAssignments: () => m.asignaciones(),
}))

beforeEach(() => {
  m.can.mockImplementation(() => true)
  m.access.mockReturnValue({ enabled: true, puedeConfigurarOrganizacion: false })
  m.asignaciones.mockReturnValue({ data: [] })
})

describe('Nivel de pago del miembro sin «Configurar pago al personal» en todas las sedes', () => {
  it('🔴 el selector se ve apagado y dice qué falta', () => {
    render(<NivelDePagoSection staffId="s1" staffName="Ana" />)
    expect(screen.getByLabelText('member.title')).toBeDisabled()
    expect(screen.getByText('orgConfigPermission')).toBeInTheDocument()
  })
  it('con el permiso en todas (o servidor viejo) se puede elegir', () => {
    for (const a of [{ enabled: true, puedeConfigurarOrganizacion: true }, { enabled: true }]) {
      m.access.mockReturnValue(a)
      const { unmount } = render(<NivelDePagoSection staffId="s1" staffName="Ana" />)
      expect(screen.getByLabelText('member.title')).toBeEnabled()
      expect(screen.queryByText('orgConfigPermission')).toBeNull()
      unmount()
    }
  })
})

// hz:fefe1a4f:D4 (Codex r8 #4): sin haber leído su nivel decía «Sin nivel», y uno recién asignado se podía pisar con el de antes.
describe('el nivel del miembro mientras se relee', () => {
  const suya = { staffId: 's1', payLevelId: 'hc', payLevelName: 'Head Coach', effectiveFrom: '2026-09-01' }
  beforeEach(() => m.access.mockReturnValue({ enabled: true }))

  it('🔴 recién asignado, el nivel de antes se ve pero no se cambia hasta que llega el nuevo', () => {
    m.asignaciones.mockReturnValue({ data: [suya], vieja: true, isFetching: true })
    render(<NivelDePagoSection staffId="s1" staffName="Ana" />)
    expect(screen.getByLabelText('member.title')).toBeDisabled()
    expect(screen.getByLabelText('member.title')).toHaveValue('hc')
  })
  it('🔴 si no se ha podido leer, no dice «Sin nivel»: lo dice y ofrece reintentar', () => {
    const refetch = vi.fn()
    m.asignaciones.mockReturnValue({ data: undefined, isPaused: true, refetch })
    render(<NivelDePagoSection staffId="s1" staffName="Ana" />)
    expect(screen.queryByLabelText('member.title')).toBeNull()
    expect(screen.queryByText('who.noLevel')).toBeNull()
    expect(screen.getByText('member.loadError')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(refetch).toHaveBeenCalled()
  })
  it('🔴 si falla al releer, su nivel sigue a la vista, sin poder cambiarse, con el aviso y «Reintentar»', () => {
    m.asignaciones.mockReturnValue({ data: [suya], vieja: true, isError: true, refetch: vi.fn() })
    render(<NivelDePagoSection staffId="s1" staffName="Ana" />)
    expect(screen.getByLabelText('member.title')).toBeDisabled()
    expect(screen.getByLabelText('member.title')).toHaveValue('hc')
    expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
  })
})
