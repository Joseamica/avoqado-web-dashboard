/**
 * hz:cf054374:D1 · Dos clics en el mismo instante en «Ejecutar» mandaban DOS órdenes a la terminal (medido el 18-dic: dos
 * «Limpiar caché» en la cola). La ventana se cierra con el primer clic, pero mientras se desvanece el botón sigue vivo y
 * `isPending` de TanStack Query llega tarde. El candado síncrono (`useCandado`) deja pasar sólo el primero.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TpvCommandType } from '@/types/tpv-commands'
import { RemoteCommandPanel } from '../RemoteCommandPanel'

let envios: string[] = []

vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }),
}))

vi.mock('@/services/tpv.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/tpv.service')>()),
  sendTpvCommand: (_terminalId: string, command: string) => {
    envios.push(command)
    return new Promise(resolve => setTimeout(() => resolve({}), 50))
  },
}))

vi.mock('@/services/superadmin-terminals.service', () => ({
  terminalAPI: { getAppUpdates: () => Promise.resolve([]), sendRemoteActivation: () => Promise.resolve({}) },
}))
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket: null }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <RemoteCommandPanel
        terminalId="device-1"
        terminalName="Caja"
        isOnline
        isLocked={false}
        isInMaintenance={false}
        activationPending={false}
        venueId="venue-1"
        supportedRemoteCommands={[TpvCommandType.CLEAR_CACHE, TpvCommandType.LOCK, TpvCommandType.UNLOCK]}
      />
    </QueryClientProvider>,
  )
}

/** Los dos clics caen antes de que React vuelva a pintar: igual que un doble clic mientras la ventana se desvanece. */
function dobleClic(boton: HTMLElement) {
  act(() => {
    fireEvent.click(boton)
    fireEvent.click(boton)
  })
}

describe('RemoteCommandPanel · doble clic manda UNA orden (hz:cf054374:D1)', () => {
  beforeEach(() => {
    envios = []
  })

  it('🔴 «Ejecutar» de la ventana de confirmar', async () => {
    renderPanel()
    fireEvent.click(screen.getByText('commands.types.CLEAR_CACHE'))
    dobleClic(await screen.findByText('commands.execute'))

    await waitFor(() => expect(envios).toEqual([TpvCommandType.CLEAR_CACHE]))
  })

  it('🔴 «Bloquear ahora» de la ventana de bloquear', async () => {
    renderPanel()
    fireEvent.click(screen.getAllByRole('switch')[0]) // el interruptor «Bloquear» abre su ventana tras su pausa anti-rebote
    dobleClic(await screen.findByText('commands.lockNow', {}, { timeout: 2000 }))

    await waitFor(() => expect(envios).toEqual([TpvCommandType.LOCK]))
  })

  it('una orden nueva, después de terminar la anterior, sí sale', async () => {
    renderPanel()
    fireEvent.click(screen.getByText('commands.types.CLEAR_CACHE'))
    fireEvent.click(await screen.findByText('commands.execute'))
    await waitFor(() => expect(envios).toHaveLength(1))
    await new Promise(r => setTimeout(r, 600)) // pasa el rato del doble clic

    fireEvent.click(screen.getByText('commands.types.CLEAR_CACHE'))
    fireEvent.click(await screen.findByText('commands.execute'))
    await waitFor(() => expect(envios).toHaveLength(2))
  })
})
