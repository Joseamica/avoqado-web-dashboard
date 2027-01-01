import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi, beforeEach } from 'vitest'

// Funciones normales, no vi.fn: `mockReset: true` vaciaría un vi.fn() del factory antes de cada prueba.
const h = vi.hoisted(() => ({
  gets: [] as Array<{ url: string; params: Record<string, string> }>,
  detallado: true,
  pedidos: [] as Array<{ tipo: string; cuerpo: { columns?: string[] } }>,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) =>
      o && typeof o === 'object' ? `${k}(${Object.entries(o).filter(([a]) => a !== 'ns').map(([a, b]) => `${a}=${String(b)}`).join(',')})` : k,
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({}), useTierFeatureAccess: () => ({ hasAccess: h.detallado }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-export-run', () => ({ useExportRun: () => ({ status: undefined }), useExporteVivo: () => null }))
vi.mock('@/components/export-run-progress', () => ({ ExportRunProgress: () => null }))
vi.mock('@/services/exportRuns.service', () => ({
  exportRunsService: {
    pedir: (_venueId: string, tipo: string, cuerpo: { columns?: string[] }) => {
      h.pedidos.push({ tipo, cuerpo })
      return Promise.resolve({ kind: 'run', runId: 'r1' })
    },
  },
  descargarBlob: () => {},
}))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: () => Promise.resolve({ data: [] }) } }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string, cfg: { params: Record<string, string> }) => {
      h.gets.push({ url, params: cfg.params })
      return Promise.resolve({ data: new Blob(['x']) })
    },
  },
}))
// El selector de fechas real abre un calendario: aquí sólo dice qué fechas recibió, y dos botones eligen otro periodo o el de la pantalla.
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({
    initialDateFrom,
    initialDateTo,
    horaDeCorte,
    onUpdate,
  }: {
    initialDateFrom: Date
    initialDateTo: Date
    horaDeCorte?: number
    onUpdate: (v: { range: { from: Date; to: Date } }) => void
  }) => (
    <>
      <span data-testid="rango" data-hora={horaDeCorte ?? 0}>{`${initialDateFrom.toISOString()}→${initialDateTo.toISOString()}`}</span>
      <button onClick={() => onUpdate({ range: { from: new Date(NOV_20.from), to: new Date(NOV_20.to) } })}>otro periodo</button>
      <button onClick={() => onUpdate({ range: { from: new Date(NOV_1.from), to: new Date(NOV_1.to) } })}>el de la pantalla</button>
    </>
  ),
}))

import { SalesSummaryExportDialog } from './SalesSummaryExportDialog'
import { OFERTA_CON_LISTAS as OFERTA_TIPADA, OFERTA_V1_CON_LISTAS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

const OFERTA_CON_LISTAS = OFERTA_TIPADA as any

type Props = Parameters<typeof SalesSummaryExportDialog>[0]
const NOV_1 = { from: new Date('2026-11-01T06:00:00.000Z'), to: new Date('2026-11-08T05:59:59.999Z') }
const NOV_20 = { from: new Date('2026-11-20T06:00:00.000Z'), to: new Date('2026-11-21T05:59:59.999Z') }
const MERCHANTS = [
  { id: 'ma-a', displayName: 'Comercio A' },
  { id: 'ma-b', displayName: 'Comercio B' },
] as Props['merchantAccounts']

const base = (over: Partial<Props> = {}): Props => ({
  open: false,
  onClose: () => {},
  venueId: 'v1',
  initialDateFrom: NOV_1.from,
  initialDateTo: NOV_1.to,
  merchantAccounts: MERCHANTS,
  ...over,
})

function pintar(props: Props) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const envolver = (p: Props): ReactNode => (
    <QueryClientProvider client={client}>
      <SalesSummaryExportDialog {...p} />
    </QueryClientProvider>
  )
  const r = render(envolver(props))
  return { rerender: (p: Props) => r.rerender(envolver(p)) }
}

const exportar = () => fireEvent.click(screen.getByRole('button', { name: /salesSummary\.export\.button/ }))
const casilla = (texto: string) => screen.getByText(texto).closest('label')!.querySelector('button[role="checkbox"]') as HTMLElement

beforeEach(() => {
  h.gets = []
  h.pedidos = []
  h.detallado = true
  ofertaActual.valor = OFERTA_V1_CON_LISTAS
})

