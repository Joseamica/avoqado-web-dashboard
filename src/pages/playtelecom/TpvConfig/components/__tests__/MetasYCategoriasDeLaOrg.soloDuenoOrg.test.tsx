import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Metas y categorías de la ORGANIZACIÓN (/organizations/:orgId/org-goals y /org-categories) valen para TODAS las
 * sucursales; desde hz:f65dda20:D1 el servidor sólo deja cambiarlas al dueño de la organización. La dueña de UNA tienda
 * entra a la página, así que aquí se pregunta lo mismo que el servidor (`isOrganizationOwner`): quien no lo es las ve en
 * sólo lectura, con el porqué. Un 4xx del servidor sale en el toast con su mensaje.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o?.valor ? `${key} ${o.periodo} ${o.valor}` : key) }),
}))
const auth: { user: any } = { user: null }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ isOwner: true, orgId: 'org-1' }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

const META = { id: 'meta-1', goal: 15000, goalType: 'AMOUNT', period: 'MONTHLY', active: true }
let metas: any[] = [META]
const borrarMeta = vi.fn()
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgConfigGoals: () => ({ data: metas, isLoading: false }),
  useCreateOrgConfigGoal: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateOrgConfigGoal: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteOrgConfigGoal: () => ({ mutateAsync: borrarMeta, isPending: false }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgCategories: vi.fn(async () => [
    { id: 'cat-1', name: 'Negra', description: null, suggestedPrice: null, sortOrder: 0, active: true },
  ]),
  createOrgCategory: vi.fn(),
  updateOrgCategory: vi.fn(),
  deleteOrgCategory: vi.fn(),
}))

import OrgGoalConfigSection from '@/pages/playtelecom/Supervisor/OrgGoalConfigSection'
import OrgCategoryConfigSection from '@/pages/playtelecom/TpvConfig/components/OrgCategoryConfigSection'

const DUENA_DE_TIENDA = { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', role: 'MEMBER' }] }
const DUENA_DE_LA_ORG = { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] }

function conConsultas(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  metas = [META]
})

/** Toca el bote de basura de la meta y luego «Borrar» en la ventana de confirmación. */
function confirmarBorrado() {
  const botones = screen.getAllByRole('button')
  fireEvent.click(botones[botones.length - 1])
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'playtelecom:supervisor.orgGoals.deleteConfirmAction' }),
  )
}

describe('Metas de la organización — sólo el dueño de la org las cambia', () => {
  it('🔴 la dueña de UNA tienda las ve en sólo lectura, con el porqué', () => {
    auth.user = DUENA_DE_TIENDA
    render(<OrgGoalConfigSection />)

    expect(screen.getByText('playtelecom:supervisor.orgGoals.soloDuenoOrg')).toBeInTheDocument()
    for (const boton of screen.getAllByRole('button')) expect(boton).toBeDisabled()
  })

  it('la dueña de la org las puede cambiar', () => {
    auth.user = DUENA_DE_LA_ORG
    render(<OrgGoalConfigSection />)

    expect(screen.queryByText('playtelecom:supervisor.orgGoals.soloDuenoOrg')).toBeNull()
    for (const boton of screen.getAllByRole('button')) expect(boton).toBeEnabled()
  })

  it('🔴 un 4xx del servidor sale en el toast con SU mensaje', async () => {
    auth.user = DUENA_DE_LA_ORG
    borrarMeta.mockRejectedValue({ response: { status: 403, data: { message: 'Sólo el dueño de la organización…' } } })
    render(<OrgGoalConfigSection />)
    confirmarBorrado()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sólo el dueño de la organización…', variant: 'destructive' })),
    )
  })

  it('sin respuesta del servidor dice que no se pudo BORRAR (no «guardar»; full-testing D1)', async () => {
    auth.user = DUENA_DE_LA_ORG
    borrarMeta.mockRejectedValue(new Error('Network Error'))
    render(<OrgGoalConfigSection />)
    confirmarBorrado()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'playtelecom:supervisor.orgGoals.deleteError' })),
    )
  })
})

describe('Borrar una meta de la organización pide confirmación (hz:e2ddd08c:D1)', () => {
  it('🔴 el bote de basura NO borra: abre la ventana con el monto y el periodo', () => {
    auth.user = DUENA_DE_LA_ORG
    render(<OrgGoalConfigSection />)
    const botones = screen.getAllByRole('button')
    fireEvent.click(botones[botones.length - 1])

    const ventana = screen.getByRole('alertdialog')
    expect(within(ventana).getByText(/deleteConfirmDescription .* \$15,000/)).toBeInTheDocument()
    expect(borrarMeta).not.toHaveBeenCalled()
  })

  it('el monto va con sus dos decimales ($15,000.50, no $15,000.5; full-testing D1)', () => {
    auth.user = DUENA_DE_LA_ORG
    metas = [{ ...META, goal: 15000.5 }]
    render(<OrgGoalConfigSection />)
    expect(screen.getByText(/\$15,000\.50/)).toBeInTheDocument()
  })

  it('«Cancelar» no borra nada', () => {
    auth.user = DUENA_DE_LA_ORG
    render(<OrgGoalConfigSection />)
    const botones = screen.getAllByRole('button')
    fireEvent.click(botones[botones.length - 1])
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'playtelecom:supervisor.goalDialog.cancel' }))

    expect(borrarMeta).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('«Borrar» borra esa meta, avisa y cierra la ventana', async () => {
    auth.user = DUENA_DE_LA_ORG
    borrarMeta.mockResolvedValue(undefined)
    render(<OrgGoalConfigSection />)
    confirmarBorrado()

    await waitFor(() => expect(borrarMeta).toHaveBeenCalledWith('meta-1'))
    expect(borrarMeta).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'playtelecom:supervisor.orgGoals.deleteSuccess' }))
  })
})

