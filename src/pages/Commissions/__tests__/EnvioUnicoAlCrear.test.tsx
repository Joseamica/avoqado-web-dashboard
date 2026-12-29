// ft-graves, D-D1 (full-testing final): un doble clic en «Crear Configuración» creó dos esquemas idénticos y, con filtro de
// categorías, los dos pagaron ($20 en vez de $10). El botón se apagaba con `isPending`, que llega tarde: los dos clics salían
// antes. Ahora cada botón que crea algo en Comisiones tiene un candado síncrono y manda `Idempotency-Key`. Aquí: dos clics en el
// MISMO instante ⇒ una sola llamada, con clave; y la clave sigue a la operación, no al clic.
import { createRef, type ReactNode } from 'react'
import { AxiosError } from 'axios'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CommissionSetupPanel from '../components/setup-panel/CommissionSetupPanel'
import CreateCommissionWizard, { type WizardHandle } from '../components/wizard/CreateCommissionWizard'
import CreateTierDialog from '../components/CreateTierDialog'
import CreateOverrideDialog from '../components/CreateOverrideDialog'
import CreateGoalDialog from '../components/CreateGoalDialog'
import { initialState } from '../components/setup-panel/useSetupReducer'
import type { CommissionSetupState } from '../components/setup-panel/types'
import { olvidarPendientes } from '../envioUnico'

const m = vi.hoisted(() => ({
  crearAlta: vi.fn(async (_venueId: string, _input: unknown, _clave?: string) => ({ id: 'c-panel', filterByStaff: false })),
  crear: vi.fn(async (_input: unknown) => ({ id: 'c-nuevo' })),
  crearNivel: vi.fn(async (_input: unknown) => ({})),
  crearExcepcion: vi.fn(async (_input: unknown) => ({})),
  crearMeta: vi.fn(async (_input: unknown) => ({})),
  estadoDelPanel: null as null | CommissionSetupState,
  toast: vi.fn(),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: null }) }))
vi.mock('@/hooks/use-role-config', () => {
  const valor = { activeRoles: [{ role: 'WAITER' }], getDisplayName: (r: string) => r }
  return { useRoleConfig: () => valor, default: () => valor }
})
vi.mock('@/hooks/useCommissions', () => ({
  // El panel refresca con `commissionKeys.all` al crear (y si falla después de crear el esquema).
  commissionKeys: { all: ['commissions'] },
  useCreateCommissionConfig: () => ({ mutateAsync: m.crear, isPending: false }),
  useCreateOrgCommissionConfig: () => ({ mutateAsync: m.crear, isPending: false }),
  useEffectiveCommissionConfigs: () => ({ data: [] }),
  useCreateCommissionTier: () => ({ mutateAsync: m.crearNivel, isPending: false }),
  useUpdateCommissionTier: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateCommissionOverride: () => ({ mutateAsync: m.crearExcepcion, isPending: false }),
  useUpdateCommissionOverride: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSalesGoal: () => ({ mutateAsync: m.crearMeta, isPending: false }),
  useUpdateSalesGoal: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/services/commission.service', () => ({
  commissionService: { createConfig: m.crearAlta, deleteConfig: vi.fn(), createTiersBatch: vi.fn(async () => []), createOverride: vi.fn() },
}))
vi.mock('@/services/team.service', () => ({
  teamService: {
    getTeamMembers: vi.fn(async () => ({
      data: [
        { id: 'sv-ana', staffId: 'staff-ana', firstName: 'Ana', lastName: 'Ruiz', role: 'WAITER' },
        { id: 'sv-beto', staffId: 'staff-beto', firstName: 'Beto', lastName: 'Lara', role: 'WAITER' },
        { id: 'sv-caro', staffId: 'staff-caro', firstName: 'Caro', lastName: 'Gil', role: 'WAITER' },
      ],
    })),
  },
}))
vi.mock('@/services/menu.service', () => ({ getMenuCategories: vi.fn(async () => []) }))
vi.mock('../components/wizard/LiveExample', () => ({ default: () => null, TieredExample: () => null }))
vi.mock('../components/wizard/CategoryFilter', () => ({ default: () => null }))
vi.mock('../components/setup-panel/useSetupReducer', async importOriginal => {
  const real = await importOriginal<typeof import('../components/setup-panel/useSetupReducer')>()
  return { ...real, initialState: () => (m.estadoDelPanel ? structuredClone(m.estadoDelPanel) : real.initialState()) }
})

