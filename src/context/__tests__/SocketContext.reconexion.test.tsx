/**
 * Codex ronda 3, G2 (24-sep): cambiar la propia contraseña cierra en el servidor las sesiones —la actual
 * incluida— y con ellas sus sockets. Una desconexión hecha POR EL SERVIDOR apaga la reconexión automática
 * de socket.io, así que el panel se quedaba sin tiempo real aunque ya tenía cookies nuevas.
 * Ahora esa desconexión recrea el socket (las pantallas vuelven a unirse a sus salas), con tope anti-bucle.
 */
import { act, render as pintar } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (...args: unknown[]) => void
const sockets: Array<{ handlers: Record<string, Handler>; disconnect: ReturnType<typeof vi.fn>; active: boolean; connected: boolean }> = []

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => {
    const s = {
      handlers: {} as Record<string, Handler>,
      on(evento: string, fn: Handler) {
        this.handlers[evento] = fn
      },
      emit: vi.fn(),
      disconnect: vi.fn(),
      // socket.io: `active === false` ⇒ el servidor rechazó y ya no reintenta solo.
      active: false,
      connected: false,
    }
    sockets.push(s)
    return s
  }),
}))

vi.mock('../AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, isLoading: false }) }))

import { SocketProvider, useSocket } from '../SocketContext'

const render = (ui: React.ReactElement) => pintar(ui, { wrapper: MemoryRouter })

beforeEach(() => {
  sockets.length = 0
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('SocketProvider · desconexión hecha por el servidor', () => {
  it('🔴 recrea el socket cuando el servidor lo desconecta (p. ej. tras cambiar la contraseña)', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    expect(sockets).toHaveLength(1)

    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1500))

    expect(sockets).toHaveLength(2)
    expect(sockets[0].disconnect).toHaveBeenCalled()
  })

  // hz:99e19f75:D15: el SERVIDOR identifica la conexión una sola vez; con la sesión en otra sucursal hay que abrir otra.
  it('🔴 `reconectar` abre una conexión nueva y cierra la anterior, aunque el SERVIDOR la hubiera rechazado', () => {
    let reconectar = () => {}
    const Pantalla = () => {
      reconectar = useSocket().reconectar
      return null
    }
    render(
      <SocketProvider>
        <Pantalla />
      </SocketProvider>,
    )
    act(() => sockets[0].handlers.connect_error(new Error('sin sucursal')))
    act(() => vi.advanceTimersByTime(60_000))
    expect(sockets).toHaveLength(1)
    act(() => reconectar())
    expect(sockets).toHaveLength(2)
    expect(sockets[0].disconnect).toHaveBeenCalled()
  })

  // hz:nube0000:na9ffc0c (Codex r1 #1 y #2): al terminar de abrir una sucursal, lo que el SERVIDOR rechazó se vuelve a intentar; lo sano no.
  describe('`asegurarConexion`', () => {
    let asegurar = () => {}
    const Pantalla = () => {
      const { asegurarConexion } = useSocket()
      // La de la primera pintada: quien la pidió ya no está montado cuando el SERVIDOR contesta.
      useState(() => (asegurar = asegurarConexion))
      return null
    }
    beforeEach(() => {
      render(
        <SocketProvider>
          <Pantalla />
        </SocketProvider>,
      )
    })

    it('🔴 rechazada: abre otra, y si también la rechazan insiste', () => {
      act(() => sockets[0].handlers.connect_error(new Error('la base no responde')))
      act(() => asegurar())
      expect(sockets).toHaveLength(2)
      act(() => sockets[1].handlers.connect_error(new Error('la base no responde')))
      act(() => vi.advanceTimersByTime(1_500))
      expect(sockets).toHaveLength(3)
    })

    it('🔴 todavía conectando: no abre otra, y si acaba rechazada insiste', () => {
      sockets[0].active = true
      act(() => asegurar())
      expect(sockets).toHaveLength(1)
      sockets[0].active = false
      act(() => sockets[0].handlers.connect_error(new Error('la base no responde')))
      act(() => vi.advanceTimersByTime(1_500))
      expect(sockets).toHaveLength(2)
    })

    it('conectada: no hace nada', () => {
      Object.assign(sockets[0], { active: true, connected: true })
      act(() => asegurar())
      act(() => vi.advanceTimersByTime(60_000))
      expect(sockets).toHaveLength(1)
    })
  })

  it('una caída de RED no recrea nada: de eso ya se encarga la reconexión de socket.io (regresión)', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('transport close'))
    act(() => vi.advanceTimersByTime(1500))
    expect(sockets).toHaveLength(1)
  })

  // Codex ronda 4: la primera versión (1 s fijo + 10 s de bloqueo) dejaba el socket muerto en dos casos.
  it('🔴 una segunda desconexión del servidor DESPUÉS de reconectar también se recupera', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1000))
    act(() => sockets[1].handlers.connect())
    act(() => sockets[1].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1000))
    expect(sockets).toHaveLength(3)
  })

  it('🔴 si las cookies nuevas aún no llegaban (el servidor rechaza la conexión), reintenta más tarde', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1000))
    expect(sockets).toHaveLength(2)
    act(() => sockets[1].handlers.connect_error(new Error('no autorizado')))
    act(() => vi.advanceTimersByTime(3000))
    expect(sockets).toHaveLength(3)
  })

  it('tope anti-bucle: si la sesión de verdad ya no sirve, deja de intentar tras 4 intentos', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    for (let i = 0; i < 10; i++) {
      act(() => vi.advanceTimersByTime(30_000))
      act(() => sockets[sockets.length - 1].handlers.connect_error?.(new Error('no autorizado')))
    }
    act(() => vi.advanceTimersByTime(120_000))
    expect(sockets).toHaveLength(5) // el original + 4 intentos
  })

  // Codex ronda 5: un error de TRANSPORTE lo reintenta socket.io solo; no hay que competir con él.
  it('🔴 un error de red que socket.io sigue reintentando NO programa una recreación que tumbe el socket sano', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1000))
    expect(sockets).toHaveLength(2)
    sockets[1].active = true // error de transporte: socket.io reintenta por su cuenta
    act(() => sockets[1].handlers.connect_error(new Error('xhr poll error')))
    act(() => sockets[1].handlers.connect()) // y lo logra
    act(() => vi.advanceTimersByTime(60_000))
    expect(sockets).toHaveLength(2)
    expect(sockets[1].disconnect).not.toHaveBeenCalled()
  })

  it('🔴 conectar cancela cualquier recreación pendiente', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1000))
    act(() => sockets[1].handlers.connect_error(new Error('no autorizado'))) // programa el intento a 3 s
    act(() => sockets[1].handlers.connect()) // pero conecta antes
    act(() => vi.advanceTimersByTime(60_000))
    expect(sockets).toHaveLength(2)
  })
})