describe('Borrar una meta: casos de Codex r1 (hz:e2ddd08c:D1)', () => {
  it('🔴 doble clic en «Borrar» antes de que conteste el servidor manda UN solo borrado', () => {
    auth.user = DUENA_DE_LA_ORG
    borrarMeta.mockReturnValue(new Promise(() => {}))
    render(<OrgGoalConfigSection />)
    confirmarBorrado()
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'playtelecom:supervisor.orgGoals.deleteConfirmAction' }),
    )

    expect(borrarMeta).toHaveBeenCalledTimes(1)
  })

  it('🔴 si la meta cambia con la ventana abierta, la ventana dice lo que de verdad se borrará', () => {
    auth.user = DUENA_DE_LA_ORG
    const { rerender } = render(<OrgGoalConfigSection />)
    const botones = screen.getAllByRole('button')
    fireEvent.click(botones[botones.length - 1])
    metas = [{ ...META, goal: 9000 }]
    rerender(<OrgGoalConfigSection />)

    expect(within(screen.getByRole('alertdialog')).getByText(/\$9,000/)).toBeInTheDocument()
  })

  it('si la meta desaparece con la ventana abierta, la ventana se cierra sin borrar', () => {
    auth.user = DUENA_DE_LA_ORG
    const { rerender } = render(<OrgGoalConfigSection />)
    const botones = screen.getAllByRole('button')
    fireEvent.click(botones[botones.length - 1])
    metas = []
    rerender(<OrgGoalConfigSection />)

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(borrarMeta).not.toHaveBeenCalled()
  })

  it('«Cancelar» regresa el foco al bote de basura que abrió la ventana', async () => {
    auth.user = DUENA_DE_LA_ORG
    render(<OrgGoalConfigSection />)
    const botones = screen.getAllByRole('button')
    const bote = botones[botones.length - 1]
    fireEvent.click(bote)
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'playtelecom:supervisor.goalDialog.cancel' }))

    await waitFor(() => expect(bote).toHaveFocus())
  })
})

describe('Borrar una meta: casos de Codex r2 (hz:e2ddd08c:D1)', () => {
  it('tras borrar, el foco va a «Crear Meta» (el bote de esa fila desaparece)', async () => {
    auth.user = DUENA_DE_LA_ORG
    borrarMeta.mockResolvedValue(undefined)
    render(<OrgGoalConfigSection />)
    confirmarBorrado()

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: /createGoal/ })).toHaveFocus())
  })
})

describe('Borrar una meta: la fila sale de la lista al borrar (hz:e2ddd08c:D1, Codex r3)', () => {
  it('🔴 aunque falle la recarga, la meta borrada ya no ofrece «Borrar» otra vez', async () => {
    const real = await vi.importActual<typeof import('@/hooks/useOrganizationConfig')>('@/hooks/useOrganizationConfig')
    const svc = await import('@/services/organizationConfig.service')
    ;(svc as any).deleteOrgGoal = vi.fn(async () => undefined)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['org-config', 'org-1', 'goals'], [META])
    const { result } = await import('@testing-library/react').then(({ renderHook }) =>
      renderHook(() => real.useDeleteOrgConfigGoal(), {
        wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
      }),
    )
    await result.current.mutateAsync('meta-1')

    expect(qc.getQueryData(['org-config', 'org-1', 'goals'])).toEqual([])
  })
})

describe('Categorías de la organización — sólo el dueño de la org las cambia', () => {
  it('🔴 la dueña de UNA tienda las ve en sólo lectura, con el porqué', async () => {
    auth.user = DUENA_DE_TIENDA
    conConsultas(<OrgCategoryConfigSection />)

    expect(await screen.findByText('Negra')).toBeInTheDocument()
    expect(screen.getByText('playtelecom:tpvConfig.orgCategories.soloDuenoOrg')).toBeInTheDocument()
    for (const boton of screen.getAllByRole('button')) expect(boton).toBeDisabled()
  })

  it('la dueña de la org las puede cambiar', async () => {
    auth.user = DUENA_DE_LA_ORG
    conConsultas(<OrgCategoryConfigSection />)

    expect(await screen.findByText('Negra')).toBeInTheDocument()
    expect(screen.queryByText('playtelecom:tpvConfig.orgCategories.soloDuenoOrg')).toBeNull()
    for (const boton of screen.getAllByRole('button')) expect(boton).toBeEnabled()
  })
})