const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const conEstado = (status: number) => Object.assign(new Error(`status ${status}`), { response: { status, data: { message: 'x' } } })
/** Dos clics en el MISMO instante, antes de que React vuelva a pintar el botón. */
const dobleClic = (el: HTMLElement) =>
  act(() => {
    el.click()
    el.click()
  })
const dobleEnvio = (form: HTMLFormElement) =>
  act(() => {
    fireEvent.submit(form)
    fireEvent.submit(form)
  })

beforeEach(() => {
  vi.clearAllMocks()
  olvidarPendientes()
  const s = initialState()
  s.name.value = 'Bebidas 10%'
  m.estadoDelPanel = s
})

describe('panel de la sucursal («Crear Configuración»)', () => {
  const boton = () => screen.getByRole('button', { name: 'setup.createButton' })

  it('🔴 dos clics en el mismo instante crean UN esquema, con Idempotency-Key', async () => {
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    await dobleClic(boton())
    await waitFor(() => expect(m.crearAlta).toHaveBeenCalled())
    await act(async () => {})
    expect(m.crearAlta).toHaveBeenCalledTimes(1)
    expect(m.crearAlta.mock.calls[0][2]).toMatch(UUID)
  })

  it('🔴 sin respuesta, volver a crear lo mismo manda la MISMA clave; tras un 4xx, una nueva', async () => {
    m.crearAlta.mockRejectedValueOnce(sinRespuesta()).mockRejectedValueOnce(conEstado(400))
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    fireEvent.click(boton())
    await waitFor(() => expect(m.crearAlta).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(boton()).not.toBeDisabled())
    fireEvent.click(boton())
    await waitFor(() => expect(m.crearAlta).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(boton()).not.toBeDisabled())
    fireEvent.click(boton())
    await waitFor(() => expect(m.crearAlta).toHaveBeenCalledTimes(3))
    const [primera, segunda, tercera] = m.crearAlta.mock.calls.map(c => c[2])
    expect(segunda).toBe(primera)
    expect(tercera).not.toBe(segunda)
  })
})

describe('asistente (organización)', () => {
  it('🔴 dos envíos en el mismo instante crean UN esquema, con clave', async () => {
    const ref = createRef<WizardHandle>()
    render(<CreateCommissionWizard ref={ref} onSuccess={() => {}} isOrgLevel hideNavigation />, { wrapper: envolver })
    await act(async () => {
      await Promise.all([ref.current!.submit(), ref.current!.submit()])
    })
    expect(m.crear).toHaveBeenCalledTimes(1)
    expect((m.crear.mock.calls[0][0] as { clave?: string }).clave).toMatch(UUID)
  })
})

describe('nivel, excepción y meta', () => {
  it('🔴 «Crear nivel»: dos envíos en el mismo instante crean UNO, con clave', async () => {
    render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={1} />, { wrapper: envolver })
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Bronce' } })
    await dobleEnvio(document.querySelector('form')!)
    await waitFor(() => expect(m.crearNivel).toHaveBeenCalled())
    await act(async () => {})
    expect(m.crearNivel).toHaveBeenCalledTimes(1)
    expect((m.crearNivel.mock.calls[0][0] as { clave?: string }).clave).toMatch(UUID)
  })

  it('🔴 «Agregar excepción»: dos envíos en el mismo instante crean UNA, con clave', async () => {
    render(<CreateOverrideDialog open onOpenChange={() => {}} configId="c1" calcType="PERCENTAGE" />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByText('Ana Ruiz'))
    await dobleEnvio(document.querySelector('form')!)
    await waitFor(() => expect(m.crearExcepcion).toHaveBeenCalled())
    await act(async () => {})
    expect(m.crearExcepcion).toHaveBeenCalledTimes(1)
    expect((m.crearExcepcion.mock.calls[0][0] as { clave?: string }).clave).toMatch(UUID)
  })

  it('🔴 «Crear meta»: dos envíos en el mismo instante crean UNA, con clave', async () => {
    render(<CreateGoalDialog open onOpenChange={() => {}} />, { wrapper: envolver })
    await dobleEnvio(document.querySelector('form')!)
    await waitFor(() => expect(m.crearMeta).toHaveBeenCalled())
    await act(async () => {})
    expect(m.crearMeta).toHaveBeenCalledTimes(1)
    expect((m.crearMeta.mock.calls[0][0] as { clave?: string }).clave).toMatch(UUID)
  })

  it('🔴 una meta que quedó sin respuesta no cierra el diálogo y el reintento manda la misma clave', async () => {
    const cerrar = vi.fn()
    m.crearMeta.mockRejectedValueOnce(sinRespuesta())
    render(<CreateGoalDialog open onOpenChange={cerrar} />, { wrapper: envolver })
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(m.crearMeta).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(cerrar).not.toHaveBeenCalled()
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(m.crearMeta).toHaveBeenCalledTimes(2))
    const [primera, segunda] = m.crearMeta.mock.calls.map(c => (c[0] as { clave?: string }).clave)
    expect(segunda).toBe(primera)
  })
})

