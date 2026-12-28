/**
 * hz:c222f6db:D4 · En Compras, filtrar desde la página 2 pedía la página 2 de lo filtrado: «Expirado» salía vacío aunque hubiera vencidas.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => ({ i18n: { t: (k: string) => k, i18n: { language: 'es' } } }))
const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn(), refundPurchase: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))

import CreditPackPurchasesTab from '../CreditPackPurchases'

const AYER = new Date(Date.now() - 86_400_000).toISOString()
const compra = (n: number) => ({
  id: `c${n}`, venueId: 'v1', customerId: 'cu1', customer: { id: 'cu1', firstName: `Ana ${n}` }, creditPackId: 'pk1', creditPack: { name: '5 clases' },
  purchasedAt: AYER, expiresAt: AYER, status: 'ACTIVE', displayStatus: 'EXPIRED', amountPaid: 500, itemBalances: [], createdAt: AYER,
})
let total: { todas: number; EXPIRED: number }
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const pinta = (qc = client()) => {
  render(<QueryClientProvider client={qc}><CreditPackPurchasesTab /></QueryClientProvider>)
  return qc
}
const siguiente = () => fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
const ultimaPeticion = () => paquetes.getPurchases.mock.lastCall?.[1]

beforeEach(() => {
  vi.clearAllMocks()
  total = { todas: 41, EXPIRED: 3 }
  // Como el SERVIDOR: una página que no existe contesta vacía, no con error.
  paquetes.getPurchases.mockImplementation(async (_v: string, { page, limit, status }: { page: number; limit: number; status?: string[] }) => {
    const n = total[status?.includes('EXPIRED') ? 'EXPIRED' : 'todas']
    const desde = (page - 1) * limit
    return {
      data: Array.from({ length: Math.max(Math.min(n - desde, limit), 0) }, (_, i) => compra(desde + i + 1)),
      meta: { page, limit, total: n, totalPages: Math.ceil(n / limit) },
    }
  })
})

it('filtrar «Expirado» desde la página 2 enseña las vencidas, en la página 1', async () => {
  pinta()
  await screen.findByText('Ana 1')
  siguiente()
  await screen.findByText('Ana 21')
  fireEvent.click(screen.getByRole('button', { name: /purchases\.columns\.status/ }))
  fireEvent.click(await screen.findByText('status.EXPIRED', { selector: '[role=dialog] *' }))
  fireEvent.click(screen.getByRole('button', { name: /apply|aplicar/i }))
  await screen.findByText('Ana 3')
  expect(ultimaPeticion()).toEqual({ page: 1, limit: 20, status: ['EXPIRED'] })
})

it('si la última página se queda sin compras, regresa a la que sí tiene', async () => {
  total.todas = 21
  const qc = pinta()
  await screen.findByText('Ana 1')
  siguiente()
  await screen.findByText('Ana 21')
  total.todas = 20
  await qc.invalidateQueries({ queryKey: ['credit-pack-purchases'] })
  await screen.findByText('Ana 20')
  await waitFor(() => expect(ultimaPeticion()).toMatchObject({ page: 1 }))
})

it('si la última página vuelve a tener compras, «siguiente» la abre al primer toque: no decide con lo que recordaba de ella', async () => {
  total.todas = 21
  const qc = pinta()
  await screen.findByText('Ana 1')
  siguiente()
  await screen.findByText('Ana 21')
  total.todas = 20
  await qc.invalidateQueries({ queryKey: ['credit-pack-purchases'] })
  await screen.findByText('Ana 20')
  total.todas = 21
  await qc.invalidateQueries({ queryKey: ['credit-pack-purchases'] })
  await waitFor(() => expect(screen.getByRole('button', { name: /next|siguiente/i })).toBeEnabled())
  siguiente()
  await screen.findByText('Ana 21')
})

// hz:c417f868:D1: con dos estados marcados el botón decía «Estado: 2» y se pedían TODAS.
it('con dos estados marcados pide los dos', async () => {
  pinta()
  await screen.findByText('Ana 1')
  fireEvent.click(screen.getByRole('button', { name: /purchases\.columns\.status/ }))
  fireEvent.click(await screen.findByText('status.EXPIRED', { selector: '[role=dialog] *' }))
  fireEvent.click(screen.getByText('status.EXHAUSTED', { selector: '[role=dialog] *' }))
  fireEvent.click(screen.getByRole('button', { name: /apply|aplicar/i }))
  await waitFor(() => expect(ultimaPeticion()?.status).toHaveLength(2))
  expect([...ultimaPeticion().status].sort()).toEqual(['EXHAUSTED', 'EXPIRED'])
})

// hz:c417f868:D1: «Buscar» sólo filtraba las 20 de la página abierta: quien estaba en la 2 no salía y el total no cambiaba.
it('buscar desde la página 2 le pregunta al SERVIDOR, desde la página 1, y enseña lo que contesta', async () => {
  pinta()
  await screen.findByText('Ana 1')
  siguiente()
  await screen.findByText('Ana 21')
  paquetes.getPurchases.mockImplementation(async (_v: string, { limit, search }: { limit: number; search?: string }) => ({
    data: search ? [{ ...compra(41), customer: { id: 'cu2', firstName: 'José' } }] : [compra(1)],
    meta: { page: 1, limit, total: 1, totalPages: 1 },
  }))
  fireEvent.click(screen.getByRole('button', { name: 'search' }))
  fireEvent.change(screen.getByPlaceholderText('search'), { target: { value: ' jose ' } })
  await screen.findByText('José')
  expect(ultimaPeticion()).toEqual({ page: 1, limit: 20, search: 'jose' })
  expect(screen.queryByText('purchases.searchCapped')).not.toBeInTheDocument()
})

// hz:c417f868:D1: el SERVIDOR rechaza más de 100 por página: con 200 la lista no cargaba.
it('«Filas por página» llega a 100', async () => {
  pinta()
  await screen.findByText('Ana 1')
  fireEvent.click(screen.getByRole('combobox'))
  expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['10', '20', '30', '50', '100'])
})

it('si la búsqueda topa, lo dice', async () => {
  paquetes.getPurchases.mockResolvedValue({ data: [compra(1)], meta: { page: 1, limit: 20, total: 1, totalPages: 1, searchCapped: true } })
  pinta()
  expect(await screen.findByText('purchases.searchCapped')).toBeInTheDocument()
})

it('«Reembolsar» se queda abierta hasta que contesta: antes se cerraba, y la respuesta borraba el motivo de la siguiente (hz:fefe1a4f:D4)', async () => {
  total = { todas: 1, EXPIRED: 0 }
  let contestar: (v: unknown) => void = () => {}
  paquetes.refundPurchase.mockImplementation(() => new Promise(r => (contestar = r)))
  pinta()
  await screen.findByText('Ana 1')
  await userEvent.click(screen.getAllByRole('button', { name: '' }).pop()!)
  await userEvent.click(await screen.findByText('actions.refund'))
  fireEvent.change(await screen.findByPlaceholderText('refund.reasonPlaceholder'), { target: { value: 'se fue a vivir lejos' } })
  fireEvent.click(screen.getByRole('button', { name: 'refund.confirm' }))
  await waitFor(() => expect(paquetes.refundPurchase).toHaveBeenCalledTimes(1))
  expect(screen.getByPlaceholderText('refund.reasonPlaceholder')).toHaveValue('se fue a vivir lejos')
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  expect(screen.getByPlaceholderText('refund.reasonPlaceholder')).toBeInTheDocument()
  contestar({})
  await waitFor(() => expect(screen.queryByPlaceholderText('refund.reasonPlaceholder')).toBeNull())
})

// hz:fefe1a4f:D4 · Codex r2: al quedarse abierta, dos toques en el mismo instante mandaban dos, y se podía corregir un motivo que ya se había ido.
it('«Reembolsar»: dos toques son un envío, y el motivo no se edita mientras se manda', async () => {
  total = { todas: 1, EXPIRED: 0 }
  let rechazar: (e: unknown) => void = () => {}
  paquetes.refundPurchase.mockReset().mockImplementation(() => new Promise((_, r) => (rechazar = r)))
  pinta()
  await screen.findByText('Ana 1')
  const abrir = async () => {
    await userEvent.click(screen.getAllByRole('button', { name: '' }).pop()!)
    await userEvent.click(await screen.findByText('actions.refund'))
    return screen.findByPlaceholderText('refund.reasonPlaceholder')
  }
  fireEvent.change(await abrir(), { target: { value: 'el de Ana' } })
  const confirmar = screen.getByRole('button', { name: 'refund.confirm' })
  act(() => {
    confirmar.click()
    confirmar.click()
  })
  await waitFor(() => expect(screen.getByPlaceholderText('refund.reasonPlaceholder')).toBeDisabled())
  rechazar({ response: { data: { message: 'no se pudo' } } })
  await waitFor(() => expect(confirmar).toBeEnabled())
  expect(paquetes.refundPurchase).toHaveBeenCalledTimes(1)
  // Falló: el motivo sigue ahí para intentarlo otra vez. Al cancelar no pasa a la compra siguiente.
  expect(screen.getByPlaceholderText('refund.reasonPlaceholder')).toHaveValue('el de Ana')
  await userEvent.click(screen.getByRole('button', { name: 'refund.cancel' }))
  expect(await abrir()).toHaveValue('')
})
