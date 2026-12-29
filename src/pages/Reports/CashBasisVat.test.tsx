import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useIvaCashflow } from '@/hooks/useIvaCashflow'
import CashBasisVat from './CashBasisVat'
import { useDiot } from '@/hooks/useExpenses'
import { expenseKeys } from '@/services/fiscal/expense.service'
import { ivaCashflowKeys } from '@/services/fiscal/ivaFlujo.service'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key} ${Object.values(opts).join(' ')}` : key),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/useIvaCashflow', () => ({ useIvaCashflow: vi.fn() }))
// La pantalla (y su FeatureGate) piden el candado del plan, su precio suelto y la DIOT: se simulan con acceso, sin red ni
// proveedor (nota del brief: se ajusta la simulación, nunca la pantalla). Funciones normales, no vi.fn: la config tiene
// `mockReset: true`, que vaciaría un vi.fn() del factory antes de cada prueba.
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true, requiredTier: 'premium', isLoading: false, isResolved: true }),
}))
// B4: el cartel del FeatureGate lee la oferta vigente (usePlanOffer); aquí hay acceso y no se pinta: se simula sin red ni QueryClient.
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => ({ estado: 'cargando' }), useNombreDelPlan: () => 'Premium' }))
vi.mock('@/hooks/use-feature-price', () => ({ useFeaturePrice: () => ({ price: null, canSeePrices: false, canPurchase: false }) }))
vi.mock('@/hooks/useExpenses', () => ({ useDiot: vi.fn() }))

const cliente = new QueryClient()
const pantalla = () =>
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <CashBasisVat />
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('CashBasisVat · el error del mes y la línea de las devoluciones (Codex r5 R5-8, R5-10; fallo 6)', () => {
  // Con llaves: un `beforeEach` que DEVUELVE una función hace que Vitest la llame como limpieza tras cada prueba; sin ellas
  // devolvería el doble y, en el hook, su promesa rechazada tumbaba la prueba después de pasar.
  beforeEach(() => {
    vi.mocked(useIvaCashflow).mockReset()
    vi.mocked(useDiot).mockReturnValue({ data: undefined, isLoading: false, isError: false } as never)
  })

  it('🔴 REPORT_TIMEOUT: el texto propio de la pantalla mensual, no «elige un rango más corto»', () => {
    vi.mocked(useIvaCashflow).mockReturnValue({
      isLoading: false,
      isError: true,
      error: { response: { data: { code: 'REPORT_TIMEOUT', message: 'El periodo es muy grande…' } } },
      data: undefined,
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(screen.getByText('accountingError.mesNoCalculado')).toBeInTheDocument()
    expect(screen.queryByText('El periodo es muy grande…')).not.toBeInTheDocument()
  })

  it('🔴 un mes con devoluciones y sin ventas: sin el aviso de actividad cero, y con la línea fija (que sale siempre)', () => {
    vi.mocked(useIvaCashflow).mockReturnValue({
      isLoading: false,
      isError: false,
      error: null,
      data: { needsFiscalSetup: false, zeroActivity: false, refundCount: 2, ivaTrasladadoPorTasaCents: { '0.16': -690 } },
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(screen.queryByText('cashBasisVat.zeroBody')).not.toBeInTheDocument()
    expect(screen.getByTestId('aviso-iva-por-tasa')).toBeInTheDocument()
  })

  it('🔴 M-B (revisión final) · REPORT_TOO_LARGE por una VENTA: el mensaje del servidor, que nombra el folio; no «vuelve a intentarlo»', () => {
    vi.mocked(useIvaCashflow).mockReturnValue({
      isLoading: false,
      isError: true,
      error: {
        response: {
          data: {
            code: 'REPORT_TOO_LARGE',
            message:
              'La venta F-1234 tiene demasiados renglones, descuentos o devoluciones para calcular este reporte. Escríbenos a soporte con ese folio.',
            details: { motivo: 'ORDEN', folio: 'F-1234' },
          },
        },
      },
      data: undefined,
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(
      screen.getByText(
        'La venta F-1234 tiene demasiados renglones, descuentos o devoluciones para calcular este reporte. Escríbenos a soporte con ese folio.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('accountingError.mesNoCalculado')).not.toBeInTheDocument()
  })

  it('control — M-B · REPORT_TOO_LARGE del PERIODO: el texto del mes, como siempre', () => {
    vi.mocked(useIvaCashflow).mockReturnValue({
      isLoading: false,
      isError: true,
      error: {
        response: {
          data: { code: 'REPORT_TOO_LARGE', message: 'No pudimos calcular este mes…', details: { motivo: 'PERIODO', limite: 300000 } },
        },
      },
      data: undefined,
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(screen.getByText('accountingError.mesNoCalculado')).toBeInTheDocument()
  })
})

describe('CashBasisVat · el IVA que le retuvieron sus clientes (hz:45f9fb9c:D2)', () => {
  const renglon = (retencionesCents: number | null) => {
    vi.mocked(useDiot).mockReturnValue({ data: undefined, isLoading: false, isError: false } as never)
    vi.mocked(useIvaCashflow).mockReturnValue({
      isLoading: false,
      isError: false,
      error: null,
      data: { needsFiscalSetup: false, retencionesCents },
    } as never)
    pantalla()
    return screen.getByText('cashBasisVat.retenciones').closest('.justify-between')
  }

  it('🔴 si se capturó, sale su importe: ya se restó del IVA a pagar', () => {
    expect(renglon(1_234_00)).toHaveTextContent('$1,234.00')
    expect(screen.queryByText('cashBasisVat.sinCapturar')).not.toBeInTheDocument()
  })

  it('si no se ha capturado lo dice, y no enseña $0.00', () => {
    expect(renglon(null)).toHaveTextContent('—')
    expect(screen.getByText('cashBasisVat.sinCapturar')).toBeInTheDocument()
  })
})

describe('CashBasisVat · el IVA que retuvo a proveedores se resta un mes después (hz:f2a864fc:D2)', () => {
  const renglon = (data: object) => {
    vi.mocked(useDiot).mockReturnValue({ data: undefined, isLoading: false, isError: false } as never)
    vi.mocked(useIvaCashflow).mockReturnValue({ isLoading: false, isError: false, error: null, data: { needsFiscalSetup: false, ...data } } as never)
    pantalla()
    return screen.getByText('cashBasisVat.ivaAcreditable').closest('.justify-between')
  }

  it('🔴 dice cuánto viene del mes pasado y cuánto queda para el siguiente', () => {
    const r = renglon({ acreditablePagadoCents: 266_67, retenidoMesAnteriorCents: 106_67, retenidoPorAcreditarCents: 53_33 })
    expect(r).toHaveTextContent('$266.67')
    expect(r).toHaveTextContent('cashBasisVat.retenidoMesAnterior $106.67')
    expect(r).toHaveTextContent('cashBasisVat.retenidoPorAcreditar $53.33')
  })

  it('🔴 en el mes que sólo recibe lo retenido, sin gastos ni DIOT, también dice por qué no es igual al libro (Codex código r1 #5)', () => {
    expect(renglon({ acreditablePagadoCents: 106_67, retenidoMesAnteriorCents: 106_67 })).toHaveTextContent('cashBasisVat.libroYDiot')
  })

  it.each([
    ['sin retenciones', { retenidoMesAnteriorCents: 0, retenidoPorAcreditarCents: 0 }],
    ['con un servidor anterior, que no lo manda', {}],
  ])('%s, el renglón queda como siempre', (_caso, extra) => {
    expect(renglon({ acreditablePagadoCents: 160_00, ...extra })).toHaveTextContent(/^cashBasisVat\.ivaAcreditablecashBasisVat\.ivaAcreditableHint\$160\.00$/)
  })
})

describe('CashBasisVat · DIOT: lo pagado que no se acredita (hz:5c5a6715:D1)', () => {
  const fila = {
    proveedorRfc: 'CACO850101AB1',
    proveedorNombre: 'Café del Centro SA',
    tipoTercero: 'NACIONAL',
    tipoTerceroCodigo: '04',
    ivaAcreditableCents: 16000,
    comprobantes: 1,
  }
  const conDiot = (rows: object[], totals: object) => {
    vi.mocked(useIvaCashflow).mockReturnValue({ isLoading: false, isError: false, error: null, data: { needsFiscalSetup: false } } as never)
    vi.mocked(useDiot).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { needsFiscalSetup: false, rows, totals: { proveedores: rows.length, ...totals }, cuadraConIvaFlujo: true },
    } as never)
    pantalla()
  }

  it('🔴 enseña cuánto no se acredita, por proveedor y en total, y no lo suma al acreditable', () => {
    conDiot(
      [
        { ...fila, ivaNoAcreditableCents: 0 },
        { ...fila, proveedorRfc: 'PEPJ800101XY9', proveedorNombre: 'Ferretería Pérez', ivaAcreditableCents: 0, ivaNoAcreditableCents: 40000 },
      ],
      { ivaAcreditableCents: 16000, ivaNoAcreditableCents: 40000 },
    )
    expect(screen.getByRole('columnheader', { name: 'cashBasisVat.diotIvaNoAcred' })).toBeInTheDocument()
    const ferreteria = screen.getByRole('row', { name: /Ferretería Pérez/ })
    expect(ferreteria).toHaveTextContent('$0.00')
    expect(ferreteria).toHaveTextContent('$400.00')
    expect(screen.getByText('cashBasisVat.diotTotal').parentElement).toHaveTextContent('$160.00')
    expect(screen.getByText('cashBasisVat.diotTotalNoAcred').closest('.justify-between')).toHaveTextContent('$400.00')
    expect(screen.getByText('cashBasisVat.diotNoAcredHint')).toBeInTheDocument()
  })

  it('🔴 dice cuánto se compró a cada tasa, por proveedor y en total (hz:45f9fb9c:D1)', () => {
    const bases = { base16Cents: 0, base8Cents: 100000, base0Cents: 50000, exentoCents: 0 }
    conDiot([{ ...fila, ...bases }], { ivaAcreditableCents: 8000, ...bases, base16Cents: 200000 })
    const partes = 'cashBasisVat.diotCompra.8 $1,000.00 · cashBasisVat.diotCompra.0 $500.00'
    expect(screen.getByRole('row', { name: /Café del Centro/ })).toHaveTextContent(partes)
    expect(screen.getByText(`cashBasisVat.diotCompra.16 $2,000.00 · ${partes}`)).toBeInTheDocument()
  })

  it('🔴 si un comprobante no dice sus tasas, avisa que ese importe es calculado', () => {
    conDiot([fila], { ivaAcreditableCents: 16000, comprobantesSinTasa: 1 })
    expect(screen.getByText('cashBasisVat.diotSinTasa 1')).toBeInTheDocument()
  })

  it.each([
    ['no hay nada que no se acredite', { ivaNoAcreditableCents: 0 }],
    ['el SERVIDOR todavía no manda el dato', {}],
  ])('la tarjeta queda como siempre si %s', (_caso, extra) => {
    conDiot([{ ...fila, ...extra }], { ivaAcreditableCents: 16000, ...extra })
    expect(screen.getByText('Café del Centro SA')).toBeInTheDocument()
    expect(screen.queryByText('cashBasisVat.diotIvaNoAcred')).not.toBeInTheDocument()
    expect(screen.queryByText('cashBasisVat.diotTotalNoAcred')).not.toBeInTheDocument()
    expect(screen.queryByText(/diotSinTasa/)).not.toBeInTheDocument()
  })
})

it.each([
  ['el IVA', ivaCashflowKeys.byPeriod('v1', '2026-12')],
  ['la DIOT', expenseKeys.diot('v1', '2026-12')],
])('🔴 si se guardó algo y %s todavía es lo de antes, dice «Actualizando…»', async (_cual, queryKey) => {
  vi.mocked(useIvaCashflow).mockReturnValue({ data: { needsFiscalSetup: false, ivaTrasladadoPorTasaCents: {} } } as never)
  vi.mocked(useDiot).mockReturnValue({ data: undefined } as never)
  cliente.setQueryData(queryKey, {})
  const soltar = new QueryObserver(cliente, { queryKey, queryFn: () => new Promise(() => {}), staleTime: Infinity }).subscribe(() => {})
  pantalla()
  expect(screen.queryByText('updating')).not.toBeInTheDocument()
  act(() => void cliente.invalidateQueries({ queryKey }))
  expect(await screen.findByText('updating', {}, { timeout: 2000 })).toBeInTheDocument()
  soltar()
})