// hz:fefe1a4f:D4 (Codex r7 #5 y #6): al vencer el plazo decía «Error al crear» de algo que quizá sí se creó, y en las metas cada persona esperaba otros 45 s.
describe('si no se supo si quedó, se dice así', () => {
  const vencido = () => new AxiosError('timeout of 45000ms exceeded', 'ECONNABORTED')
  const dijo = () => m.toast.mock.calls.map(c => c[0] as { title?: string; description?: string })
  const seDijoLaDuda = async () => {
    await waitFor(() => expect(dijo()).toHaveLength(1))
    expect(dijo()[0]).toMatchObject({ title: 'errors.uncertainTitle', description: 'errors.uncertain' })
  }

  it('🔴 panel de la sucursal', async () => {
    m.crearAlta.mockRejectedValueOnce(vencido())
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('button', { name: 'setup.createButton' }))
    await seDijoLaDuda()
  })

  it('🔴 asistente', async () => {
    m.crear.mockRejectedValueOnce(vencido())
    const ref = createRef<WizardHandle>()
    render(<CreateCommissionWizard ref={ref} onSuccess={() => {}} isOrgLevel hideNavigation />, { wrapper: envolver })
    await act(async () => ref.current!.submit())
    await seDijoLaDuda()
  })

  it('🔴 nivel', async () => {
    m.crearNivel.mockRejectedValueOnce(vencido())
    render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={1} />, { wrapper: envolver })
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Bronce' } })
    fireEvent.submit(document.querySelector('form')!)
    await seDijoLaDuda()
  })

  it('🔴 excepción', async () => {
    m.crearExcepcion.mockRejectedValueOnce(vencido())
    render(<CreateOverrideDialog open onOpenChange={() => {}} configId="c1" calcType="PERCENTAGE" />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByText('Ana Ruiz'))
    fireEvent.submit(document.querySelector('form')!)
    await seDijoLaDuda()
  })

  it('🔴 metas de tres personas: a la primera duda se detiene, no sigue esperando por las demás; repetir manda las mismas llaves', async () => {
    m.crearMeta.mockResolvedValueOnce({}).mockRejectedValueOnce(vencido())
    const cerrar = vi.fn()
    render(<CreateGoalDialog open onOpenChange={cerrar} />, { wrapper: envolver })
    fireEvent.click(screen.getAllByRole('combobox')[0])
    for (const nombre of ['Ana Ruiz', 'Beto Lara', 'Caro Gil']) fireEvent.click(await screen.findByText(nombre))
    fireEvent.submit(document.querySelector('form')!)
    await seDijoLaDuda()
    expect(m.crearMeta).toHaveBeenCalledTimes(2)
    expect(cerrar).not.toHaveBeenCalled()
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
    const envios = m.crearMeta.mock.calls.map(c => c[0] as { staffId: string; clave: string })
    expect(envios.map(e => e.staffId)).toEqual(['staff-ana', 'staff-beto', 'staff-ana', 'staff-beto', 'staff-caro'])
    expect(envios.slice(2, 4).map(e => e.clave)).toEqual(envios.slice(0, 2).map(e => e.clave))
  })

  it('un rechazo de verdad sigue diciendo que falló', async () => {
    m.crearNivel.mockRejectedValueOnce(conEstado(400))
    render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={1} />, { wrapper: envolver })
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Bronce' } })
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(dijo()[0]).toMatchObject({ title: 'errors.createError', description: 'x' }))
  })
})
