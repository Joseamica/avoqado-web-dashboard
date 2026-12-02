// Quien se agregó sólo con PIN trae un correo interno de relleno: la lista de «quién se queda» no lo enseña.
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { KeepStaffSelector } from '../KeepStaffSelector'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const preview = {
  required: true,
  cap: 2,
  currentActive: 2,
  keepMax: 2,
  staff: [
    { staffVenueId: 'sv-1', staffId: 's1', name: 'Dueña', email: 'duena@example.com', role: 'OWNER', isOwner: true, lastActiveAt: null },
    { staffVenueId: 'sv-2', staffId: 's2', name: 'Beto', email: 'tpv-abc-1700000000-x1@internal.avoqado.io', role: 'WAITER', isOwner: false, lastActiveAt: null },
  ],
}

describe('KeepStaffSelector: correo de relleno', () => {
  it('no enseña el correo interno; dice «Sin correo» y deja el correo real', () => {
    const { container } = render(<KeepStaffSelector preview={preview as any} selected={new Set(['sv-1'])} onChange={() => {}} />)
    expect(container.textContent).not.toContain('internal.avoqado.io')
    expect(screen.getByText('Sin correo')).toBeInTheDocument()
    expect(screen.getByText('duena@example.com')).toBeInTheDocument()
  })
})
