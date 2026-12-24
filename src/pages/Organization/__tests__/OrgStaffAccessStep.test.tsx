import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from 'vitest'

import { useOrgVenueAccessCandidates, useGrantOrgVenueAccess } from '@/hooks/use-org-venue-access'
import type { OrgVenueAccessCandidate } from '@/services/organizationDashboard.service'

// ─── Mocks ─────────────────────────────────────────────────────

vi.mock('@/hooks/use-org-venue-access', () => ({
  useOrgVenueAccessCandidates: vi.fn(),
  useGrantOrgVenueAccess: vi.fn(),
}))

const toastMock = vi.fn()
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock }),
}))

// Echo the key (with interpolation) so we can assert on the row summary text.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (key === 'terminals.staffAccess.rowSummary') {
        return `summary:${options?.name}:${options?.role}:${options?.pin}`
      }
      if (key.startsWith('terminals.staffAccess.roles.')) {
        return key.replace('terminals.staffAccess.roles.', 'role:')
      }
      return (options?.defaultValue as string) || key
    },
  }),
}))

// Render the role <Select> as a native control so we can read its current value.
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, children }: React.PropsWithChildren<{ value?: string; onValueChange?: (v: string) => void }>) => (
    <div data-testid="role-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SelectValue: () => <span data-testid="role-value" />,
  SelectContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SelectItem: ({ children }: React.PropsWithChildren<{ value?: string }>) => <div>{children}</div>,
}))

// Stub the search combobox: expose an "add" button per item so we can pick people.
vi.mock('@/components/search-combobox', () => ({
  SearchCombobox: ({
    items,
    onSelect,
  }: {
    items: { id: string; label: string; description?: string }[]
    onSelect: (item: { id: string }) => void
  }) => (
    <div data-testid="picker">
      {items.map(item => (
        <button key={item.id} type="button" onClick={() => onSelect(item)}>
          add:{item.label}
          <small>{item.description}</small>
        </button>
      ))}
    </div>
  ),
}))

// ─── Import component under test (AFTER all vi.mock calls) ────

import OrgStaffAccessStep from '../components/OrgStaffAccessStep'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import { PIN_DE_8_MOTIVO } from '@/utils/pin'

const mockedCandidates = vi.mocked(useOrgVenueAccessCandidates)
const mockedGrant = vi.mocked(useGrantOrgVenueAccess)

// ─── Fixtures ──────────────────────────────────────────────────

const sourcePerson: OrgVenueAccessCandidate = {
  staffId: 'staff-1',
  name: 'Isaac Promotor',
  email: 'isaac@example.com',
  inSourceVenue: true,
  currentRoleAtSource: 'CASHIER',
  alreadyAtDestination: false,
  currentRoleAtDestination: null,
  keepsPin: 'YES',
  rolesHeld: ['CASHIER'],
}

const otherPerson: OrgVenueAccessCandidate = {
  staffId: 'staff-2',
  name: 'Maria Gerente',
  email: 'maria@example.com',
  inSourceVenue: false,
  currentRoleAtSource: null,
  alreadyAtDestination: true,
  currentRoleAtDestination: 'MANAGER',
  keepsPin: 'NO',
  rolesHeld: ['MANAGER'],
}

function mockCandidates(list: OrgVenueAccessCandidate[]) {
  mockedCandidates.mockReturnValue({ data: list, isLoading: false } as any)
}

let mutateImpl: Mock<(vars: any, opts: any) => unknown>

function mockMutation(impl?: (vars: any, opts: any) => unknown) {
  mutateImpl = vi.fn(impl ?? (() => {}))
  // `mutate` y `mutateAsync` pasan por el mismo espía: se cuenta cada petición, la mande quien la mande.
  mockedGrant.mockReturnValue({
    mutate: mutateImpl,
    mutateAsync: (vars: any, opts: any) => Promise.resolve(mutateImpl(vars, opts)),
    isPending: false,
  } as any)
}

// ─── Tests ─────────────────────────────────────────────────────

