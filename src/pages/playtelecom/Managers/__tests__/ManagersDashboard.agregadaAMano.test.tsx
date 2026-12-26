/**
 * Bitácora de marca blanca (hz:47a60776:D3): una checada que agregó un gerente no trae foto ni ubicación. La pantalla rellena lo que
 * falta con la checada más reciente de la persona, así que enseñaba la foto de otro tramo como si fuera de ésta.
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
  facadePhotoUrl: null,
  checkOutPhotoUrl: null,
  depositPhotoUrl: null,
  clockInLocation: { lat: 19.4, lng: -99.1 },
  clockOutLocation: null,
  validationStatus: 'PENDING',
}
const ANA = {
  id: 's1',
  name: 'Ana',
  venueId: 'v1',
  venueName: 'Tienda',
  checkInTime: reciente.clockInTime,
  checkOutTime: reciente.clockOutTime,
  checkInPhotoUrl: reciente.checkInPhotoUrl,
  checkInLocation: reciente.clockInLocation,
  allTimeEntries: [
    reciente,
    {
      ...reciente,
      id: 'te-mano',
      checkInPhotoUrl: null,
      clockInLocation: null,
      clockInTime: '2026-12-18T15:00:00.000Z',
      agregadaAMano: true,
    },
  ],
}

const sinDatos = () => ({ data: undefined, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined })
vi.mock('@/hooks/useStoresAnalysis', () => ({
  useStoresOverview: () => sinDatos(),
  useStoresStockSummary: () => sinDatos(),
  useStoresAnomalies: () => sinDatos(),
  useStoresVenues: () => sinDatos(),
  useStoresRevenueVsTarget: () => sinDatos(),
  useStoresStorePerformance: () => sinDatos(),
  useStoresStaffAttendance: () => ({ ...sinDatos(), data: { staff: [ANA] } }),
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
          {[e.clockInPhotoUrl, e.clockInLat, ...e.incidents.map(i => i.label)].join('|')}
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

it('🔴 la agregada a mano dice que lo es, sin la foto ni la ubicación de la otra checada', () => {
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-mano')).toHaveTextContent(/^\|\|Agregada a mano$/)
  expect(screen.getByTestId('te-reloj')).toHaveTextContent('foto-de-las-12.jpg|19.4|Sin Incidencias')
})
