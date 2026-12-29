import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import type { TpvListDevice } from '@/services/tpv.service'
import { TpvCommandType } from '@/types/tpv-commands'
import { DeviceRowMenu } from '../DeviceRowMenu'

// `mockReset: true` borra los vi.fn() entre pruebas: el estado vive en variables y las fábricas son funciones planas.
let permisos = new Set<string>()

vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (permiso: string) => permisos.has(permiso),
    canAny: (lista: string[]) => lista.some(p => permisos.has(p)),
    canAll: (lista: string[]) => lista.every(p => permisos.has(p)),
  }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
}))

const aparato = {
  id: 'device-1',
  name: 'Caja 1',
  serialNumber: 'AVQD-1',
  type: 'TPV_ANDROID',
  status: 'ACTIVE',
  activatedAt: '2026-12-01T00:00:00.000Z',
  lastHeartbeat: new Date().toISOString(),
  capabilities: {
    requiresActivation: false,
    canManagePaymentConfiguration: false,
    canAcceptTerminalPaymentRequests: false,
    customerDisplay: { presence: 'UNSUPPORTED', invertibility: 'UNSUPPORTED', canRequestInversion: false, observedAt: null, stale: false },
    supportedRemoteCommands: [TpvCommandType.RESTART, TpvCommandType.MAINTENANCE_MODE],
  },
} as unknown as TpvListDevice

async function abrirMenu(lista: string[], cambios: object = {}) {
  permisos = new Set(lista)
  render(
    <MemoryRouter>
      <DeviceRowMenu
        device={{ ...aparato, ...cambios } as TpvListDevice}
        detailTo="/x"
        onActivate={() => undefined}
        onRestart={() => undefined}
        onCommand={() => undefined}
        onDelete={() => undefined}
        onRename={() => undefined}
      />
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'list.menu.open' }))
  await screen.findByText('list.menu.viewDetail')
}

/** Cada opción del menú «⋯» pide la misma casilla que su ruta en el SERVIDOR (hz:30cef9bc:D2). */
describe('menú «⋯» de la lista de aparatos: cada opción pide su casilla', () => {
  it('🔴 con sólo «Enviar comandos remotos» no ofrece Reiniciar ni Mantenimiento', async () => {
    await abrirMenu(['tpv:read', 'tpv:command'])

    expect(screen.queryByText('list.menu.restart')).not.toBeInTheDocument()
    expect(screen.queryByText('list.menu.maintenance')).not.toBeInTheDocument()
  })

  it('🔴 una retirada que nunca se activó no ofrece «Activar» (la terminal rechaza su código), pero sí se puede eliminar (hz:7d798c6d:D2)', async () => {
    const sinActivar = { activatedAt: null, capabilities: { ...aparato.capabilities, requiresActivation: true } }
    await abrirMenu(['tpv:update', 'tpv:delete'], { ...sinActivar, status: 'PENDING_ACTIVATION' })
    expect(screen.getByText('list.menu.activate')).toBeInTheDocument()
    cleanup()

    await abrirMenu(['tpv:update', 'tpv:delete'], { ...sinActivar, status: 'RETIRED' })
    expect(screen.queryByText('list.menu.activate')).not.toBeInTheDocument()
    expect(screen.getByText('list.menu.delete')).toBeInTheDocument()
  })

  it.each(['ACTIVE', 'MAINTENANCE'])(
    '🔴 una retirada no ofrece Reiniciar ni Mantenimiento, ni deja separador; %s sí (hz:7d798c6d:D8)',
    async status => {
      const lista = ['tpv:read', 'tpv:update', 'tpv:command:restart', 'tpv:command:maintenance']
      const todos = { capabilities: { ...aparato.capabilities, supportedRemoteCommands: Object.values(TpvCommandType) } }
      await abrirMenu(lista, { ...todos, status })
      expect(screen.getByText('list.menu.restart')).toBeInTheDocument()
      expect(screen.getByText(status === 'ACTIVE' ? 'list.menu.maintenance' : 'list.menu.exitMaintenance')).toBeInTheDocument()
      cleanup()

      await abrirMenu(lista, { ...todos, status: 'RETIRED' })
      expect(screen.queryByText('list.menu.restart')).not.toBeInTheDocument()
      expect(screen.queryByText('list.menu.maintenance')).not.toBeInTheDocument()
      expect(screen.queryByText('list.menu.exitMaintenance')).not.toBeInTheDocument()
      expect(screen.queryByRole('separator')).not.toBeInTheDocument()
      expect(screen.getByText('device.menu.rename')).toBeInTheDocument()
    },
  )

  it('🔴 la casilla basta sola: con «Reiniciar» ofrece Reiniciar y no Mantenimiento', async () => {
    await abrirMenu(['tpv:read', 'tpv:command:restart'])

    expect(screen.getByText('list.menu.restart')).toBeInTheDocument()
    expect(screen.queryByText('list.menu.maintenance')).not.toBeInTheDocument()
  })

  it('con las dos casillas ofrece las dos (el gerente de fábrica)', async () => {
    await abrirMenu(['tpv:read', 'tpv:command', 'tpv:command:restart', 'tpv:command:maintenance'])

    expect(screen.getByText('list.menu.restart')).toBeInTheDocument()
    expect(screen.getByText('list.menu.maintenance')).toBeInTheDocument()
  })

  it('🔴 «Inactiva» y conectada: Mantenimiento apagado y dice por qué; Reiniciar no promete «al conectarse» (hz:4c6cc82a:D7)', async () => {
    const lista = ['tpv:read', 'tpv:command:restart', 'tpv:command:maintenance']
    await abrirMenu(lista, { status: 'INACTIVE' })
    expect(screen.getByRole('menuitem', { name: /list\.menu\.maintenance/ })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('list.menu.inactive')).toBeInTheDocument()
    expect(screen.queryByText('list.menu.needsOnline')).not.toBeInTheDocument()
    expect(screen.getByText('list.menu.restart')).toBeInTheDocument()
    cleanup()

    await abrirMenu(lista, { lastHeartbeat: '2026-01-01T00:00:00.000Z' })
    expect(screen.getByText('list.menu.needsOnline')).toBeInTheDocument()
    expect(screen.queryByText('list.menu.inactive')).not.toBeInTheDocument()
  })

  it.each([
    ['por activar y conectada: el SERVIDOR lo acepta', { status: 'PENDING_ACTIVATION' }, null],
    ['por activar y sin conexión', { status: 'PENDING_ACTIVATION', lastHeartbeat: '2026-01-01T00:00:00.000Z' }, 'list.menu.needsOnline'],
    ['`INACTIVE` sin activar: el SERVIDOR lo rechaza', { status: 'INACTIVE' }, 'list.status.pendingActivation'],
  ])('🔴 Mantenimiento · %s (hz:4c6cc82a:D7)', async (_caso, cambios, razon) => {
    await abrirMenu(['tpv:read', 'tpv:command:maintenance'], { activatedAt: null, ...cambios })
    const opcion = screen.getByRole('menuitem', { name: /list\.menu\.maintenance/ })
    if (razon) {
      expect(opcion).toHaveAttribute('aria-disabled', 'true')
      expect(opcion).toHaveTextContent(razon)
    } else {
      expect(opcion).not.toHaveAttribute('aria-disabled')
      expect(opcion.textContent).toBe('list.menu.maintenance')
    }
  })
})