describe('OrgStaffAccessStep', () => {
  beforeEach(() => {
    toastMock.mockReset()
    mockMutation()
  })

  it('pre-seeds the people who used the terminal at the source venue and shows a plain summary', () => {
    mockCandidates([sourcePerson, otherPerson])

    render(
      <OrgStaffAccessStep
        orgId="org-1"
        destVenueId="venue-dest"
        sourceVenueId="venue-src"
        destVenueName="Sucursal Centro"
        onDone={vi.fn()}
        onSkip={vi.fn()}
      />,
    )

    // The source-venue person is auto-added; the role defaults to their source role,
    // and they keep their PIN: the number never reaches the page (hz:c2c36bfb:D1).
    expect(screen.getByText('Isaac Promotor')).toBeInTheDocument()
    expect(screen.getByText('terminals.staffAccess.rowSummaryKeeps')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholderKeeps')).toHaveValue('')

    // The non-source person is NOT pre-added (only offered in the picker).
    expect(screen.queryByText('Maria Gerente')).not.toBeInTheDocument()
  })

  it('posts the expected grants when the primary button is clicked', () => {
    const onDone = vi.fn()
    mockCandidates([sourcePerson])
    mockMutation((_, opts) => opts.onSuccess?.())

    render(
      <OrgStaffAccessStep
        orgId="org-1"
        destVenueId="venue-dest"
        sourceVenueId="venue-src"
        destVenueName="Sucursal Centro"
        onDone={onDone}
        onSkip={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByText('terminals.staffAccess.grantAndContinue'))

    expect(mutateImpl).toHaveBeenCalledTimes(1)
    const [vars] = mutateImpl.mock.calls[0]
    expect(vars).toMatchObject({
      orgId: 'org-1',
      venueId: 'venue-dest',
      sourceVenueId: 'venue-src', // de ahí sale el PIN que conserva
    })
    // Sin `pin`: lo conserva el SERVIDOR. `keepPin` = la pantalla lo prometió: si ya no hay uno, lo rechaza (Codex r1 #4).
    expect(vars.grants).toEqual([{ staffId: 'staff-1', role: 'CASHIER', keepPin: true }])
    // onSuccess wired through → onDone called, success toast shown.
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(toastMock).toHaveBeenCalled()
  })

  it('surfaces the backend error message verbatim on grant failure', () => {
    mockCandidates([sourcePerson])
    mockMutation((_, opts) =>
      opts.onError?.({ response: { data: { message: 'Este PIN ya está en uso en esta sucursal' } } }),
    )

    render(
      <OrgStaffAccessStep
        orgId="org-1"
        destVenueId="venue-dest"
        sourceVenueId="venue-src"
        onDone={vi.fn()}
        onSkip={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByText('terminals.staffAccess.grantAndContinue'))

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'destructive',
        description: 'Este PIN ya está en uso en esta sucursal',
      }),
    )
  })

  it('lets the owner add a person from the picker', () => {
    mockCandidates([otherPerson])

    render(
      <OrgStaffAccessStep
        orgId="org-1"
        destVenueId="venue-dest"
        onDone={vi.fn()}
        onSkip={vi.fn()}
      />,
    )

    // Not pre-added (no source venue) → appears only in the picker.
    expect(screen.queryByText('Maria Gerente')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('add:Maria Gerente'))

    // Now added as a row; already-at-destination badge shown.
    expect(screen.getByText('Maria Gerente')).toBeInTheDocument()
    expect(screen.getByText('terminals.staffAccess.alreadyHasAccess')).toBeInTheDocument()
  })

  it('no enseña el correo de relleno ni en la fila ni en el buscador', () => {
    const relleno = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'
    mockCandidates([
      { ...sourcePerson, email: relleno },
      { ...otherPerson, staffId: 'staff-3', name: 'Sin Correo', email: relleno.replace('ab12cd', 'zz99yy'), alreadyAtDestination: false },
    ])
    const { container } = render(
      <OrgStaffAccessStep orgId="org-1" destVenueId="v-d" sourceVenueId="v-s" destVenueName="Centro" onDone={vi.fn()} onSkip={vi.fn()} />,
    )
    expect(container.textContent).not.toContain('@internal.avoqado.io')
    expect(screen.getAllByText('Sin correo').length).toBeGreaterThanOrEqual(2)
  })

  it('un PIN de 8 muestra su motivo y apaga «Dar acceso»; con uno bueno se vuelve a poder', () => {
    mockCandidates([sourcePerson])
    render(
      <OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />,
    )
    const boton = screen.getByText('terminals.staffAccess.grantAndContinue').closest('button') as HTMLButtonElement
    const campo = screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholderKeeps')
    fireEvent.change(campo, { target: { value: '12345678' } })
    expect(screen.getByText(PIN_DE_8_MOTIVO)).toBeInTheDocument()
    expect(boton).toBeDisabled()

    fireEvent.change(campo, { target: { value: '4821' } })
    expect(screen.queryByText(PIN_DE_8_MOTIVO)).not.toBeInTheDocument()
    expect(boton).toBeEnabled()
  })

  it('pegar «1234-567890» deja los 10 dígitos (el guion no cuenta para el tope)', async () => {
    mockCandidates([{ ...sourcePerson, keepsPin: 'NO' }])
    render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)
    const campo = screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholder') as HTMLInputElement
    await userEvent.click(campo)
    await userEvent.paste('1234-567890')
    expect(campo.value).toBe('1234567890')
  })

  // hz:c2c36bfb:D1 — el PIN de otra persona no se ve al darle acceso.
  describe('el PIN no se enseña: la persona conserva el suyo', () => {
    const pintar = () =>
      render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)
    const boton = () => screen.getByText('terminals.staffAccess.grantAndContinue').closest('button') as HTMLButtonElement

    it('un SERVIDOR anterior que todavía mande el número: no se pinta, y pide escribir uno (allá quedaría sin PIN)', () => {
      mockCandidates([{ ...sourcePerson, keepsPin: undefined, suggestedPin: '4821' } as any])
      const { container } = pintar()

      expect(container.innerHTML).not.toContain('4821')
      expect(screen.getByText('terminals.staffAccess.pinMissing')).toBeInTheDocument()
      expect(boton()).toBeDisabled()
      fireEvent.change(screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholder'), { target: { value: '9077' } })
      fireEvent.click(boton())
      expect(mutateImpl.mock.calls[0][0].grants).toEqual([{ staffId: 'staff-1', role: 'CASHIER', pin: '9077' }])
    })

    it('si escribe uno, se manda ése y el resumen lo dice; al borrarlo vuelve a «conserva su PIN»', () => {
      mockCandidates([sourcePerson])
      pintar()
      const campo = screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholderKeeps')

      fireEvent.change(campo, { target: { value: '4821' } })
      expect(screen.getByText('summary:Isaac Promotor:role:CASHIER:4821')).toBeInTheDocument()
      fireEvent.change(campo, { target: { value: '' } })
      expect(screen.getByText('terminals.staffAccess.rowSummaryKeeps')).toBeInTheDocument()
      fireEvent.change(campo, { target: { value: '4821' } })
      fireEvent.click(boton())

      expect(mutateImpl.mock.calls[0][0].grants).toEqual([{ staffId: 'staff-1', role: 'CASHIER', pin: '4821' }])
    })

    it('usa uno distinto en cada sucursal: lo explica y no deja seguir hasta escribirlo', () => {
      mockCandidates([{ ...sourcePerson, keepsPin: 'SEVERAL' }])
      pintar()

      expect(screen.getByText('terminals.staffAccess.pinSeveral')).toBeInTheDocument()
      expect(boton()).toBeDisabled()
      fireEvent.change(screen.getByPlaceholderText('terminals.staffAccess.pinPlaceholder'), { target: { value: '4821' } })
      expect(screen.queryByText('terminals.staffAccess.pinSeveral')).not.toBeInTheDocument()
      expect(boton()).toBeEnabled()
    })

    it('sin PIN: avisa que no podrá entrar en la terminal, pero se puede dar acceso (hay quien sólo usa el panel)', () => {
      mockCandidates([{ ...sourcePerson, keepsPin: 'NO' }])
      pintar()

      expect(screen.getByText('terminals.staffAccess.pinMissing')).toBeInTheDocument()
      expect(screen.getByText('terminals.staffAccess.rowSummaryNoPin')).toBeInTheDocument()
      expect(boton()).toBeEnabled()
    })
  })

  // hz:4f44541a:D8 — doble clic: salían dos POST; el segundo chocaba en el SERVIDOR y a la DUEÑA le salía «No se pudo dar el
  // acceso» aunque sí quedó. `isPending` llega en el siguiente tick: el candado síncrono frena el clic del mismo instante.
  it('doble clic en «Dar acceso» manda UNA petición', () => {
    mockCandidates([sourcePerson])
    mockMutation(() => new Promise(() => {})) // sigue en vuelo
    render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)

    const boton = screen.getByText('terminals.staffAccess.grantAndContinue')
    fireEvent.click(boton)
    fireEvent.click(boton)

    expect(mutateImpl).toHaveBeenCalledTimes(1)
  })

  // Con red rápida la primera respuesta llega antes del segundo clic: la ventana se está cerrando (o el asistente revisa el
  // destino) y el botón sigue ahí (Codex r1 #7). Tras guardar bien, el candado se queda medio segundo.
  it('el segundo clic que llega justo después de la respuesta no cuenta; un clic después sí', async () => {
    // El rato del candado (un setTimeout) lo mueve la prueba, no el reloj real (hz:76936011:D6).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
    mockCandidates([sourcePerson])
    mockMutation()
    render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)

    const boton = screen.getByText('terminals.staffAccess.grantAndContinue')
    fireEvent.click(boton)
    await vi.advanceTimersByTimeAsync(RATO_DEL_DOBLE_CLIC_MS - 1) // ya volvió
    fireEvent.click(boton)
    expect(mutateImpl).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1) // se cumple el rato
    fireEvent.click(boton)
    expect(mutateImpl).toHaveBeenCalledTimes(2)
  })

  it('un primer clic que el navegador marca como segundo (detail 2) sí cuenta', () => {
    mockCandidates([sourcePerson])
    mockMutation()
    render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)

    fireEvent.click(screen.getByText('terminals.staffAccess.grantAndContinue'), { detail: 2 })

    expect(mutateImpl).toHaveBeenCalledTimes(1)
  })

  it('si falla, la DUEÑA puede volver a intentarlo (el candado se suelta) y ve el motivo', async () => {
    mockCandidates([sourcePerson])
    const error = { response: { data: { message: 'Este PIN ya está en uso en esta sucursal' } } }
    mockMutation((_, opts) => {
      opts.onError?.(error)
      return Promise.reject(error)
    })
    render(<OrgStaffAccessStep orgId="org-1" destVenueId="venue-dest" sourceVenueId="venue-src" onDone={vi.fn()} onSkip={vi.fn()} />)

    const boton = screen.getByText('terminals.staffAccess.grantAndContinue')
    fireEvent.click(boton)
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ description: error.response.data.message })))
    await new Promise(r => setTimeout(r, 0)) // al fallar, el candado se abre al momento
    fireEvent.click(boton)

    expect(mutateImpl).toHaveBeenCalledTimes(2)
  })
})