describe('D13.1 · el diálogo de exportar trae lo que ves en la pantalla en CADA apertura', () => {
  it('🔴 abre con lo de la pantalla; cierras, cambias la pantalla y al volver a abrir trae lo nuevo', () => {
    const { rerender } = pintar(base())
    // Primera apertura: Tarjeta + Débito + Comercio B, del 1 al 7.
    rerender(base({ open: true, initialPaymentMethod: 'CARD', initialCardType: 'DEBIT', initialMerchantAccountId: 'ma-b' }))
    expect(screen.getByTestId('rango').textContent).toBe(`${NOV_1.from.toISOString()}→${NOV_1.to.toISOString()}`)
    expect(screen.getByText('salesSummary.export.filters.paymentMethodOptions.card')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.export.filters.cardTypeOptions.debit')).toBeInTheDocument()
    expect(screen.getByText('Comercio B')).toBeInTheDocument()

    // Cierra; en la pantalla cambian a Efectivo, sin comercio, y al día 20.
    rerender(base({ open: false, initialPaymentMethod: 'CARD', initialCardType: 'DEBIT', initialMerchantAccountId: 'ma-b' }))
    rerender(base({ open: false, initialDateFrom: NOV_20.from, initialDateTo: NOV_20.to, initialPaymentMethod: 'CASH' }))
    rerender(base({ open: true, initialDateFrom: NOV_20.from, initialDateTo: NOV_20.to, initialPaymentMethod: 'CASH' }))

    expect(screen.getByTestId('rango').textContent).toBe(`${NOV_20.from.toISOString()}→${NOV_20.to.toISOString()}`)
    expect(screen.getByText('salesSummary.export.filters.paymentMethodOptions.cash')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.export.filters.cardTypeOptions.debit')).not.toBeInTheDocument()
    expect(screen.queryByText('Comercio B')).not.toBeInTheDocument()
  })

  it('lo que se pide al servidor es lo de la pantalla (fechas y filtros de la segunda apertura)', async () => {
    const { rerender } = pintar(base())
    rerender(base({ open: true, initialPaymentMethod: 'CARD', initialCardType: 'AMEX' }))
    rerender(base({ open: false }))
    rerender(base({ open: true, initialDateFrom: NOV_20.from, initialDateTo: NOV_20.to, initialMerchantAccountId: 'ma-a' }))
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params).toMatchObject({
      mode: 'summary',
      startDate: NOV_20.from.toISOString(),
      endDate: NOV_20.to.toISOString(),
      merchantAccountId: 'ma-a',
    })
    expect(h.gets[0].params.paymentMethod).toBeUndefined()
    expect(h.gets[0].params.cardType).toBeUndefined()
  })

  it('🔴 Codex r15 #1 · si la afiliación elegida sale de la lista con el diálogo abierto, se quita sola y no se manda', async () => {
    const { rerender } = pintar(base())
    rerender(base({ open: true, initialMerchantAccountId: 'ma-a' }))
    // Soporte retira «Comercio A»: la lista que pasa la pantalla ya sólo trae «Comercio B».
    rerender(base({ open: true, initialMerchantAccountId: 'ma-a', merchantAccounts: [MERCHANTS![1]] }))
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params.merchantAccountId).toBeUndefined()
  })

  it('la tarjeta de fechas tiene título (D13.7)', () => {
    pintar(base({ open: true }))
    expect(screen.getByText('salesSummary.export.dateRange.label')).toBeInTheDocument()
  })
})

describe('D13.2 · «Por periodo» lleva el tipo de informe de la pantalla', () => {
  it('🔴 manda reportType=hours si la pantalla está por horas, y lo dice', async () => {
    pintar(base({ open: true, reportType: 'hours' }))
    fireEvent.click(casilla('salesSummary.export.sections.byPeriod'))
    expect(
      screen.getByText('salesSummary.export.sections.byPeriodHint(type=salesSummary.controls.reportType.options.hours)'),
    ).toBeInTheDocument()
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params.sections.split(',')).toContain('byPeriod')
    expect(h.gets[0].params.reportType).toBe('hours')
  })

  it('con la pantalla en «Resumen» va por día; sin «Por periodo» no manda reportType', async () => {
    pintar(base({ open: true, reportType: 'summary' }))
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params.reportType).toBeUndefined()
    fireEvent.click(casilla('salesSummary.export.sections.byPeriod'))
    expect(screen.getByText('salesSummary.export.sections.byPeriodDefaultHint')).toBeInTheDocument()
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(2))
    expect(h.gets[1].params.reportType).toBe('days')
  })
})

