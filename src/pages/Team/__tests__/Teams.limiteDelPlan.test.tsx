// Equipo, «ya no caben más»: con `limite` (planes nuevos) la ventana y el aviso rojo dicen el plan que el negocio tiene; sin él,
// salen como siempre. Traductor i18next de verdad con es/*.json, para que el singular/plural sea el real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeatStatus } from '@/services/features.service'
import Teams from '../Teams'

const m = vi.hoisted(() => ({
  rol: 'OWNER',
  leerCupo: vi.fn(),
  toast: vi.fn(),
  mensajeDelServidor:
    'Llegaste al límite de 3 usuarios de tu plan Básico (incluye invitaciones pendientes). Mejora a Pro para agregar usuarios ilimitados.',
}))

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const [rh, team, common] = (
    await Promise.all([import('@/locales/es/rh.json'), import('@/locales/es/team.json'), import('@/locales/es/common.json')])
  ).map(x => x.default)
  const i18n = createInstance()
  await i18n.init({ lng: 'es', resources: { es: { rh, team, common } }, defaultNS: 'common', interpolation: { escapeValue: false } })
  const traductores = new Map<string, unknown>()
  return {
    useTranslation: (ns = 'common') => {
      if (!traductores.has(ns)) traductores.set(ns, { t: i18n.getFixedT('es', ns), i18n })
      return traductores.get(ns)
    },
  }
})
vi.mock('@/api', () => ({ default: { get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({}) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ staffInfo: { role: m.rol }, activeVenue: { timezone: 'America/Mexico_City' } }),
}))
// Como de verdad: la gerente no trae los permisos de facturación.
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: m.rol, can: (p: string) => m.rol === 'OWNER' || !p.startsWith('billing:') }),
}))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/useTeamInvitationTour', () => ({ useTeamInvitationTour: () => {} }))
vi.mock('@/services/features.service', () => ({ getVenueSeatStatus: (...a: unknown[]) => m.leerCupo(...a) }))
vi.mock('@/hooks/useRh', () => ({ useInvalidarConteosDePuesto: () => () => {}, usePositions: () => ({ data: undefined }) }))
vi.mock('../AsistenciaSettings', () => ({ default: () => null }))
vi.mock('../components/EditTeamMemberForm', () => ({ default: () => null }))
// El formulario de verdad llama a esto, con el mensaje del 403, cuando el SERVIDOR contesta SEAT_CAP_REACHED.
vi.mock('../components/InviteTeamMemberDialog', () => ({
  default: ({ onSeatCapReached }: { onSeatCapReached?: (mensaje: string) => void }) => (
    <button onClick={() => onSeatCapReached?.(m.mensajeDelServidor)}>rechazo del servidor</button>
  ),
}))
vi.mock('@/services/team.service', () => ({
  default: {
    getTeamMembers: async () => ({
      data: [],
      meta: { totalCount: 0, pageSize: 20, currentPage: 1, totalPages: 0, hasNextPage: false, hasPrevPage: false },
    }),
    getPendingInvitations: async () => ({ data: [] }),
  },
}))

beforeEach(() => {
  m.rol = 'OWNER'
  m.leerCupo.mockReset()
  m.toast.mockReset()
})

const lleno = (cupo: Partial<SeatStatus>) => ({ allowed: false, exempt: false, current: cupo.cap, ...cupo })

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Teams />
      </MemoryRouter>
    </QueryClientProvider>,
  )

// El candado en el botón dice que el cupo ya se leyó.
const cupoLeido = () => waitFor(() => expect(document.querySelector('[data-tour="team-invite-btn"] .lucide-lock')).not.toBeNull())

const montar = async (cupo: Partial<SeatStatus>) => {
  m.leerCupo.mockResolvedValue(lleno(cupo))
  pintar()
  await cupoLeido()
}

const abrirVentana = () => {
  fireEvent.click(document.querySelector('[data-tour="team-invite-btn"]') as HTMLElement)
  return within(screen.getByRole('dialog'))
}

