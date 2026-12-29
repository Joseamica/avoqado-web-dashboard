/**
 * hz:5c5a6715:D2 — la fecha y el mes que Contabilidad trae puestos son los del NEGOCIO. Salían de `toISOString()` (UTC): a las 7 p. m.
 * del 31 de diciembre un gasto nuevo ya decía 1 de enero y la lista abría en enero, así que el gasto y su IVA caían en el mes siguiente.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AccountingReports from '../AccountingReports'
import AccountsPayable from '../AccountsPayable'
import CashBasisVat from '../CashBasisVat'
import Expenses from '../Expenses'
import FixedAssets from '../FixedAssets'
import Isr from '../Isr'
import Journal from '../Journal'
import Nomina from '../Nomina'
import TrialBalance from '../TrialBalance'

const m = vi.hoisted(() => ({ get: vi.fn(), zona: 'America/Mexico_City' as string | undefined, t: (k: string) => k }))

vi.mock('@/api', () => ({ default: { get: m.get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { id: 'v1', timezone: m.zona } }),
}))
// La copia de la sucursal que guarda la sesión puede ser vieja (alguien cambió la zona en otra pestaña): nadie debe usarla (Codex r1 #1).
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'Asia/Tokyo' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const conMarco = (Pantalla: ComponentType) => (
  <QueryClientProvider client={cliente}>
    <MemoryRouter>
      <Pantalla />
    </MemoryRouter>
  </QueryClientProvider>
)
const abrir = (Pantalla: ComponentType) => render(conMarco(Pantalla))
const campo = (selector: string) =>
  waitFor(() => expect(document.querySelector(selector)).not.toBeNull()).then(() => document.querySelector(selector))

const reloj = (iso: string) => vi.setSystemTime(new Date(iso))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  reloj('2027-01-01T01:00:00Z') // 31-dic-2026 19:00 en Ciudad de México
  m.zona = 'America/Mexico_City'
  m.get.mockReset().mockReturnValue(new Promise(() => {})) // la fecha se ve aunque la lista siga cargando
})
afterEach(() => {
  cleanup()
  cliente.clear()
  vi.useRealTimers()
})

const ENCABEZADOS: Array<[string, ComponentType, string]> = [
  ['Gastos', Expenses, '#exp-period'],
  ['Activos fijos', FixedAssets, '#fa-period'],
  ['IVA en flujo', CashBasisVat, '#vat-period'],
  ['ISR', Isr, '#isr-period'],
  ['Nómina', Nomina, '#nom-period'],
  ['Balanza', TrialBalance, '#balance-period'],
  ['Reportes contables', AccountingReports, '#reports-period'],
  ['Cuentas por pagar', AccountsPayable, '#ap-asof'],
  ['Pólizas · mes a generar', Journal, '#journal-generate-period'],
  ['Pólizas · cierre de periodo', Journal, '[data-tour="period-lock-month"]'],
]
const conLibro = (cierres?: Promise<unknown>) =>
  m.get.mockImplementation(async (url: string) =>
    cierres && url.includes('period-locks')
      ? cierres
      : { data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', entries: [], accounts: [], locks: [] } },
  )

// Las dos a la vez: con sólo Ciudad de México pasaría una pantalla que la trajera fija (Codex r2 #4).
describe.each([
  ['a las 7 p. m. en Ciudad de México', 'America/Mexico_City', '2027-01-01T01:00:00Z'],
  ['a las 11 p. m. en Tijuana (en Ciudad de México ya es enero)', 'America/Tijuana', '2027-01-01T07:00:00Z'],
])('31 de diciembre %s', (_hora, zona, ahora) => {
  beforeEach(() => {
    m.zona = zona
    reloj(ahora)
  })

  it.each(ENCABEZADOS)('%s abre en diciembre, no en enero', async (_, Pantalla, selector) => {
    if (Pantalla === Journal) conLibro()
    abrir(Pantalla)
    expect(await campo(selector)).toHaveValue(selector === '#ap-asof' ? '2026-12-31' : '2026-12')
  })

  it('al borrar «Al día» en Cuentas por pagar regresa a hoy', async () => {
    abrir(AccountsPayable)
    const alDia = (await campo('#ap-asof'))!
    fireEvent.change(alDia, { target: { value: '2026-11-15' } })
    expect(alDia).toHaveValue('2026-11-15')
    fireEvent.change(alDia, { target: { value: '' } })
    expect(alDia).toHaveValue('2026-12-31')
  })

  it('un gasto nuevo trae la fecha de hoy', async () => {
    abrir(Expenses)
    fireEvent.click(await screen.findByRole('button', { name: 'expenses.new' }))
    expect(await campo('input[type="date"]')).toHaveValue('2026-12-31')
  })

  it('«Marcar pagado» trae la fecha de hoy', async () => {
    const gasto = {
      id: 'e1',
      proveedorNombre: 'Taller Ruiz',
      proveedorRfc: 'AAA010101AAA',
      fechaEmision: '2026-12-10',
      metodoPago: 'PPD',
      formaPago: null,
      categoria: 'GASTO_GENERAL',
      ivaCents: 1600,
      totalCents: 11600,
      deducible: true,
      ivaAcreditable: true,
      paymentStatus: 'UNPAID',
      posted: false,
    }
    const summary = { count: 1, totalCents: 0, ivaCents: 0, deducibleCents: 0 }
    m.get.mockResolvedValue({ data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', expenses: [gasto], summary } })
    abrir(Expenses)
    fireEvent.click(await screen.findByRole('button', { name: 'expenses.markPaid' }))
    expect(await campo('#pay-date')).toHaveValue('2026-12-31')
  })

  it('una póliza nueva trae la fecha de hoy', async () => {
    conLibro()
    abrir(Journal)
    fireEvent.click((await screen.findAllByRole('button', { name: 'journal.newEntry' }))[0])
    expect(await campo('input[type="date"]')).toHaveValue('2026-12-31')
  })

  it('el mes que se está cerrando no cambia si pasa la medianoche con la confirmación abierta', async () => {
    conLibro()
    abrir(Journal)
    fireEvent.click(await screen.findByRole('button', { name: 'periodLock.close' }))
    reloj('2027-01-01T09:00:00Z') // ya es enero en las dos
    fireEvent.change(await screen.findByPlaceholderText('periodLock.reasonPh'), { target: { value: 'Declaración presentada' } })
    expect(screen.getByPlaceholderText('periodLock.reasonPh')).toHaveValue('Declaración presentada')
    expect(document.querySelector('[data-tour="period-lock-month"]')).toHaveValue('2026-12')
  })

  it('«Generar» y «Cierre de periodo» enseñan siempre el mismo mes; uno elegido a mano se respeta (Codex r3 #1 y r4 #1)', async () => {
    const mes = (campo: string) => document.querySelector(campo) as HTMLInputElement
    const [generar, cierre] = ['#journal-generate-period', '[data-tour="period-lock-month"]']
    let llegan = (_: unknown) => {}
    conLibro(new Promise(r => (llegan = r)))
    const { rerender } = abrir(Journal)
    await waitFor(() => expect(mes(cierre)).toHaveValue('2026-12'))
    await waitFor(() => expect(cliente.isFetching()).toBe(1)) // sólo falta la lista de meses cerrados
    // Pasa la medianoche y llega la lista de meses cerrados: sólo se vuelve a pintar la tarjeta del cierre.
    reloj('2027-01-01T09:00:00Z')
    llegan({
      data: {
        needsFiscalSetup: false,
        rfc: 'EKU9003173C9',
        locks: [{ period: '2026-11', status: 'CLOSED', closedAt: '', reopenedAt: null, reason: null }],
      },
    })
    await screen.findByText('2026-11')
    expect(mes(cierre)).toHaveValue(mes(generar).value)
    // Se vuelve a pintar la pantalla: los dos pasan a enero.
    rerender(conMarco(Journal))
    expect([mes(generar).value, mes(cierre).value]).toEqual(['2027-01', '2027-01'])
    fireEvent.change(mes(cierre), { target: { value: '2026-10' } })
    rerender(conMarco(Journal))
    expect(mes(cierre)).toHaveValue('2026-10')
  })

  it('un activo nuevo y la baja de uno traen la fecha de hoy', async () => {
    const activo = {
      id: 'a1',
      organizationId: 'o',
      rfc: 'EKU9003173C9',
      venueId: 'v1',
      description: 'Horno',
      assetType: 'MOBILIARIO_OFICINA',
      assetTypeLabel: 'Mobiliario',
      moiCents: 100,
      depreciableBaseCents: 100,
      annualRate: 0.1,
      acquisitionDate: '2026-03-15',
      inServiceDate: '2026-03-15',
      salvageValueCents: 0,
      status: 'ACTIVE',
      sourceExpenseId: null,
      createdAt: '2026-03-15T18:00:00Z',
    }
    m.get.mockResolvedValue({ data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', assets: [activo], assetTypes: [] } })
    abrir(FixedAssets)
    fireEvent.click((await screen.findAllByRole('button', { name: 'fixedAssets.register' }))[0])
    expect(await campo('#fa-acq')).toHaveValue('2026-12-31')
    cleanup()
    abrir(FixedAssets)
    fireEvent.click(await screen.findByRole('button', { name: 'fixedAssets.dispose' }))
    expect(await campo('#dispose-date')).toHaveValue('2026-12-31')
  })
})

describe('manda la zona del negocio, no la de Ciudad de México ni la de la computadora', () => {
  // 1-ene 07:00 UTC = 31-dic 23:00 en Tijuana = 1-ene 01:00 en Ciudad de México.
  it.each([
    ['America/Tijuana', '2026-12', '2026-12-31'],
    ['America/Mexico_City', '2027-01', '2027-01-01'],
    ['GMT-6', '2027-01', '2027-01-01'], // zona vieja mal escrita: la de Ciudad de México, sin tronar
    [undefined, '2027-01', '2027-01-01'],
  ])('%s', async (zona, mes, dia) => {
    m.zona = zona
    reloj('2027-01-01T07:00:00Z')
    abrir(Expenses)
    expect(await campo('#exp-period')).toHaveValue(mes)
    fireEvent.click(await screen.findByRole('button', { name: 'expenses.new' }))
    expect(await campo('input[type="date"]')).toHaveValue(dia)
  })

  it('es el día de CALENDARIO: a la 1 a. m. del 1 de enero ya es enero (la fecha fiscal no sigue el corte de las 4:00)', async () => {
    reloj('2027-01-01T07:00:00Z')
    abrir(AccountsPayable)
    expect(await campo('#ap-asof')).toHaveValue('2027-01-01')
  })
})
