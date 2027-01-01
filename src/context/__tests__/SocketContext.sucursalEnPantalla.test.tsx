/**
 * hz:nube0000:na9ffc0c: la conexión en vivo es de la sucursal que se VE, aunque la sesión sea de otra (liga directa, volver a entrar
 * desde donde se estaba). El SERVIDOR la identifica al abrirse: al cambiar de sucursal hay que abrir otra, diciendo cuál es.
 */
import { act, render } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  conexiones: [] as Array<{ venueId?: string; disconnect: ReturnType<typeof vi.fn> }>,
  sesion: {} as Record<string, unknown>,
}))
vi.mock('socket.io-client', () => ({
  io: vi.fn((_url: string, opciones: { auth?: { venueId?: string } }) => {
    const s = { on: vi.fn(), emit: vi.fn(), disconnect: vi.fn(), venueId: opciones.auth?.venueId }
    h.conexiones.push(s)
    return s
  }),
}))
vi.mock('../AuthContext', () => ({ useAuth: () => h.sesion }))

import { SocketProvider } from '../SocketContext'

const allVenues = [
  { id: 'v-a', slug: 'centro' },
  { id: 'v-b', slug: 'puerto' },
]
let ir: (a: string) => void
function Pantalla() {
  const navigate = useNavigate()
  ir = a => act(() => void navigate(a))
  return null
}
const arbol = () => (
  <SocketProvider>
    <Pantalla />
  </SocketProvider>
)
const abrir = (ruta: string) => render(arbol(), { wrapper: p => <MemoryRouter initialEntries={[ruta]}>{p.children}</MemoryRouter> })
const pedidas = () => h.conexiones.map(c => c.venueId)

beforeEach(() => {
  h.conexiones.length = 0
  h.sesion = { isAuthenticated: true, isLoading: false, allVenues, activeVenue: null }
})

it.each(['/venues/puerto/orders', '/wl/venues/puerto/orders'])(
  '🔴 entrar por liga directa a %s conecta con ESA sucursal, y una sola vez',
  ruta => {
    const { rerender } = abrir(ruta)
    // La sucursal activa llega una pintada después que la de la dirección: no abre otra conexión.
    h.sesion = { ...h.sesion, activeVenue: allVenues[1] }
    rerender(arbol())
    expect(pedidas()).toEqual(['v-b'])
  },
)

it('🔴 al pasar a otra sucursal cierra la conexión anterior y abre la de la nueva; dentro de la misma no', () => {
  abrir('/venues/centro/home')
  ir('/venues/centro/orders')
  expect(pedidas()).toEqual(['v-a'])
  ir('/venues/puerto/orders')
  expect(pedidas()).toEqual(['v-a', 'v-b'])
  expect(h.conexiones[0].disconnect).toHaveBeenCalled()
})

it('fuera de una sucursal (varios negocios) se queda en la última que se vio', () => {
  h.sesion = { ...h.sesion, activeVenue: allVenues[0] }
  abrir('/venues/centro/home')
  ir('/my-businesses')
  expect(pedidas()).toEqual(['v-a'])
})

it('sin ninguna sucursal a la vista no inventa una: vale la de la sesión', () => {
  abrir('/superadmin')
  expect(pedidas()).toEqual([undefined])
})

it('🔴 en la sucursal cuyo panel le quitaron no se conecta (sería rechazada en bucle); al ir a la otra, sí (hz:e255fb63:D1)', () => {
  h.sesion = { ...h.sesion, allVenues: [allVenues[1]], user: { venues: [allVenues[1]], sinPanel: [allVenues[0]] } }
  abrir('/venues/centro/home')
  expect(pedidas()).toEqual([])
  ir('/venues/puerto/home')
  expect(pedidas()).toEqual(['v-b'])
})
