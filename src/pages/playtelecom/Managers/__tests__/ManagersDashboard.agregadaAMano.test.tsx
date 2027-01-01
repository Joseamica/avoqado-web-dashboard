/**
 * Bitácora de marca blanca: cada checada enseña sólo su propia evidencia. La pantalla rellenaba lo que faltaba con la checada más
 * reciente de la persona, así que enseñaba la foto, la ubicación o el depósito de otro tramo como si fueran de ésta: en la que agregó un
 * gerente (hz:47a60776:D3) y en la que marcó la persona sin evidencia (hz:0e225ce4:D1).
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import type { ReactNode } from 'react'

import type { CrossStoreAnomaly } from '@/services/storesAnalysis.service'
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
let staff: unknown[]
let avisos: unknown[]
const pedida = vi.fn()
beforeEach(() => {
  staff = [ANA]
  avisos = []
  pedida.mockClear()
})

const sinDatos = () => ({ data: undefined, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined })
vi.mock('@/hooks/useStoresAnalysis', () => ({
  useStoresOverview: () => sinDatos(),
  useStoresStockSummary: () => sinDatos(),
  useStoresAnomalies: () => ({ ...sinDatos(), data: { anomalies: avisos } }),
  useStoresVenues: () => sinDatos(),
  useStoresRevenueVsTarget: () => sinDatos(),
  useStoresStorePerformance: () => sinDatos(),
  useStoresStaffAttendance: (opciones: unknown) => {
    pedida(opciones)
    return { ...sinDatos(), data: { staff } }
  },
}))
vi.mock('../components', () => ({
  ManagerKpiCards: ({ data, anomalies }: { data: { incidents: { count: unknown }[] }; anomalies: CrossStoreAnomaly[] }) => (
    <>
      <p data-testid="deposito">{String(data.incidents[2].count)}</p>
      <p data-testid="detalle">
        {anomalies
          .filter(a => a.type === 'PENDING_DEPOSITS')
          .map(a => a.id)
          .join('|')}
      </p>
    </>
  ),
  ManagerCharts: () => null,
  PhotoEvidenceModal: () => null,
  DepositApprovalDialog: () => null,
  AttendanceLog: ({ entries, filtradaDesdeArriba }: { entries: AttendanceEntry[]; filtradaDesdeArriba: boolean }) => (
    <ul data-filtrada={filtradaDesdeArriba}>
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
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: ReactNode }) => (
    <select value={value} onChange={e => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value }: { value: string }) => <option value={value}>{value}</option>,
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

it('🔴 «Fuera de Rango» sale sólo en la checada que fue lejos, no en las otras de la persona (hz:56d62e6e:D1)', () => {
  avisos = [{ id: 'gps-violation-te-reloj', type: 'GPS_VIOLATION', description: 'Ana hizo check-in 7.0km fuera del rango en Tienda' }]
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-reloj').textContent).toContain('Fuera de Rango')
  expect(screen.getByTestId('te-sin-evidencia').textContent).not.toContain('Fuera de Rango')
})

it('🔴 «Fuera de Rango» sale también en un día pasado: lo dice la checada, aunque los avisos de hoy no la traigan (hz:56d62e6e:D4)', () => {
  staff = [{ ...ANA, allTimeEntries: ANA.allTimeEntries.map(te => ({ ...te, fueraDeRango: te.id === 'te-reloj' })) }]
  render(<ManagersDashboard />)
  expect(screen.getByTestId('te-reloj').textContent).toBe(`${COMPLETA}|PENDING|Fuera de Rango`)
  expect(screen.getByTestId('te-sin-evidencia').textContent).toBe('|||||||||0|PENDING|Sin GPS|Sin Foto')
})

it('🔴 el filtro «Estado» enseña las checadas con ese estado y no se lo pide al SERVIDOR, que ahí espera otro (hz:56d62e6e:D2)', () => {
  staff = [{ ...ANA, allTimeEntries: ANA.allTimeEntries.map(te => (te.id === 'te-mano' ? { ...te, validationStatus: 'APPROVED' } : te)) }]
  render(<ManagersDashboard />)
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'APPROVED' } })
  expect(screen.getAllByRole('listitem').map(li => li.dataset.testid)).toEqual(['te-mano'])
  expect(pedida.mock.calls.every(([o]) => o.status === undefined)).toBe(true)
  expect(screen.getByRole('list').dataset.filtrada).toBe('true')
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'PENDING' } })
  expect(screen.getAllByRole('listitem').map(li => li.dataset.testid)).toEqual(['te-reloj', 'te-sin-evidencia'])
})

it('🔴 «Depósito» marca a quien vendió en efectivo y no subió su recibo; la selfie de salida no cuenta (hz:56d62e6e:D3)', () => {
  const con = (id: string, cambios: object) => ({ ...reciente, id, ...cambios })
  staff = [
    {
      ...ANA,
      allTimeEntries: [
        con('selfie-sin-recibo', { depositPhotoUrl: null }),
        con('recibo-sin-selfie', { checkOutPhotoUrl: null }),
        con('sin-efectivo', { depositPhotoUrl: null, checkOutPhotoUrl: null, cashSales: 0 }),
        con('sin-salida', { depositPhotoUrl: null, clockOutTime: null }),
        // Salida olvidada: el SERVIDOR la cierra a la hora de la entrada y su efectivo llega en 0; cuenta el del día.
        con('olvidada', { depositPhotoUrl: null, clockOutTime: reciente.clockInTime, cashSales: 0, salidaOlvidada: true }),
      ],
    },
  ]
  render(<ManagersDashboard />)
  expect(screen.getByTestId('deposito').textContent).toBe('2')
  expect(screen.getByTestId('detalle').textContent).toBe('deposit-selfie-sin-recibo|deposit-olvidada')
})

it('🔴 los contadores de incidencias no siguen el filtro «Estado»: vacío no quiere decir «OK»', () => {
  staff = [{ ...ANA, allTimeEntries: [{ ...reciente, depositPhotoUrl: null }] }]
  render(<ManagersDashboard />)
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'REJECTED' } })
  expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  expect(screen.getByTestId('deposito').textContent).toBe('1')
  expect(screen.getByTestId('detalle').textContent).toBe('deposit-te-reloj')
})