describe('D13.5 / D13.6 · secciones', () => {
  it('🔴 sin ninguna sección el botón se apaga y dice por qué', () => {
    pintar(base({ open: true }))
    fireEvent.click(casilla('salesSummary.export.sections.totals'))
    fireEvent.click(casilla('salesSummary.export.sections.paymentMethods'))
    expect(screen.getByRole('button', { name: /salesSummary\.export\.button/ })).toBeDisabled()
    expect(screen.getByText('salesSummary.export.sections.noneSelected')).toBeInTheDocument()
  })

  it('con un filtro de método, el desglose por método se apaga: marcarlo solo no deja exportar un archivo vacío', () => {
    pintar(base({ open: true, initialPaymentMethod: 'CASH' }))
    fireEvent.click(casilla('salesSummary.export.sections.totals')) // queda sólo «Desglose por método de pago», que sale vacío
    expect(screen.getByText('salesSummary.export.sections.paymentMethodsDisabledHint')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /salesSummary\.export\.button/ })).toBeDisabled()
  })

  it('«Estado del periodo» se puede exportar', async () => {
    pintar(base({ open: true }))
    fireEvent.click(casilla('salesSummary.export.sections.statement'))
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params.sections.split(',')).toContain('statement')
  })
})

describe('QR anterior (un negocio que lo tuvo)', () => {
  it('se nombra en el filtro y apaga «Transacciones detalladas» con su razón', () => {
    pintar(base({ open: true, initialPaymentMethod: 'QR_LEGACY' }))
    expect(screen.getByText('salesSummary.export.filters.paymentMethodOptions.qr_legacy')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.export.mode.detailedQrHint')).toBeInTheDocument()
    expect(document.getElementById('mode-detailed')).toBeDisabled()
  })

  it('apaga «Desglose por comercio» (esos cobros no tienen comercio): marcarlo solo no deja bajar un archivo vacío', () => {
    pintar(base({ open: true, initialPaymentMethod: 'QR_LEGACY' }))
    expect(screen.getByText('salesSummary.export.sections.merchantAccountsQrHint')).toBeInTheDocument()
    fireEvent.click(casilla('salesSummary.export.sections.merchantAccounts'))
    fireEvent.click(casilla('salesSummary.export.sections.totals'))
    expect(screen.getByRole('button', { name: /salesSummary\.export\.button/ })).toBeDisabled()
  })
})

describe('Redondeo de efectivo (27-nov)', () => {
  it('«Ventas detalladas» pide la columna «Redondeo de efectivo» (cashRounding) al SERVIDOR', async () => {
    pintar(base({ open: true }))
    fireEvent.click(document.getElementById('mode-detailed')!)
    expect(screen.getByText('salesSummary.export.columns.cashRounding')).toBeInTheDocument()
    exportar()
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(h.pedidos[0].tipo).toBe('ventas-detalladas')
    expect(h.pedidos[0].cuerpo.columns).toContain('cashRounding')
  })
})

describe('D7 · la insignia del modo detallado nombra el plan que trae la exportación', () => {
  const nombres = { ...OFERTA_CON_LISTAS.featureNames, TRANSACTION_EXPORT: { es: 'Exportación', en: 'Export', fr: 'Export' } }
  const insignia = () => screen.getByText('salesSummary.export.mode.detailed').closest('div')!.textContent
  it('con la v1 dice PREMIUM, como siempre', () => {
    pintar(base({ open: true }))
    expect(insignia()).toContain('PLAN.TIERS.PREMIUM.NAME')
  })
  it('con el plan renombrado dice su nombre', () => {
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      featureNames: nombres,
      PRO: { ...OFERTA_CON_LISTAS.PRO, features: [...OFERTA_CON_LISTAS.PRO.features, 'TRANSACTION_EXPORT'] },
    }
    pintar(base({ open: true }))
    expect(insignia()).toContain('PLUS')
  })
  it('si ya ningún plan la trae, un candado sin nombre de plan', () => {
    ofertaActual.valor = {
      ...OFERTA_CON_LISTAS,
      featureNames: nombres,
      PREMIUM: { ...OFERTA_CON_LISTAS.PREMIUM, features: OFERTA_CON_LISTAS.PREMIUM.features.filter((c: string) => c !== 'TRANSACTION_EXPORT') },
    }
    pintar(base({ open: true }))
    expect(insignia()).not.toMatch(/PLUS|PREMIUM|PRO/i)
  })
})

