import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { EffectiveDeviceCapabilities } from '@/services/tpv.service'
import type { OrgTerminal } from '@/services/organizationDashboard.service'
import { TpvCommandType } from '@/types/tpv-commands'
import { OrgTerminalDrawer } from '@/pages/Organization/components/OrgTerminalDrawer'
import { OrgTerminalsBulkBar } from '@/pages/Organization/components/OrgTerminalsBulkBar'
import { RemoteCommandPanel } from '../RemoteCommandPanel'

const mocks = vi.hoisted(() => ({
  sendTpvCommand: vi.fn(),
  sendRemoteActivation: vi.fn(),
  bulkCommandOrgTerminals: vi.fn(),
  getOrgTerminalById: vi.fn(),
  getOrgAppVersions: vi.fn(),
  getAppUpdates: vi.fn(),
}))

vi.mock('@/services/tpv.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/tpv.service')>()),
  sendTpvCommand: mocks.sendTpvCommand,
}))

vi.mock('@/services/organizationDashboard.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/organizationDashboard.service')>()),
  bulkCommandOrgTerminals: mocks.bulkCommandOrgTerminals,
  getOrgTerminalById: mocks.getOrgTerminalById,
  getOrgAppVersions: mocks.getOrgAppVersions,
}))

vi.mock('@/services/superadmin-terminals.service', () => ({
  terminalAPI: {
    getAppUpdates: mocks.getAppUpdates,
    sendRemoteActivation: mocks.sendRemoteActivation,
  },
}))

vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket: null }),
}))

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}))

vi.mock('@/components/PermissionGate', () => ({
  PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

// Borrar de fábrica ahora lo deciden el permiso del venue (panel) y la membresía de dueño de la organización
// (cajón). Estas pruebas son de CAPACIDADES del aparato: el panel sin ese permiso (como antes, sin `isOwnerPlus`)
// y el cajón con el dueño de la org (como antes, sin candado de rol). Las reglas en sí se prueban en
// RemoteCommandPanel.factoryReset.test.tsx y OrgTerminalDrawer.ownerOnly.test.tsx.
// Las casillas de cada comando (Bloquear, Reiniciar…, hz:30cef9bc:D2) se prenden todas: aquí se prueban las capacidades.
const puede = (permiso: string) => permiso !== 'tpv-factory-reset:execute'
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: puede,
    canAny: (lista: string[]) => lista.some(puede),
    canAll: (lista: string[]) => lista.every(puede),
  }),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', organizationName: 'Org', role: 'OWNER', masterCatalogVisible: false }] },
  }),
}))

vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDateTime: (value: string) => value }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}))

vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ children }: { children: ReactNode }) => <>{children}</>,
  SheetContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

const baseCapabilities: EffectiveDeviceCapabilities = {
  requiresActivation: false,
  canManagePaymentConfiguration: false,
  canAcceptTerminalPaymentRequests: false,
  customerDisplay: {
    presence: 'UNKNOWN',
    invertibility: 'UNKNOWN',
    canRequestInversion: false,
    observedAt: null,
    stale: true,
  },
  supportedRemoteCommands: [],
}

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  const result = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
  return {
    client,
    ...result,
    rerenderWithClient(nextUi: ReactNode) {
      result.rerender(<QueryClientProvider client={client}>{nextUi}</QueryClientProvider>)
    },
  }
}

const remoteDefaults: Omit<ComponentProps<typeof RemoteCommandPanel>, 'supportedRemoteCommands'> = {
  terminalId: 'device-1',
  terminalName: 'Caja',
  isOnline: true,
  actionBlock: null,
  isLocked: false,
  isInMaintenance: false,
  activationPending: false,
  venueId: 'venue-1',
}

function orgTerminal(capabilities: EffectiveDeviceCapabilities): OrgTerminal {
  return {
    id: 'device-1',
    name: 'Caja',
    serialNumber: null,
    type: 'POS',
    status: 'ACTIVE',
    brand: null,
    model: null,
    version: null,
    lastHeartbeat: null,
    ipAddress: null,
    healthScore: null,
    isLocked: false,
    assignedMerchantIds: [],
    activatedAt: null,
    activationCode: null,
    activationCodeExpiry: null,
    venue: { id: 'venue-1', name: 'Sucursal', slug: 'sucursal' },
    capabilities,
    customerDisplayInverted: false,
    customerDisplayRequest: null,
    selfRegistered: true,
  }
}

