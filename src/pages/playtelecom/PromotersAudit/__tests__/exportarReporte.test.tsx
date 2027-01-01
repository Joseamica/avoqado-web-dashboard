import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({ staff: [] as unknown[] }))
const exportToExcel = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { get: async () => ({ data: { success: true, data: { staff: red.staff } } }) } }))
vi.mock('@/utils/export', () => ({ exportToExcel }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/access.service', () => ({ default: { getVenues: async () => ({ venues: [] }) } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'v1', organizationId: 'o1' } }) }))

import PromotersAuditPage from '../PromotersAuditPage'
import { periodoDelReporte } from '../auditoriaDePromotores'

const persona = (name: string, extra: object = {}) => ({
  id: name,
  name,
  venueId: 'v1',
  venueName: 'Centro',
  sales: 350,
  breakMinutes: 20,
  status: 'ACTIVE',
  attendancePercent: 100,
  allTimeEntries: [{ clockInTime: '2026-12-30T15:05:00.000Z', clockOutTime: '2026-12-30T23:10:00.000Z', status: 'CLOCKED_OUT' }],
  ...extra,
})
const abrir = () =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PromotersAuditPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
const boton = () => screen.getByRole('button', { name: /Exportar Reporte/ })

beforeEach(() => {
  vi.clearAllMocks()
  red.staff = [persona('Beto Lara'), persona('Ana Ruiz', { sales: 0, breakMinutes: 0, status: 'INACTIVE', allTimeEntries: [] })]
})
afterEach(cleanup)

it('🔴 «Exportar Reporte» baja el Excel con lo que enseña la tabla', async () => {
  abrir()
  await screen.findByText('Beto Lara')
  fireEvent.click(boton())
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1))
  const [filas, archivo, hoja] = exportToExcel.mock.calls[0]
  const hoy = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
  expect(filas).toEqual([
    {
      Fecha: hoy,
      Estado: 'Activo',
      Promotor: 'Beto Lara',
      Tienda: 'Centro',
      'Check-in': expect.stringMatching(/0?9:05/),
      'Check-out': expect.stringMatching(/0?5:10|17:10/),
      Venta: 350,
      'Descanso (minutos)': 20,
    },
    {
      Fecha: hoy,
      Estado: 'Inactivo',
      Promotor: 'Ana Ruiz',
      Tienda: 'Centro',
      'Check-in': '',
      'Check-out': '',
      Venta: 0,
      'Descanso (minutos)': 0,
    },
  ])
  expect(archivo).toMatch(/^auditoria-promotores-\d{4}-\d{2}-\d{2}$/)
  expect(hoja).toBe('Promotores')
})

it('dos toques seguidos bajan un solo archivo, y si falla lo dice y se puede repetir', async () => {
  let fallar!: (e: Error) => void
  exportToExcel.mockImplementationOnce(() => new Promise((_, no) => (fallar = no)))
  abrir()
  await screen.findByText('Beto Lara')
  fireEvent.click(boton())
  fireEvent.click(boton())
  await waitFor(() => expect(exportToExcel).toHaveBeenCalledTimes(1))
  expect(boton()).toBeDisabled()
  fallar(new Error('sin espacio'))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('No se pudo') })))
  expect(boton()).toBeEnabled()
})

it('sin nadie en la tabla no hay nada que bajar', async () => {
  red.staff = []
  abrir()
  await waitFor(() => expect(boton()).toBeDisabled())
})

it('🔴 el Excel dice de qué día son los datos, no el día en que se bajó', () => {
  const hoy = '2026-12-31'
  expect(periodoDelReporte({}, hoy)).toBe(hoy)
  expect(periodoDelReporte({ startDate: '2026-12-30', endDate: '2026-12-30' }, hoy)).toBe('2026-12-30')
  expect(periodoDelReporte({ startDate: '2026-12-24', endDate: '2026-12-30' }, hoy)).toBe('2026-12-24 a 2026-12-30')
  // «antes de» / «después de» mandan una sola fecha, y el SERVIDOR contesta con las ventas y checadas de hoy.
  expect(periodoDelReporte({ startDate: '2026-12-28' }, hoy)).toBe(hoy)
})
