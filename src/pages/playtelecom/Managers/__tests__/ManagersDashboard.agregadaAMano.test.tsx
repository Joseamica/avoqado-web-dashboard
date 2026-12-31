/**
 * Bitácora de marca blanca: cada checada enseña sólo su propia evidencia. La pantalla rellenaba lo que faltaba con la checada más
 * reciente de la persona, así que enseñaba la foto, la ubicación o el depósito de otro tramo como si fueran de ésta: en la que agregó un
 * gerente (hz:47a60776:D3) y en la que marcó la persona sin evidencia (hz:0e225ce4:D1).
 */
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type { AttendanceEntry } from '../components'
import ManagersDashboard from '../ManagersDashboard'

const reciente = {
  id: 'te-reloj',
  clockInTime: '2026-12-18T18:05:00.000Z',
  clockOutTime: '2026-12-18T23:00:00.000Z',
  checkInPhotoUrl: 'foto-de-las-12.jpg',
  facadePhotoUrl: 'fachada-de-las-12.jpg',
  checkOutPhotoUrl: 'salida-de-las-17.jpg',
  depositPhotoUrl: 'deposito-de-las-17.jpg',
  clockInLocation: { lat: 19.4, lng: -99.1 },
  clockOutLocation: { lat: 19.5, lng: -99.2 },
  cashSales: 300,
  validationStatus: 'PENDING',
}
const sinEvidencia = {
  checkInPhotoUrl: null,
  facadePhotoUrl: null,
  checkOutPhotoUrl: null,
  depositPhotoUrl: null,
  clockInLocation: null,
  clockOutLocation: null,
  cashSales: 0,
}
const ANA = {
  id: 's1',
  name: 'Ana',
  venueId: 'v1',
  venueName: 'Tienda',
  checkInTime: reciente.clockInTime,
  checkOutTime: reciente.clockOutTime,
  checkInPhotoUrl: reciente.checkInPhotoUrl,
  facadePhotoUrl: reciente.facadePhotoUrl,
  checkOutPhotoUrl: reciente.checkOutPhotoUrl,
  depositPhotoUrl: reciente.depositPhotoUrl,
  checkInLocation: reciente.clockInLocation,
  checkOutLocation: reciente.clockOutLocation,
  timeEntryId: reciente.id,
  validationStatus: 'APPROVED',
  cashSales: 300,
  allTimeEntries: [
    reciente,
    {
      ...reciente,
      ...sinEvidencia,
      id: 'te-mano',
      clockInTime: '2026-12-18T15:00:00.000Z',
      agregadaAMano: true,
    },
    { ...reciente, ...sinEvidencia, id: 'te-sin-evidencia', clockInTime: '2026-12-18T13:00:00.000Z' },
  ],
}
let staff: unknown[] = [ANA]

const sinDatos = () => ({ data: undefined, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined })
vi.mock('@/hooks/useStoresAnalysis', () => ({
  useStoresOverview: () => sinDatos(),
  useStoresStockSummary: () => sinDatos(),
  useStoresAnomalies: () => sinDatos(),
  useStoresVenues: () => sinDatos(),
  useStoresRevenueVsTarget: () => sinDatos(),
  useStoresStorePerformance: () => sinDatos(),
  useStoresStaffAttendance: () => ({ ...sinDatos(), data: { staff } }),
}))
vi.mock('../components', () => ({
  ManagerKpiCards: () => null,
  ManagerCharts: () => null,
  PhotoEvidenceModal: () => null,
  DepositApprovalDialog: () => null,
  AttendanceLog: ({ entries }: { entries: AttendanceEntry[] }) => (
    <ul>
      {entries.map(e => (
        <li key={e.id} data-testid={e.id}>
          {[
            e.clockInPhotoUrl,
            e.facadePhotoUrl,
            e.clockOutPhotoUrl,
            e.checkOutPhotoUrl,
            e.depositPhotoUrl,
            e.clockInLat,
            e.clockInLon,
            e.clockOutLat,
            e.clockOutLon,
            e.cashSales,
            e.validationStatus,
            ...e.incidents.map(i => i.label),
          ].join('|')}
        </li>
      ))}
    </ul>
  ),
}))
vi.mock('../../Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@tanstack/react-query', () => ({ useMutation: () => ({ mutate: () => undefined }), useQueryClient: () => ({}) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))

const COMPLETA =
  'foto-de-las-12.jpg|fachada-de-las-12.jpg|salida-de-las-17.jpg|salida-de-las-17.jpg|deposito-de-las-17.jpg|19.4|-99.1|19.5|-99.2|300'

it('🔴 la agregada a mano dice que lo es, sin la foto ni la ubicación de la otra checada', () => {
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-mano').textContent).toBe('|||||||||0|PENDING|Agregada a mano')
  expect(screen.getByTestId('te-reloj').textContent).toBe(`${COMPLETA}|PENDING|Sin Incidencias`)
})

it('🔴 la que marcó la persona sin foto, ubicación ni depósito lo dice, y no enseña los de su otra checada', () => {
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-sin-evidencia').textContent).toBe('|||||||||0|PENDING|Sin GPS|Sin Foto')
})

it('una respuesta sin la lista de checadas sigue enseñando la evidencia de la única que trae', () => {
  staff = [{ ...ANA, allTimeEntries: undefined }]
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-reloj').textContent).toBe(`${COMPLETA}|APPROVED|Sin Incidencias`)
})