describe('capability-aware device actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getOrgAppVersions.mockResolvedValue([])
    mocks.getAppUpdates.mockResolvedValue([])
    mocks.sendTpvCommand.mockResolvedValue({})
    mocks.sendRemoteActivation.mockResolvedValue({})
    mocks.bulkCommandOrgTerminals.mockResolvedValue({ total: 2, succeeded: 2, failed: 0, results: [] })
  })

  it('renders no remote panel when the exact device allowlist is empty', () => {
    renderWithClient(<RemoteCommandPanel {...remoteDefaults} supportedRemoteCommands={[]} />)
    expect(screen.queryByText('commands.remoteCommands')).not.toBeInTheDocument()
  })

  it('renders and executes only commands present in the exact allowlist', async () => {
    renderWithClient(
      <RemoteCommandPanel {...remoteDefaults} supportedRemoteCommands={[TpvCommandType.RESTART]} />,
    )

    expect(screen.getByText('commands.types.RESTART')).toBeInTheDocument()
    expect(screen.queryByText('commands.types.SYNC_DATA')).not.toBeInTheDocument()
    expect(screen.queryByText('actions.unlocked')).not.toBeInTheDocument()
    expect(screen.queryByText('actions.maintenance')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('commands.types.RESTART'))
    fireEvent.click(screen.getByText('commands.execute'))
    await waitFor(() => {
      expect(mocks.sendTpvCommand).toHaveBeenCalledWith(
        'device-1',
        TpvCommandType.RESTART,
        undefined,
        expect.anything(),
      )
    })
  })

  it('does not show the opposite state transition unless that exact transition is supported', () => {
    renderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        isLocked
        isInMaintenance
        supportedRemoteCommands={[TpvCommandType.LOCK, TpvCommandType.MAINTENANCE_MODE]}
      />,
    )

    expect(screen.queryByText('actions.locked')).not.toBeInTheDocument()
    expect(screen.queryByText('actions.maintenance')).not.toBeInTheDocument()
  })

  it('closes an A confirmation when the panel identity changes instead of sending it to cached B', () => {
    const { rerenderWithClient } = renderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        terminalId="device-a"
        venueId="venue-a"
        supportedRemoteCommands={[TpvCommandType.RESTART]}
      />,
    )

    fireEvent.click(screen.getByText('commands.types.RESTART'))
    expect(screen.getByText('commands.execute')).toBeInTheDocument()

    rerenderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        terminalId="device-b"
        venueId="venue-b"
        supportedRemoteCommands={[TpvCommandType.RESTART]}
      />,
    )

    expect(screen.queryByText('commands.execute')).not.toBeInTheDocument()
    expect(mocks.sendTpvCommand).not.toHaveBeenCalled()
  })

  it('keeps unresolved A pending state and invalidation scoped away from B', async () => {
    let resolveA!: (value: object) => void
    mocks.sendTpvCommand.mockImplementationOnce(
      () => new Promise<object>(resolve => {
        resolveA = resolve
      }),
    )
    const { client, rerenderWithClient } = renderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        terminalId="device-a"
        venueId="venue-a"
        supportedRemoteCommands={[TpvCommandType.RESTART]}
      />,
    )
    const invalidateQueries = vi.spyOn(client, 'invalidateQueries')

    fireEvent.click(screen.getByText('commands.types.RESTART'))
    fireEvent.click(screen.getByText('commands.execute'))
    await waitFor(() => expect(mocks.sendTpvCommand).toHaveBeenCalledWith(
      'device-a',
      TpvCommandType.RESTART,
      undefined,
      expect.anything(),
    ))

    rerenderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        terminalId="device-b"
        venueId="venue-b"
        supportedRemoteCommands={[TpvCommandType.RESTART]}
      />,
    )

    expect(screen.getByText('commands.types.RESTART').closest('button')).not.toBeDisabled()
    resolveA({})
    await waitFor(() => {
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['tpv', 'venue-a', 'device-a'] })
    })
    expect(invalidateQueries).not.toHaveBeenCalledWith({ queryKey: ['tpv', 'venue-b', 'device-b'] })
  })

  it('does not expose remote activation for a non-activatable self-registered POS even with a contradictory allowlist', () => {
    renderWithClient(
      <RemoteCommandPanel
        {...remoteDefaults}
        activationPending={false}
        isSuperadmin
        supportedRemoteCommands={[TpvCommandType.REMOTE_ACTIVATE]}
      />,
    )

    expect(screen.queryByText('commands.remoteActivate')).not.toBeInTheDocument()
    expect(mocks.sendRemoteActivation).not.toHaveBeenCalled()
  })

  it('keeps management actions but hides unsupported POS lifecycle, payment, and remote actions in the org drawer', () => {
    renderWithClient(
      <OrgTerminalDrawer
        orgId="org-1"
        terminalId="device-1"
        fromCache={orgTerminal(baseCapabilities)}
        onClose={vi.fn()}
        onCommand={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onEditMerchants={vi.fn()}
        onGenerateActivationCode={vi.fn()}
        onRemoteActivate={vi.fn()}
        onRevokeSessions={vi.fn()}
      />,
    )

    expect(screen.getByText('terminals.actions.edit')).toBeInTheDocument()
    expect(screen.getByText('terminals.actions.revokeSessions')).toBeInTheDocument()
    expect(screen.queryByText('terminals.actions.restart')).not.toBeInTheDocument()
    expect(screen.queryByText('terminals.actions.generateCode')).not.toBeInTheDocument()
    expect(screen.queryByText('terminals.drawer.merchants')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('terminals.drawer.dangerZone'))
    expect(screen.queryByText('terminals.actions.delete')).not.toBeInTheDocument()
    expect(screen.queryByText('terminals.actions.factoryReset')).not.toBeInTheDocument()
  })

  it.each([
    ['its request is in flight', 'AVQD-1', true],
    ['the serial number is missing, and says so', null, false],
  ])('turns off the org drawer activation button while %s (hz:4c6cc82a:D13)', (_case, serialNumber, isRemoteActivateBusy) => {
    const capabilities = { ...baseCapabilities, requiresActivation: true, supportedRemoteCommands: [TpvCommandType.REMOTE_ACTIVATE] }
    renderWithClient(
      <OrgTerminalDrawer
        orgId="org-1"
        terminalId="device-1"
        fromCache={{ ...orgTerminal(capabilities), serialNumber, status: 'INACTIVE', activatedAt: null }}
        onClose={vi.fn()}
        onCommand={vi.fn()}
        onRemoteActivate={vi.fn()}
        isRemoteActivateBusy={isRemoteActivateBusy}
      />,
    )

    expect(screen.getByRole('button', { name: 'terminals.actions.remoteActivate' })).toBeDisabled()
    expect(screen.queryAllByText('terminals.actions.remoteActivateNoSerial')).toHaveLength(serialNumber ? 0 : 1)
  })

  it.each([
    ['still in the origin venue: the server rejects it, so it is off and says why', 'venue-1', 'venue-2', true],
    ['already in the destination venue: the server activates it', 'venue-0', 'venue-1', false],
  ])('org drawer activation while moving venues, %s (hz:4c6cc82a:D13)', (_case, fromVenueId, toVenueId, off) => {
    const capabilities = { ...baseCapabilities, requiresActivation: true, supportedRemoteCommands: [TpvCommandType.REMOTE_ACTIVATE] }
    renderWithClient(
      <OrgTerminalDrawer
        orgId="org-1"
        terminalId="device-1"
        fromCache={{
          ...orgTerminal(capabilities),
          serialNumber: 'AVQD-1',
          status: 'INACTIVE',
          activatedAt: null,
          migration: { inProgress: true, commandId: 'c1', fromVenueId, toVenueId },
        }}
        onClose={vi.fn()}
        onCommand={vi.fn()}
        onRemoteActivate={vi.fn()}
      />,
    )

    expect((screen.getByRole('button', { name: 'terminals.actions.remoteActivate' }) as HTMLButtonElement).disabled).toBe(off)
    expect(screen.queryAllByText('terminals.actions.remoteActivateMoving')).toHaveLength(off ? 1 : 0)
  })

  it('shows only a provisioned TPV action set in the org drawer', () => {
    const capabilities = {
      ...baseCapabilities,
      requiresActivation: true,
      canManagePaymentConfiguration: true,
      supportedRemoteCommands: [TpvCommandType.RESTART, TpvCommandType.FACTORY_RESET],
    }

    renderWithClient(
      <OrgTerminalDrawer
        orgId="org-1"
        terminalId="device-1"
        fromCache={{ ...orgTerminal(capabilities), selfRegistered: false }}
        onClose={vi.fn()}
        onCommand={vi.fn()}
        onEditMerchants={vi.fn()}
        onGenerateActivationCode={vi.fn()}
        onRemoteActivate={vi.fn()}
        onDelete={vi.fn()}
      />,
    )

    expect(screen.getByText('terminals.actions.restart')).toBeInTheDocument()
    expect(screen.getByText('terminals.actions.generateCode')).toBeInTheDocument()
    expect(screen.getByText('terminals.drawer.merchants')).toBeInTheDocument()
    fireEvent.click(screen.getByText('terminals.drawer.dangerZone'))
    expect(screen.getByText('terminals.actions.factoryReset')).toBeInTheDocument()
    expect(screen.getByText('terminals.actions.delete')).toBeInTheDocument()
    expect(screen.queryByText('terminals.actions.syncData')).not.toBeInTheDocument()
  })

  const todos = { ...baseCapabilities, requiresActivation: true, supportedRemoteCommands: Object.values(TpvCommandType) }

  it.each(['ACTIVE', 'RETIRED'] as const)('cajón %s: los comandos sólo si no está retirada; «Cerrar sesiones» siempre (hz:7d798c6d:D8)', async status => {
    mocks.getOrgAppVersions.mockResolvedValue([{ versionCode: 2, versionName: '2.0.0', isLatest: true }])
    renderWithClient(
      <OrgTerminalDrawer
        orgId="org-1"
        terminalId="device-1"
        fromCache={{ ...orgTerminal(todos), status, selfRegistered: false }}
        onClose={vi.fn()}
        onCommand={vi.fn()}
        onUpdateVersion={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onGenerateActivationCode={vi.fn()}
        onRemoteActivate={vi.fn()}
        onRevokeSessions={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByText('terminals.drawer.dangerZone'))
    const comandos = ['restart', 'syncData', 'lock', 'maintenance', 'remoteActivate', 'factoryReset']

    if (status === 'ACTIVE') {
      for (const accion of comandos) expect(screen.getByText(`terminals.actions.${accion}`)).toBeInTheDocument()
      expect(await screen.findByText('terminals.drawer.updateApp')).toBeInTheDocument()
    } else {
      for (const accion of comandos) expect(screen.queryByText(`terminals.actions.${accion}`)).not.toBeInTheDocument()
      expect(screen.queryByText('terminals.drawer.updateApp')).not.toBeInTheDocument()
      expect(mocks.getOrgAppVersions).not.toHaveBeenCalled()
    }
    expect(screen.getByText('terminals.actions.edit')).toBeInTheDocument()
    expect(screen.getByText('terminals.actions.revokeSessions')).toBeInTheDocument()
    expect(screen.getByText('terminals.actions.delete')).toBeInTheDocument()
  })

  it('en lote, una retirada en la selección no deja ningún comando (hz:7d798c6d:D8)', () => {
    renderWithClient(
      <OrgTerminalsBulkBar
        orgId="org-1"
        selected={[orgTerminal(todos), { ...orgTerminal(todos), id: 'device-2', status: 'RETIRED' }]}
        onClear={vi.fn()}
        onComplete={vi.fn()}
      />,
    )

    expect(screen.getByText('terminals.bulk.noCommonActions')).toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.RESTART')).not.toBeInTheDocument()
  })

  it('offers org bulk actions only from the capability intersection of every selected device', () => {
    const first = orgTerminal({
      ...baseCapabilities,
      supportedRemoteCommands: [TpvCommandType.RESTART, TpvCommandType.SYNC_DATA],
    })
    const second = {
      ...orgTerminal({
        ...baseCapabilities,
        supportedRemoteCommands: [TpvCommandType.RESTART, TpvCommandType.LOCK],
      }),
      id: 'device-2',
      name: 'Teléfono',
    }

    renderWithClient(
      <OrgTerminalsBulkBar
        orgId="org-1"
        selected={[first, second]}
        onClear={vi.fn()}
        onComplete={vi.fn()}
      />,
    )

    expect(screen.getByText('terminals.bulk.action.RESTART')).toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.SYNC_DATA')).not.toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.LOCK')).not.toBeInTheDocument()
  })

  it('offers LOCK only when every selected device is unlocked', () => {
    const capabilities = {
      ...baseCapabilities,
      supportedRemoteCommands: [TpvCommandType.LOCK, TpvCommandType.UNLOCK],
    }
    const first = orgTerminal(capabilities)
    const second = { ...orgTerminal(capabilities), id: 'device-2', name: 'Caja 2' }

    renderWithClient(
      <OrgTerminalsBulkBar orgId="org-1" selected={[first, second]} onClear={vi.fn()} onComplete={vi.fn()} />,
    )

    expect(screen.getByText('terminals.bulk.action.LOCK')).toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.UNLOCK')).not.toBeInTheDocument()
  })

  it('offers UNLOCK only when every selected device is locked', () => {
    const capabilities = {
      ...baseCapabilities,
      supportedRemoteCommands: [TpvCommandType.LOCK, TpvCommandType.UNLOCK],
    }
    const first = { ...orgTerminal(capabilities), isLocked: true }
    const second = { ...orgTerminal(capabilities), id: 'device-2', name: 'Caja 2', isLocked: true }

    renderWithClient(
      <OrgTerminalsBulkBar orgId="org-1" selected={[first, second]} onClear={vi.fn()} onComplete={vi.fn()} />,
    )

    expect(screen.getByText('terminals.bulk.action.UNLOCK')).toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.LOCK')).not.toBeInTheDocument()
  })

  it('offers neither LOCK nor UNLOCK for a mixed lock selection', () => {
    const capabilities = {
      ...baseCapabilities,
      supportedRemoteCommands: [TpvCommandType.LOCK, TpvCommandType.UNLOCK],
    }
    const first = orgTerminal(capabilities)
    const second = { ...orgTerminal(capabilities), id: 'device-2', name: 'Caja 2', isLocked: true }

    renderWithClient(
      <OrgTerminalsBulkBar orgId="org-1" selected={[first, second]} onClear={vi.fn()} onComplete={vi.fn()} />,
    )

    expect(screen.queryByText('terminals.bulk.action.LOCK')).not.toBeInTheDocument()
    expect(screen.queryByText('terminals.bulk.action.UNLOCK')).not.toBeInTheDocument()
  })

  it('revalidates lock state inside the bulk mutation when selection becomes stale', async () => {
    const capabilities = {
      ...baseCapabilities,
      supportedRemoteCommands: [TpvCommandType.LOCK, TpvCommandType.UNLOCK],
    }
    const first = orgTerminal(capabilities)
    const second = { ...orgTerminal(capabilities), id: 'device-2', name: 'Caja 2' }
    const selected = [first, second]

    renderWithClient(
      <OrgTerminalsBulkBar orgId="org-1" selected={selected} onClear={vi.fn()} onComplete={vi.fn()} />,
    )

    fireEvent.click(screen.getByText('terminals.bulk.action.LOCK'))
    second.isLocked = true
    const lockActions = screen.getAllByText('terminals.bulk.action.LOCK')
    fireEvent.click(lockActions[lockActions.length - 1])

    await new Promise(resolve => setTimeout(resolve, 25))
    expect(mocks.bulkCommandOrgTerminals).not.toHaveBeenCalled()
  })
})
