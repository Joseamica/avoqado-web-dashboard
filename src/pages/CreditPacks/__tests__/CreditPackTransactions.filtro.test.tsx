/**
 * hz:bc31488e:D1 · En Transacciones, con dos tipos marcados se pedían TODOS los movimientos, «Buscar» sólo miraba la página abierta,
 * filtrar no regresaba a la página 1 y «200 por página» no cargaba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => ({ i18n: { t: (k: string) => k, i18n: { language: 'es' } } }))
const api = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/api', () => ({ default: api }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (d: string) => d }) }))

import CreditPackTransactionsTab from '../CreditPackTransactions'

const movimiento = (n: number, firstName = `Ana ${n}`) => ({
  id: `t${n}`, venueId: 'v1', customerId: 'cu1', customer: { firstName }, type: 'REDEEM', quantity: -1, createdAt: '2026-12-01T10:00:00.000Z',
})
let searchCapped: true | undefined
const pinta = () =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CreditPackTransactionsTab /></QueryClientProvider>)
/** Lo que llega al SERVIDOR: se revisa la liga, no lo que la pantalla le pasa al servicio. */
const ultimaPeticion = () => Object.fromEntries(new URL(api.get.mock.lastCall?.[0], 'http://x').searchParams)
const irALaPagina2 = async () => {
  pinta()
  await screen.findByText('Ana 1')
  fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
  await screen.findByText('Ana 21')
}
const marcar = async (...tipos: string[]) => {
  fireEvent.click(screen.getByRole('button', { name: /transactions\.columns\.type/ }))
  for (const tipo of tipos) fireEvent.click(await screen.findByText(`transactionTypes.${tipo}`, { selector: '[role=dialog] *' }))
  fireEvent.click(screen.getByRole('button', { name: /apply|aplicar/i }))
}

beforeEach(() => {
  vi.clearAllMocks()
  searchCapped = undefined
  // Como el SERVIDOR: 41 movimientos; José es el último y sólo sale en la página 3 o buscándolo.
  api.get.mockImplementation(async (url: string) => {
    const q = new URL(url, 'http://x').searchParams
    const [page, limit] = [Number(q.get('page')), Number(q.get('limit'))]
    const todos = Array.from({ length: 41 }, (_, i) => movimiento(i + 1, i === 40 ? 'José' : undefined))
    const suyos = q.get('search') ? todos.slice(40) : todos
    return {
      data: { transactions: suyos.slice((page - 1) * limit, page * limit), total: suyos.length, page, limit, totalPages: Math.ceil(suyos.length / limit), searchCapped },
    }
  })
})

it('con dos tipos marcados desde la página 2 pide los dos, en la página 1', async () => {
  await irALaPagina2()
  await marcar('REDEEM', 'ADJUST')
  await waitFor(() => expect(ultimaPeticion().type?.split(',').sort()).toEqual(['ADJUST', 'REDEEM']))
  expect(ultimaPeticion().page).toBe('1')
})

it('con un solo tipo lo manda igual que antes', async () => {
  await irALaPagina2()
  await marcar('REDEEM')
  await waitFor(() => expect(ultimaPeticion()).toEqual({ page: '1', limit: '20', type: 'REDEEM' }))
})

it('buscar desde la página 2 le pregunta al SERVIDOR, desde la página 1, y «limpiar» regresa a todos', async () => {
  await irALaPagina2()
  fireEvent.click(screen.getByRole('button', { name: 'search' }))
  fireEvent.change(screen.getByPlaceholderText('search'), { target: { value: ' jose ' } })
  await screen.findByText('José')
  expect(ultimaPeticion()).toEqual({ page: '1', limit: '20', search: 'jose' })
  expect(screen.queryByText('Ana 1')).not.toBeInTheDocument()
  expect(screen.queryByText('transactions.searchCapped')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /filters\.clearAll/ }))
  await screen.findByText('Ana 1')
})

it('«Filas por página» llega a 100', async () => {
  pinta()
  await screen.findByText('Ana 1')
  fireEvent.click(screen.getByRole('combobox'))
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['10', '20', '30', '50', '100'])
})

it('si la búsqueda topa, lo dice', async () => {
  searchCapped = true
  pinta()
  expect(await screen.findByText('transactions.searchCapped')).toBeInTheDocument()
})
