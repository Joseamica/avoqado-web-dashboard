import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { io, Socket } from 'socket.io-client'
import { useVenueDeLaRuta } from '@/hooks/useVenueDeLaRuta'
import { sucursalSinPanel } from '@/lib/sinPanel'
import { useAuth } from './AuthContext'

interface SocketContextType {
  socket: Socket | null
  isConnected: boolean
  joinVenueRoom: (venueId: string) => void
  leaveVenueRoom: (venueId: string) => void
  /** Abre otra conexión con las cookies de ahora: el SERVIDOR identifica cada una una sola vez, al abrirse (hz:99e19f75:D15). */
  reconectar: () => void
}

// Cuánto se espera para volver a conectar cuando el SERVIDOR corta o rechaza (ver SocketProvider). No se rinde: la última se repite.
// Llega a 5 min porque el SERVIDOR admite 100 conexiones cada 15 min por dirección, y tras el proxy la comparten varios negocios.
const ESPERAS_MS = [1_000, 3_000, 10_000, 30_000, 60_000, 300_000]
/** Un rechazo de entrada empieza en 10 s; el corte de una conexión que ya funcionaba, en 1 s. */
const TRAS_UN_RECHAZO = 2
const CONEXION_SANA_MS = 30_000

const SocketContext = createContext<SocketContextType>({
  socket: null,
  isConnected: false,
  joinVenueRoom: () => {},
  leaveVenueRoom: () => {},
  reconectar: () => {},
})

// eslint-disable-next-line react-refresh/only-export-components
export const useSocket = () => useContext(SocketContext)

interface SocketProviderProps {
  children: React.ReactNode
}

export const SocketProvider: React.FC<SocketProviderProps> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  // Sube cada vez que hay que recrear el socket tras una desconexión hecha por el servidor (ver abajo).
  const [generacion, setGeneracion] = useState(0)
  const intento = useRef(TRAS_UN_RECHAZO)
  const conectadaDesde = useRef(0)
  const pendiente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { isAuthenticated: conSesion, isLoading, activeVenue, user } = useAuth()
  const { pathname } = useLocation()
  // En «Tu cuenta está activa» no hay avisos en vivo: el SERVIDOR rechazaría esa conexión una y otra vez (hz:e255fb63:D1).
  const isAuthenticated = conSesion && !sucursalSinPanel(user, pathname)
  // La que se VE, no la de la sesión: ésa puede ser otra (hz:nube0000:na9ffc0c). Fuera de una sucursal, la última que se vio.
  const { venueId: venueDeLaRuta } = useVenueDeLaRuta()
  const venueId = venueDeLaRuta ?? activeVenue?.id

  // Otra sucursal u otra sesión empieza de cero: los rechazos de una suspendida no le tocan a la siguiente.
  useEffect(() => {
    intento.current = TRAS_UN_RECHAZO
  }, [venueId, isAuthenticated])

  const resolveSocketUrl = (): string => {
    const configuredApiUrl = import.meta.env.VITE_API_URL?.trim()

    if (configuredApiUrl) {
      if (import.meta.env.DEV && typeof window !== 'undefined') {
        const usesLocalApi = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredApiUrl)
        const isRemoteHost = !['localhost', '127.0.0.1'].includes(window.location.hostname)

        if (usesLocalApi && isRemoteHost) {
          return window.location.origin
        }
      }

      return configuredApiUrl
    }

    if (import.meta.env.DEV && typeof window !== 'undefined') {
      return window.location.origin
    }

    return 'https://api.avoqado.io'
  }

  // Determine the appropriate backend URL
  const socketUrl = resolveSocketUrl()

  useEffect(() => {
    // Only connect if authenticated and not loading
    if (!isAuthenticated || isLoading) {
      // If not authenticated, make sure socket is disconnected
      if (socket) {
        socket.disconnect()
        setSocket(null)
        setIsConnected(false)
      }
      return
    }

    // SECURITY: Socket.IO authenticates via HTTP-only cookies (withCredentials: true)
    // We no longer read tokens from localStorage (XSS vulnerability)
    // The backend validates the session cookie on socket connection

    // Initialize socket connection
    const socketInstance = io(socketUrl, {
      transports: ['websocket'],
      withCredentials: true, // Sends HTTP-only cookies for authentication
      auth: { venueId }, // El SERVIDOR sólo la acepta si esta persona tiene acceso a ella
      autoConnect: true,
    })

    // Set up event listeners
    // 🔴 Cuando el SERVIDOR corta (p. ej. al cambiar la propia contraseña se cierran las sesiones, la actual incluida, y la página
    // recibe cookies nuevas) o rechaza (una falla pasajera, una sucursal suspendida), socket.io NO reconecta solo y el panel se
    // quedaba sin tiempo real. Una sola regla: mientras haya sesión y no haya conexión, se RECREA el socket (con una instancia
    // nueva las pantallas vuelven a suscribirse) con esperas crecientes. Si la sesión ya no sirve, el HTTP manda al login.
    const programarRecreacion = () => {
      const espera = ESPERAS_MS[Math.min(intento.current, ESPERAS_MS.length - 1)]
      intento.current += 1
      // Un solo temporizador a la vez (Codex ronda 5): varios errores seguidos no dejan huérfanos.
      clearTimeout(pendiente.current)
      pendiente.current = setTimeout(() => setGeneracion(g => g + 1), espera)
    }

    socketInstance.on('connect', () => {
      setIsConnected(true)
      conectadaDesde.current = Date.now()
      // Conectó: ninguna recreación pendiente debe tumbar este socket sano.
      clearTimeout(pendiente.current)
    })

    socketInstance.on('disconnect', (reason: string) => {
      setIsConnected(false)
      if (reason !== 'io server disconnect') return
      // Una que acepta y corta enseguida no reinicia la cuenta: sería un bucle de 1 s.
      if (Date.now() - conectadaDesde.current >= CONEXION_SANA_MS) intento.current = 0
      programarRecreacion()
    })

    socketInstance.on('connect_error', error => {
      console.error('Socket connection error:', error)
      setIsConnected(false)
      // Sólo si socket.io YA no reintenta (el servidor rechazó, `active === false`); un error de red lo
      // reintenta él solo y competir con eso tumbaría el socket sano (Codex ronda 5).
      if (!socketInstance.active) programarRecreacion()
    })

    setSocket(socketInstance)

    // Clean up on unmount
    return () => {
      clearTimeout(pendiente.current)
      socketInstance.disconnect()
    }
  }, [socketUrl, isAuthenticated, isLoading, generacion, venueId])

  // Join a venue-specific room
  const joinVenueRoom = (venueId: string) => {
    if (socket && venueId) {
      socket.emit('joinVenueRoom', { venueId })
    }
  }

  // Leave a venue-specific room
  const leaveVenueRoom = (venueId: string) => {
    if (socket && venueId) {
      socket.emit('leaveVenueRoom', { venueId })
    }
  }

  return (
    <SocketContext.Provider
      value={{
        socket,
        isConnected,
        joinVenueRoom,
        leaveVenueRoom,
        reconectar: () => setGeneracion(g => g + 1),
      }}
    >
      {children}
    </SocketContext.Provider>
  )
}