describe('hz:117e7d39:D6 · el exporte del Resumen con el día de negocio', () => {
  // El día de negocio del 5-dic: de las 4:00 (10:00Z) a las 3:59:59.999 del 6, en la Ciudad de México.
  const DIA_5 = { from: new Date('2026-12-05T10:00:00.000Z'), to: new Date('2026-12-06T09:59:59.999Z') }

  it('manda los MISMOS instantes que la pantalla (4:00 → 3:59:59.999) y la marca diaDeNegocio=1', async () => {
    pintar(base({ open: true, initialDateFrom: DIA_5.from, initialDateTo: DIA_5.to }))
    exportar()
    await waitFor(() => expect(h.gets).toHaveLength(1))
    expect(h.gets[0].params).toMatchObject({
      startDate: '2026-12-05T10:00:00.000Z',
      endDate: '2026-12-06T09:59:59.999Z',
      diaDeNegocio: '1',
    })
  })

  it('su selector corta a las 4:00 y la leyenda lo dice', () => {
    pintar(base({ open: true, initialDateFrom: DIA_5.from, initialDateTo: DIA_5.to }))
    expect(screen.getByTestId('rango')).toHaveAttribute('data-hora', '4')
    expect(screen.getByText('dateRange.leyendaDelCorte')).toBeInTheDocument()
  })
})

describe('hz:15ec4b14:D4 · «≈ N transacciones» es lo que contó la pantalla', () => {
  const numero = () => screen.queryByText(/salesSummary\.export\.estimatedCount/)?.textContent
  const avisoDelPdf = () => screen.queryByText('salesSummary.export.tooLargeHint')
  const elegir = (texto: string) => fireEvent.click(screen.getByText(texto))
  const abrir = (over: Partial<Props> = {}) => {
    pintar(base({ open: true, estimatedCount: 1500, ...over }))
    fireEvent.click(document.getElementById('mode-detailed')!)
    fireEvent.click(document.getElementById('fmt-pdf')!)
    expect(numero()).toBe('salesSummary.export.estimatedCount(count=1500)')
    expect(avisoDelPdf()).toBeInTheDocument()
  }
  const sinNumero = () => {
    expect(numero()).toBeUndefined()
    expect(avisoDelPdf()).not.toBeInTheDocument()
  }

  it('🔴 con otro periodo no dice el número de la pantalla ni avisa del tope con él; al regresarlo, vuelve', () => {
    abrir()
    elegir('otro periodo')
    sinNumero()
    elegir('el de la pantalla')
    expect(numero()).toBe('salesSummary.export.estimatedCount(count=1500)')
  })

  it.each([
    ['forma de pago', 'salesSummary.export.filters.paymentMethod', 'salesSummary.export.filters.paymentMethodOptions.cash'],
    ['comercio', 'salesSummary.export.filters.merchant', 'Comercio B'],
  ])('🔴 con otra %s, tampoco', (_que, pastilla, opcion) => {
    abrir()
    elegir(pastilla)
    elegir(opcion)
    sinNumero()
  })

  it('con los filtros que ya traía la pantalla, sí lo dice', () => {
    abrir({ initialPaymentMethod: 'CARD', initialCardType: 'DEBIT', initialMerchantAccountId: 'ma-b' })
  })
})

// hz:8b989ab1:D3: «Estado del periodo» y «Desglose por comercio» traen el neto que llega al banco; sin «Saldo disponible» no se ofrecen.
it('🔴 sin permiso de ver depósitos, el archivo no ofrece «Estado del periodo» ni «Desglose por comercio»; lo demás sigue', () => {
  const { rerender } = pintar(base({ open: true, conDepositos: false }))
  expect(screen.queryByText('salesSummary.export.sections.statement')).toBeNull()
  expect(screen.queryByText('salesSummary.export.sections.merchantAccounts')).toBeNull()
  expect(screen.getByText('salesSummary.export.sections.totals')).toBeInTheDocument()
  rerender(base({ open: true }))
  expect(screen.getByText('salesSummary.export.sections.statement')).toBeInTheDocument()
})
