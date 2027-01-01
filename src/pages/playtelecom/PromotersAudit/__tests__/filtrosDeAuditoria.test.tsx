import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// El SERVIDOR de mentira contesta como `getStaffAttendance`: sin las DOS fechas, hoy; con `venueId` o `status`, sólo ésos.
const HOY = '2026-12-31'
const red = vi.hoisted(() => ({ pedidos: [] as URLSearchParams[], filas: [] as { venueId: string; status: string; dia: string }[] }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      const q = new URL(url, 'http://x').searchParams
      red.pedidos.push(q)
      const [desde, hasta] =
        q.get('startDate') && q.get('endDate') ? [q.get('startDate')!, q.get('endDate')!] : ['2026-12-31', '2026-12-31']
      const staff = red.filas.filter(
        f =>
          f.dia >= desde &&
          f.dia <= hasta &&
          (!q.get('venueId') || f.venueId === q.get('venueId')) &&
          (!q.get('status') || f.status === q.get('status')),
      )
      return { data: { success: true, data: { staff } } }
    },
  },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/access.service', () => ({
  default: {
    getVenues: async () => ({
      venues: [
        { id: 'v1', name: 'Centro' },
        { id: 'v2', name: 'Norte' },
        { id: 'v3', name: 'Sur' },
      ],
    }),
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'v1', organizationId: 'o1' } }) }))
vi.mock('@/lib/diasDeNegocio', async original => ({ ...(await original<object>()), hoyParaArchivo: () => '2026-12-31' }))

import PromotersAuditPage from '../PromotersAuditPage'

const persona = (name: string, venueId: string, status: string, dia = HOY, conChecada = true) => ({
  id: name,
  name,
  venueId,
  venueName: venueId,
  sales: 350,
  breakMinutes: 0,
  status,
  dia,
  allTimeEntries: conChecada ? [{ clockInTime: `${dia}T15:05:00.000Z`, clockOutTime: null, status: 'CLOCKED_IN' }] : [],
})
const ultimo = () => Object.fromEntries(red.pedidos[red.pedidos.length - 1])

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.hasPointerCapture ??= () => false
  red.pedidos = []
  red.filas = [
    persona('Ana', 'v1', 'ACTIVE'),
    persona('Beto', 'v2', 'INACTIVE'),
    persona('Caro', 'v3', 'ACTIVE'),
    persona('Dani', 'v1', 'ACTIVE', '2026-12-30'),
    persona('Eva', 'v2', 'INACTIVE', '2026-12-30', false), // vendió el 30 sin checar
    persona('Fer', 'v1', 'ACTIVE', '2026-12-29'),
  ]
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PromotersAuditPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
})
afterEach(cleanup)

const abrirFiltro = async (user: ReturnType<typeof userEvent.setup>, nombre: string) => {
  await screen.findByText('Ana')
  await user.click(screen.getByRole('button', { name: nombre }))
  return within(await screen.findByRole('dialog'))
}
const nombres = () => ['Ana', 'Beto', 'Caro', 'Dani', 'Eva', 'Fer'].filter(n => screen.queryByText(n))

it('🔴 con dos tiendas salen las personas de las dos', async () => {
  const user = userEvent.setup()
  const filtro = await abrirFiltro(user, 'Tienda')
  await user.click(await filtro.findByLabelText('Centro'))
  await user.click(filtro.getByLabelText('Norte'))
  await user.click(filtro.getByRole('button', { name: /Aplicar|apply/i }))
  await waitFor(() => expect(nombres()).toEqual(['Ana', 'Beto']))
})

it('con una sola tienda se le pide sólo ésa al SERVIDOR, como siempre', async () => {
  const user = userEvent.setup()
  const filtro = await abrirFiltro(user, 'Tienda')
  await user.click(await filtro.findByLabelText('Norte'))
  await user.click(filtro.getByRole('button', { name: /Aplicar|apply/i }))
  await waitFor(() => expect(nombres()).toEqual(['Beto']))
  expect(ultimo()).toEqual({ venueId: 'v2' })
  await user.click(screen.getByText('Beto'))
  expect(await screen.findByText('Ventas del día')).toBeTruthy()
})

it('🔴 «Activos» e «Inactivos» juntos son todos', async () => {
  const user = userEvent.setup()
  const filtro = await abrirFiltro(user, 'Estado')
  await user.click(filtro.getByLabelText('Activos'))
  await user.click(filtro.getByLabelText('Inactivos'))
  await user.click(filtro.getByRole('button', { name: /Aplicar|apply/i }))
  await waitFor(() => expect(red.pedidos.length).toBeGreaterThan(1))
  await waitFor(() => expect(nombres()).toEqual(['Ana', 'Beto', 'Caro']))
})

const elegirFecha = async (user: ReturnType<typeof userEvent.setup>, operador: RegExp, fecha: string) => {
  const filtro = await abrirFiltro(user, 'Fecha de Auditoría')
  await user.click(filtro.getAllByRole('combobox')[0])
  await user.click(await screen.findByRole('option', { name: operador }))
  const campo = document.querySelector<HTMLInputElement>('input[type=date]')!
  await user.clear(campo)
  await user.type(campo, fecha)
  await user.keyboard('{Enter}')
}

it('🔴 «es después de 29-dic» trae del 30 a hoy, también a quien vendió sin checar', async () => {
  const user = userEvent.setup()
  await elegirFecha(user, /después de|filters.after/, '2026-12-29')
  await waitFor(() => expect(nombres()).toEqual(['Ana', 'Beto', 'Caro', 'Dani', 'Eva']))
  expect(ultimo()).toEqual({ startDate: '2026-12-30', endDate: HOY })
  await user.click(screen.getByText('Ana'))
  expect(await screen.findByText('Ventas del periodo')).toBeTruthy() // son varios días: «Ventas del día» mentía
})

it('«es después de» hoy no trae a nadie', async () => {
  const user = userEvent.setup()
  await elegirFecha(user, /después de|filters.after/, HOY)
  await waitFor(() => expect(nombres()).toEqual([]))
  expect(ultimo()).toEqual({ startDate: '2027-01-01', endDate: HOY }) // vacío porque el rango no tiene días, no por un fallo
})

it('🔴 «es antes de» no se ofrece: no tiene desde cuándo, y siempre salía vacío', async () => {
  const user = userEvent.setup()
  const filtro = await abrirFiltro(user, 'Fecha de Auditoría')
  await user.click(filtro.getAllByRole('combobox')[0])
  await screen.findByRole('option', { name: /después de|filters.after/ })
  expect(screen.queryByRole('option', { name: /antes de|filters.before/ })).toBeNull()
  expect(screen.getAllByRole('option')).toHaveLength(4)
})
