/**
 * Permisos 4e-3 (hz:1c2e2347:D7): al abrir el renglón, las dos bitácoras dicen quién autorizó con su PIN.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import es from '@/locales/es/organization.json'
import encargos from '@/locales/es/workOrders.json'

const GERENTE = 'cmhvejgq300ad2gtxbrawgh7w'
const fila = {
  id: 'log-1',
  action: 'PERMISSION_OVERRIDE_USED',
  entity: null,
  entityId: null,
  data: { authorizedByStaffVenueId: GERENTE, autorizadoPor: GERENTE },
  ipAddress: null,
  createdAt: '2026-12-21T18:00:00.000Z',
  staff: null,
  venueName: 'Sucursal de prueba',
}
const respuesta = {
  logs: [fila],
  pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
  personas: { [GERENTE]: 'Gerente Uno' },
}

vi.mock('@/services/venueActivity.service', () => ({ getVenueActivityLog: vi.fn(), getVenueActivityLogActions: vi.fn() }))
vi.mock('@/services/organizationDashboard.service', () => ({ getOrgActivityLog: vi.fn(), getOrgActivityLogActions: vi.fn() }))
vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: vi.fn() }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('react-router-dom', () => ({ useParams: () => ({ orgId: 'org-1' }), useSearchParams: () => [new URLSearchParams(), () => {}] }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))

// `t` REAL contra el español: una llave que faltara saldría cruda y se notaría.
function traducir(llave: string, opts?: Record<string, unknown>): any {
  const [ruta, espacio] = llave.split(':').reverse()
  const valor = ruta.split('.').reduce<any>((o, k) => (o == null ? o : o[k]), (espacio === 'workOrders' ? encargos : es) as any)
  if (opts?.returnObjects) return valor
  if (typeof valor !== 'string') return (opts?.defaultValue as string) ?? llave
  return valor.replace(/\{\{(\w+)\}\}/g, (_m, v) => String(opts?.[v] ?? `{{${v}}}`))
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))

import OrganizationActivityLog from '@/pages/Organization/OrganizationActivityLog'
import VenueActivityLog from '@/pages/Venue/VenueActivityLog'
import { getOrganizationVenues } from '@/services/organization.service'
import { getOrgActivityLog, getOrgActivityLogActions } from '@/services/organizationDashboard.service'
import { teamService } from '@/services/team.service'
import { getVenueActivityLog, getVenueActivityLogActions } from '@/services/venueActivity.service'

function pintar(pantalla: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{pantalla}</QueryClientProvider>)
}

const renglon = (etiqueta: string) => screen.getByText(etiqueta).parentElement!.textContent

describe('las bitácoras dicen quién autorizó', () => {
  beforeEach(() => {
    vi.mocked(getVenueActivityLog).mockResolvedValue(respuesta as any)
    vi.mocked(getVenueActivityLogActions).mockResolvedValue([])
    vi.mocked(teamService.getTeamMembers).mockResolvedValue({ data: [] } as any)
    vi.mocked(getOrgActivityLog).mockResolvedValue(respuesta as any)
    vi.mocked(getOrgActivityLogActions).mockResolvedValue([])
    vi.mocked(getOrganizationVenues).mockResolvedValue([])
  })

  it('sucursal: al abrir el renglón sale «Autorizó» con el nombre', async () => {
    pintar(<VenueActivityLog />)
    // 1 s (lo de fábrica) no alcanza con la máquina cargada: el primer pintado llega a tardar 1.4 s.
    fireEvent.click(
      await screen.findByRole('button', { name: new RegExp(es.activityLog.actions.PERMISSION_OVERRIDE_USED) }, { timeout: 4000 }),
    )
    expect(renglon('Autorizó')).toBe('AutorizóGerente Uno')
    expect(renglon('PIN de')).toBe('PIN deGerente Uno')
  })

  describe('«Cliente actualizado» (hz:2d85d6fc:D16)', () => {
    const data = { email: null, phone: '+525544102263', fields: ['lastName', 'customerGroupId', 'algoNuevo'] }
    const cliente = { ...fila, action: 'CUSTOMER_UPDATED', entity: 'Customer', entityId: GERENTE, data }
    const conCliente = { ...respuesta, logs: [cliente], personas: { [GERENTE]: 'Rosa Lirio' } }

    it('🔴 sucursal: dice a qué clienta y, en español, qué cambió', async () => {
      vi.mocked(getVenueActivityLog).mockResolvedValue(conCliente as any)
      pintar(<VenueActivityLog />)
      fireEvent.click(await screen.findByRole('button', { name: /Cliente · Rosa Lirio/ }, { timeout: 4000 }))
      expect(renglon('Datos que cambiaron')).toBe('Datos que cambiaronApellido, Grupo de clientes, algoNuevo')
    })

    it('🔴 organización: igual', async () => {
      vi.mocked(getOrgActivityLog).mockResolvedValue(conCliente as any)
      pintar(<OrganizationActivityLog />)
      fireEvent.click(await screen.findByRole('button', { name: es.activityLog.showDetails }, { timeout: 4000 }))
      expect(screen.getByText('Rosa Lirio')).toBeInTheDocument()
      expect(renglon('Datos que cambiaron')).toBe('Datos que cambiaronApellido, Grupo de clientes, algoNuevo')
    })

    it('con un SERVIDOR viejo, sin nombres, sale el código corto de siempre', async () => {
      vi.mocked(getVenueActivityLog).mockResolvedValue({ ...conCliente, personas: undefined } as any)
      pintar(<VenueActivityLog />)
      expect(await screen.findByText(`${GERENTE.slice(0, 8)}…`, {}, { timeout: 4000 })).toBeInTheDocument()
    })
  })

  it('organización: al abrir el renglón sale «Autorizó» con el nombre', async () => {
    pintar(<OrganizationActivityLog />)
    fireEvent.click(await screen.findByRole('button', { name: es.activityLog.showDetails }, { timeout: 4000 }))
    expect(renglon('Autorizó')).toBe('AutorizóGerente Uno')
    expect(renglon('PIN de')).toBe('PIN deGerente Uno')
  })
})

// «Encargos»: lo que se aprobó desde la liga no trae ficha y no es del sistema: lo hizo el cliente.
describe('las bitácoras dicen quién aprobó un encargo', () => {
  const aprobado = (via: string) => ({
    ...respuesta,
    logs: [
      {
        ...fila,
        action: 'WORK_ORDER_APPROVED',
        entity: 'WorkOrder',
        entityId: 'cmhvejgq300ad2gtxencargo1',
        data: { folio: 'E-1', quoteNumber: 2, via, name: 'Carla Prueba' },
        staff: via === 'STAFF' ? { firstName: 'Ana', lastName: 'Prueba' } : null,
      },
    ],
  })

  beforeEach(() => {
    vi.mocked(getVenueActivityLogActions).mockResolvedValue([])
    vi.mocked(teamService.getTeamMembers).mockResolvedValue({ data: [] } as any)
    vi.mocked(getOrgActivityLogActions).mockResolvedValue([])
    vi.mocked(getOrganizationVenues).mockResolvedValue([])
  })

  it('sucursal: desde la liga fue el cliente, no «Sistema», y el detalle dice cómo', async () => {
    vi.mocked(getVenueActivityLog).mockResolvedValue(aprobado('LINK') as any)
    pintar(<VenueActivityLog />)
    const boton = await screen.findByRole('button', { name: /Encargo aprobado/ }, { timeout: 4000 })
    expect(boton).toHaveTextContent('Cliente')
    expect(boton).not.toHaveTextContent('Sistema')
    fireEvent.click(boton)
    expect(renglon('Cómo se hizo')).toBe('Cómo se hizoEl cliente, desde su liga')
    expect(renglon('Versión')).toBe('Versión2')
  })

  it('organización: igual', async () => {
    vi.mocked(getOrgActivityLog).mockResolvedValue(aprobado('LINK') as any)
    pintar(<OrganizationActivityLog />)
    fireEvent.click(await screen.findByRole('button', { name: es.activityLog.showDetails }, { timeout: 4000 }))
    expect(screen.getByText('Cliente')).toBeInTheDocument()
    expect(screen.queryByText('Sistema')).not.toBeInTheDocument()
    expect(renglon('Cómo se hizo')).toBe('Cómo se hizoEl cliente, desde su liga')
  })

  it('por el cliente, en el negocio: dice qué persona fue', async () => {
    vi.mocked(getVenueActivityLog).mockResolvedValue(aprobado('STAFF') as any)
    pintar(<VenueActivityLog />)
    const boton = await screen.findByRole('button', { name: /Encargo aprobado/ }, { timeout: 4000 })
    expect(boton).toHaveTextContent('Ana Prueba')
    fireEvent.click(boton)
    expect(renglon('Cómo se hizo')).toBe('Cómo se hizoEl personal, por el cliente')
  })
})

// «Listo» no es una etapa del negocio: el SERVIDOR guarda `null`, y «—» no dice a dónde fue.
describe('las bitácoras dicen a qué etapa se movió una pieza', () => {
  const movida = (data: object, action = 'WORK_ORDER_PIECE_MOVED') => ({
    ...respuesta,
    logs: [{ ...fila, action, entity: 'WorkOrder', entityId: 'cmhvejgq300ad2gtxencargo1', data: { folio: 'E-1', piece: 'Mesa', ...data } }],
  })
  const { from, to } = es.activityLog.detailKeys

  beforeEach(() => {
    vi.mocked(getVenueActivityLogActions).mockResolvedValue([])
    vi.mocked(teamService.getTeamMembers).mockResolvedValue({ data: [] } as any)
    vi.mocked(getOrgActivityLogActions).mockResolvedValue([])
    vi.mocked(getOrganizationVenues).mockResolvedValue([])
  })

  it.each([
    ['a «Listo»', { from: 'En taller', to: null }, 'En taller', 'Listo'],
    ['de regreso', { from: null, to: 'En taller' }, 'Listo', 'En taller'],
  ])('%s: en la sucursal y en la organización', async (_caso, data, antes, despues) => {
    vi.mocked(getVenueActivityLog).mockResolvedValue(movida(data) as any)
    const { unmount } = pintar(<VenueActivityLog />)
    fireEvent.click(await screen.findByRole('button', { name: /Pieza del encargo movida/ }, { timeout: 4000 }))
    expect([renglon(from), renglon(to)]).toEqual([from + antes, to + despues])
    unmount()

    vi.mocked(getOrgActivityLog).mockResolvedValue(movida(data) as any)
    pintar(<OrganizationActivityLog />)
    fireEvent.click(await screen.findByRole('button', { name: es.activityLog.showDetails }, { timeout: 4000 }))
    expect([renglon(from), renglon(to)]).toEqual([from + antes, to + despues])
  })

  it('en cualquier otra acción, un dato vacío sigue vacío', async () => {
    vi.mocked(getVenueActivityLog).mockResolvedValue(movida({ from: 'A', to: null }, 'WORK_ORDER_CREATED') as any)
    pintar(<VenueActivityLog />)
    fireEvent.click(await screen.findByRole('button', { name: /Encargo creado/ }, { timeout: 4000 }))
    expect(renglon(to)).toBe(to + es.activityLog.words.empty)
  })
})

// Lo que movió un encargo se lee sin abrir el renglón: cuánto fue, con la misma frase de su historial.
it('las dos bitácoras dicen de cuánto fue el abono de un encargo', async () => {
  const abono = {
    ...respuesta,
    logs: [
      {
        ...fila,
        action: 'WORK_ORDER_PAYMENT_ADDED',
        entity: 'WorkOrder',
        entityId: 'cmhvejgq300ad2gtxencargo1',
        data: { folio: 'E-1', amount: 500 },
      },
    ],
  }
  vi.mocked(getVenueActivityLog).mockResolvedValue(abono as any)
  vi.mocked(getOrgActivityLog).mockResolvedValue(abono as any)
  for (const pantalla of [<VenueActivityLog />, <OrganizationActivityLog />]) {
    const { unmount } = pintar(pantalla)
    expect(await screen.findByText('Se anotó un abono de $500.00', {}, { timeout: 4000 })).toBeInTheDocument()
    unmount()
  }
})

// «Se perdonaron $300.00» recortado a «Se perdonaron $30…» es otra cifra: el renglón crece en vez de cortarlo.
it('en la bitácora de la sucursal, el importe de un encargo nunca se corta; los demás títulos siguen en un renglón', async () => {
  const perdonado = {
    ...fila,
    id: 'l2',
    action: 'WORK_ORDER_FORGIVEN',
    entity: 'WorkOrder',
    data: { folio: 'E-1', amount: 300, reason: 'Buen cliente' },
  }
  const creado = { ...perdonado, id: 'l3', action: 'WORK_ORDER_CREATED', data: { folio: 'E-1' } }
  vi.mocked(getVenueActivityLog).mockResolvedValue({ ...respuesta, logs: [perdonado, creado] } as any)
  pintar(<VenueActivityLog />)
  expect(await screen.findByText('Se perdonaron $300.00. Motivo: Buen cliente', {}, { timeout: 4000 })).not.toHaveClass('sm:truncate')
  expect(screen.getByText('Encargo creado')).toHaveClass('sm:truncate')
})
