/**
 * hz:cf054374:D1 · Un doble clic en «Ejecutar» mandaba DOS órdenes a la terminal (medido el 18-dic: dos «Limpiar caché» en la
 * cola). Con el primer clic la ventana se cierra, pero se desvanece 200 ms con el botón todavía vivo, y el segundo clic volvía a
 * correr la acción. El arreglo vive en el botón compartido (`AlertDialogAction`): cerrándose, ya no hace nada.
 *
 * jsdom no anima: la ventana desaparecería al instante y el segundo clic no encontraría el botón. Para ver lo que ve la persona,
 * la ventana «se desvanece» (Radix la deja montada con `data-state="closed"` mientras dura la animación).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TpvCommandType } from '@/types/tpv-commands'
import { RemoteCommandPanel } from '../RemoteCommandPanel'

let envios: string[] = []
let cliente: QueryClient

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
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={cliente}>
      <RemoteCommandPanel
        terminalId="device-1"
        terminalName="Caja"
        isOnline
        actionBlock={null}
        isLocked={false}
        isInMaintenance={false}
        activationPending={false}
        venueId="venue-1"
        supportedRemoteCommands={[TpvCommandType.CLEAR_CACHE, TpvCommandType.LOCK, TpvCommandType.UNLOCK]}
      />
    </QueryClientProvider>,
  )
}

describe('Ventana de confirmar · el segundo clic mientras se desvanece no repite la orden (hz:cf054374:D1)', () => {
  beforeEach(() => {
    envios = []
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(el => {
      const estilo = real(el)
      if ((el as Element).getAttribute?.('role') !== 'alertdialog') return estilo
      // Como el CSS real: una animación al abrir y OTRA al cerrar (Radix sólo espera si el nombre cambia).
      const animacion = () => ((el as Element).getAttribute('data-state') === 'closed' ? 'salir' : 'entrar')
      return new Proxy(estilo, { get: (o, k) => (k === 'animationName' ? animacion() : Reflect.get(o, k)) })
    })
  })
  afterEach(async () => {
    // Ninguna prueba termina con una orden en vuelo: si su respuesta llegaba ya sin página, React tronaba con
    // «window is not defined» y tumbaba el CI al azar (hz:a221c0c8:D2).
    await waitFor(() => expect(cliente.isMutating()).toBe(0))
    vi.restoreAllMocks()
  })

  it('🔴 «Ejecutar»: dos clics, una orden', async () => {
    renderPanel()
    fireEvent.click(screen.getByText('commands.types.CLEAR_CACHE'))
    const ejecutar = await screen.findByText('commands.execute')
    fireEvent.click(ejecutar)
    expect(screen.getByRole('alertdialog', { hidden: true })).toHaveAttribute('data-state', 'closed') // se desvanece; el botón sigue
    fireEvent.click(ejecutar)

    await waitFor(() => expect(envios).toHaveLength(1))
    await new Promise(r => setTimeout(r, 100))
    expect(envios).toEqual([TpvCommandType.CLEAR_CACHE])
  })

  it('🔴 «Bloquear ahora»: dos clics, una orden', async () => {
    renderPanel()
    fireEvent.click(screen.getAllByRole('switch')[0]) // el interruptor abre su ventana tras su pausa anti-rebote
    const bloquear = await screen.findByText('commands.lockNow', {}, { timeout: 2000 })
    fireEvent.click(bloquear)
    fireEvent.click(bloquear)

    await waitFor(() => expect(envios).toHaveLength(1))
    await new Promise(r => setTimeout(r, 100))
    expect(envios).toEqual([TpvCommandType.LOCK])
  })

  it('REGRESIÓN: con la ventana abierta, el primer clic sí manda la orden', async () => {
    renderPanel()
    fireEvent.click(screen.getByText('commands.types.CLEAR_CACHE'))
    fireEvent.click(await screen.findByText('commands.execute'))

    await waitFor(() => expect(envios).toEqual([TpvCommandType.CLEAR_CACHE]))
  })
})
