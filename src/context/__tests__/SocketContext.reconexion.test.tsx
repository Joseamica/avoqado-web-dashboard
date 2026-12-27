/**
 * Codex ronda 3, G2 (24-sep): cambiar la propia contraseña cierra en el servidor las sesiones —la actual
 * incluida— y con ellas sus sockets. Una desconexión hecha POR EL SERVIDOR apaga la reconexión automática
 * de socket.io, así que el panel se quedaba sin tiempo real aunque ya tenía cookies nuevas.
 * Ahora esa desconexión recrea el socket (las pantallas vuelven a unirse a sus salas), cada vez más espaciado.
 */
import { act, render as pintar } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (...args: unknown[]) => void
const sockets: Array<{ handlers: Record<string, Handler>; disconnect: ReturnType<typeof vi.fn>; active: boolean }> = []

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
    }
    sockets.push(s)
    return s
  }),
}))

const sesion = vi.hoisted(() => ({ isAuthenticated: true, isLoading: false, activeVenue: undefined as { id: string } | undefined }))
vi.mock('../AuthContext', () => ({ useAuth: () => ({ ...sesion }) }))

import { SocketProvider, useSocket } from '../SocketContext'

const render = (ui: React.ReactElement) => pintar(ui, { wrapper: MemoryRouter })

beforeEach(() => {
  sockets.length = 0
  Object.assign(sesion, { isAuthenticated: true, activeVenue: undefined })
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
    act(() => reconectar())
    expect(sockets).toHaveLength(2)
    expect(sockets[0].disconnect).toHaveBeenCalled()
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
    // Duró nada: la espera crece (si no, un SERVIDOR que acepta y corta sería un bucle de 1 s).
    act(() => vi.advanceTimersByTime(1000))
    expect(sockets).toHaveLength(2)
    act(() => vi.advanceTimersByTime(2000))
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

  /** El SERVIDOR rechaza todo durante `ms`: cuántas conexiones se intentaron en ese rato. */
  const rechazando = (ms: number) => {
    const antes = sockets.length
    for (let t = 0; t < ms; t += 1_000) {
      const s = sockets[sockets.length - 1] as (typeof sockets)[number] & { rechazado?: boolean }
      if (!s.rechazado) act(() => s.handlers.connect_error(new Error('la base no responde')))
      s.rechazado = true
      act(() => vi.advanceTimersByTime(1_000))
    }
    return sockets.length - antes
  }

  // hz:nube0000:na9ffc0c (Codex r1 y r2): una liga directa, o la red que vuelve, con el SERVIDOR fallando un momento.
  it('🔴 rechazada desde el primer intento: insiste, primero a los 10 s', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.connect_error(new Error('la base no responde')))
    act(() => vi.advanceTimersByTime(9_000))
    expect(sockets).toHaveLength(1)
    act(() => vi.advanceTimersByTime(1_000))
    expect(sockets).toHaveLength(2)
  })

  it('🔴 nunca se rinde, y cada vez molesta menos: 3 intentos cada 15 min', () => {
    render(<SocketProvider>{null}</SocketProvider>)
    rechazando(10 * 60_000)
    expect(rechazando(15 * 60_000)).toBe(3)
  })

  it('🔴 lo que falló en una sucursal no le quita intentos a otra', () => {
    sesion.activeVenue = { id: 'v-suspendida' }
    const { rerender } = render(<SocketProvider>{null}</SocketProvider>)
    rechazando(10 * 60_000)
    sesion.activeVenue = { id: 'v-activa' }
    rerender(<SocketProvider>{null}</SocketProvider>)
    const abiertas = sockets.length
    act(() => sockets[abiertas - 1].handlers.connect())
    act(() => vi.advanceTimersByTime(60_000))
    act(() => sockets[abiertas - 1].handlers.disconnect('io server disconnect'))
    act(() => vi.advanceTimersByTime(1_000))
    expect(sockets).toHaveLength(abiertas + 1)
  })

  it('al cerrar la sesión deja de intentar', () => {
    const { rerender } = render(<SocketProvider>{null}</SocketProvider>)
    act(() => sockets[0].handlers.connect_error(new Error('no autorizado')))
    sesion.isAuthenticated = false
    rerender(<SocketProvider>{null}</SocketProvider>)
    act(() => vi.advanceTimersByTime(20 * 60_000))
    expect(sockets).toHaveLength(1)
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