const casos: [string, Partial<SeatStatus>, string, string, string][] = [
  [
    'sin `limite` sale como hoy',
    { cap: 2 },
    'Llegaste al límite de tu plan Gratis',
    'El plan Gratis permite 2 usuarios. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
  [
    'el que sube no tiene límite',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
  [
    'el que sube tiene número',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Plus', usuarios: 10 } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Mejora a Plus para tener hasta 10 usuarios.',
    'Mejora a Plus',
  ],
  [
    'no hay a cuál subir',
    { cap: 25, limite: { plan: 'Plus', sube: null } },
    'Llegaste al límite de tu plan Plus',
    'Tu plan Plus permite 25 usuarios. Escríbenos para agregar más.',
    'Ver mi plan',
  ],
  [
    'tope de 1: singular',
    { cap: 1, limite: { plan: 'Solo', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Solo',
    'Tu plan Solo permite 1 usuario. Mejora a Pro para agregar usuarios ilimitados.',
    'Mejora a Pro',
  ],
]

describe('Equipo: «Llegaste al límite» dice el plan que tiene', () => {
  it.each(casos)('%s', async (_caso, cupo, titulo, texto, boton) => {
    await montar(cupo)
    const ventana = abrirVentana()
    expect(ventana.getByRole('heading', { name: titulo })).toBeInTheDocument()
    expect(ventana.getByText(texto)).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: boton })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'rechazo del servidor', hidden: true }))
    expect(m.toast).toHaveBeenCalledWith({ title: titulo, description: texto, variant: 'destructive' })
  })
})

const casosSinPermiso: [string, Partial<SeatStatus>, string, string][] = [
  [
    'con `limite`',
    { cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } },
    'Llegaste al límite de tu plan Básico',
    'Tu plan Básico permite 3 usuarios. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
  [
    'sin `limite`',
    { cap: 2 },
    'Llegaste al límite de tu plan Gratis',
    'El plan Gratis permite 2 usuarios. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
  [
    'tope de 1: singular',
    { cap: 1, limite: { plan: 'Solo', sube: null } },
    'Llegaste al límite de tu plan Solo',
    'Tu plan Solo permite 1 usuario. Para agregar más, pídele a quien administra el plan que lo mejore.',
  ],
]

describe('Equipo: quien no puede mejorar el plan no ve el botón que la rebotaría', () => {
  it.each(casosSinPermiso)('gerente, %s', async (_caso, cupo, titulo, texto) => {
    m.rol = 'MANAGER'
    await montar(cupo)
    const ventana = abrirVentana()
    expect(ventana.getByRole('heading', { name: titulo })).toBeInTheDocument()
    expect(ventana.getByText(texto)).toBeInTheDocument()
    expect(ventana.queryByRole('button', { name: /Mejora|Ver mi plan|Cancelar/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'rechazo del servidor', hidden: true }))
    expect(m.toast).toHaveBeenCalledWith({ title: titulo, description: texto, variant: 'destructive' })

    fireEvent.click(ventana.getByRole('button', { name: 'Entendido' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

// Sin el cupo no se sabe qué plan tiene, y «tu plan Gratis» era inventado. El 403 sí lo nombra (Codex r1 #4).
describe('Equipo: el SERVIDOR rechaza antes de haber leído el cupo', () => {
  const rechazar = () => {
    fireEvent.click(screen.getByRole('button', { name: 'rechazo del servidor' }))
    expect(m.toast.mock.calls).toEqual([[{ title: 'Error', description: m.mensajeDelServidor, variant: 'destructive' }]])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Gratis')
  }

  it('el cupo no llega nunca: el aviso rojo dice el mensaje del SERVIDOR y la ventana no se abre', () => {
    m.leerCupo.mockReturnValue(new Promise(() => {}))
    pintar()
    rechazar()
  })

  it('su lectura falló: lo mismo, y el siguiente toque ya abre la ventana con su plan', async () => {
    m.leerCupo.mockRejectedValueOnce(new Error('sin cupo'))
    pintar()
    await waitFor(() => expect(m.leerCupo.mock.settledResults[0]?.type).toBe('rejected'))
    m.leerCupo.mockResolvedValue(lleno({ cap: 3, limite: { plan: 'Básico', sube: { plan: 'Pro', usuarios: null } } }))
    rechazar()

    await cupoLeido()
    expect(abrirVentana().getByRole('heading', { name: 'Llegaste al límite de tu plan Básico' })).toBeInTheDocument()
  })
})
