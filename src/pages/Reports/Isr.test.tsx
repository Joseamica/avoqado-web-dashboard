import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { useIsrProvisional } from '@/hooks/useIsr'
import { isrKeys, type IsrProvisionalResponse } from '@/services/fiscal/isr.service'
import Isr from './Isr'
import en from '@/locales/en/reports.json'
import es from '@/locales/es/reports.json'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key} ${Object.values(opts).join(' ')}` : key),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { timezone: 'America/Mexico_City' } }),
}))
// La tarjeta del coeficiente (D18b), sin red ni QueryClient. Estado compartido (no vi.fn: `mockReset: true` los vacía) para que una
// prueba cambie lo que llega del servidor o el permiso de quien la ve.
const COEF_VACIO = {
  needsFiscalSetup: false,
  personaMoral: true,
  rfc: 'EKU9003173C9',
  period: '2026-01',
  coeficiente: null as number | null,
  desde: null as string | null,
  ptuPagadaCents: 0,
  capturadoEnEsteMes: false,
  rfcEnVariasOrganizaciones: false,
}
const estado = vi.hoisted(() => ({
  puedeAdministrar: true,
  coef: null as unknown,
  guardados: [] as unknown[],
  // Las opciones del último envío: la prueba decide cuándo «contesta» el servidor (onSettled).
  enVuelo: undefined as { onSettled?: () => void } | undefined,
  // Un guardado del coeficiente que mandó OTRA tarjeta (otro mes, ya desmontada) y sigue sin respuesta.
  guardandoEnOtra: false,
}))
vi.mock('@/hooks/useIsr', () => ({
  useIsrProvisional: vi.fn(),
  useProfitCoefficient: () => ({ data: estado.coef }),
  useSetProfitCoefficient: () => ({
    mutate: (x: unknown, o?: { onSettled?: () => void }) => {
      estado.guardados.push(x)
      estado.enVuelo = o
    },
    isPending: false,
  }),
  useGuardandoCoeficiente: () => estado.guardandoEnOtra,
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => estado.puedeAdministrar }) }))
// El candado del plan (la pantalla y su FeatureGate) y su precio suelto: con acceso, sin red ni proveedor. Funciones normales,
// no vi.fn: `mockReset: true` vaciaría un vi.fn() del factory antes de cada prueba.
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true, requiredTier: 'premium', isLoading: false, isResolved: true }),
}))
// B4: el cartel del FeatureGate lee la oferta vigente (usePlanOffer); aquí hay acceso y no se pinta: se simula sin red ni QueryClient.
vi.mock('@/hooks/usePlanOffer', () => ({ usePlanOffer: () => ({ estado: 'cargando' }), useNombreDelPlan: () => 'Premium' }))
vi.mock('@/hooks/use-feature-price', () => ({ useFeaturePrice: () => ({ price: null, canSeePrices: false, canPurchase: false }) }))
// Las tarjetas de captura (retención y pérdidas) sólo se pintan con el reporte cargado: sin red ni QueryClient.
vi.mock('@/hooks/useSalesRetention', () => ({
  useSalesRetention: () => ({ data: undefined }),
  useSetSalesRetention: () => ({ mutate: () => {}, isPending: false }),
}))
vi.mock('@/hooks/useFiscalLoss', () => ({
  useFiscalLoss: () => ({ data: undefined }),
  useSetFiscalLoss: () => ({ mutate: () => {}, isPending: false }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))

const cliente = new QueryClient()
const pantalla = () =>
  render(
    <MemoryRouter>
      <Isr />
    </MemoryRouter>,
    { wrapper: ({ children }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider> },
  )

describe('Isr · los dos errores del reporte (fallo 2 de la ronda 7; Codex r6 R6-2)', () => {
  // Con llaves: un `beforeEach` que DEVUELVE una función hace que Vitest la llame como limpieza tras cada prueba; sin ellas
  // devolvería el doble y, en el hook, su promesa rechazada tumbaba la prueba después de pasar.
  beforeEach(() => {
    vi.mocked(useIsrProvisional).mockReset()
  })

  it('🔴 REPORT_TOO_LARGE: el texto mensual (el mismo que el IVA), no «elige un rango más corto»', () => {
    vi.mocked(useIsrProvisional).mockReturnValue({
      isLoading: false,
      isError: true,
      error: { response: { data: { code: 'REPORT_TOO_LARGE', message: 'El periodo tiene más de 300,000 ventas…' } } },
      data: undefined,
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(screen.getByText('accountingError.mesNoCalculado')).toBeInTheDocument()
  })

  it('control · otro error: el genérico', () => {
    vi.mocked(useIsrProvisional).mockReturnValue({
      isLoading: false,
      isError: true,
      error: new Error('Network Error'),
      data: undefined,
      refetch: vi.fn(),
    } as never)
    pantalla()
    expect(screen.getByText('accountingError.body')).toBeInTheDocument()
  })

  it('🔴 M-B (revisión final) · REPORT_TOO_LARGE por una VENTA: el mensaje del servidor, que nombra el folio; no «vuelve a intentarlo»', () => {
    vi.mocked(useIsrProvisional).mockReturnValue({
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
    vi.mocked(useIsrProvisional).mockReturnValue({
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

describe('Isr · aviso de tarjetas de regalo (ruling B4, nota 4 del coordinador)', () => {
  const REPORTE: IsrProvisionalResponse = {
    needsFiscalSetup: false, organizationId: 'org1', rfc: 'TESC900101AAA', period: '2026-10', regime: 'RESICO', venueIds: ['v1'],
    ingresosMesCents: 4500000, ingresosAcumCents: 27000000, deduccionesAcumCents: 0, costoVentasAcumCents: 0, deduccionInversionesAcumCents: 0,
    perdidasFiscalesAplicadaCents: 0, utilidadFiscalCents: 0, tasaResico: 0.011, isrCausadoCents: 49500, pagosProvisionalesPreviosCents: 0,
    retencionesIsrCents: 0, isrAPagarCents: 49500, excedeTopeResico: false, zeroActivity: false, computedAt16Percent: true,
    rfcSpansMultipleOrgs: false, isEstimate: true,
  }
  const AVISO =
    'El ISR estimado no incluye $1,500.00 de tarjetas de regalo cobradas en el mes y sí incluye $300.00 pagado con saldo de tarjetas; tu contador debe ajustarlo con el reporte de tarjetas.'
  const conReporte = (data: IsrProvisionalResponse) =>
    vi.mocked(useIsrProvisional).mockReturnValue({ isLoading: false, isError: false, error: null, data, refetch: vi.fn() } as never)

  beforeEach(() => {
    vi.mocked(useIsrProvisional).mockReset()
  })

  it('con `avisoTarjetasDeRegalo` se ve el texto del server, como aviso informativo (no de error)', () => {
    conReporte({ ...REPORTE, avisoTarjetasDeRegalo: AVISO })
    pantalla()
    const aviso = screen.getByText(AVISO)
    expect(aviso.closest('[data-tour="isr-gift-cards-notice"]')).not.toBeNull()
    expect(aviso.closest('[role="alert"]')).toBeNull()
  })

  it('control · sin el campo no aparece nada nuevo', () => {
    conReporte(REPORTE)
    const { container } = pantalla()
    expect(container.querySelector('[data-tour="isr-gift-cards-notice"]')).toBeNull()
    expect(screen.queryByText(/tarjetas de regalo/i)).not.toBeInTheDocument()
  })
})

// Task 5 (Codex r1 #4): con el panel en inglés el aviso se arma con las cifras de la respuesta y las llaves locales de `reports`.
// `react-i18next` está simulado (devuelve «llave valores»); el idioma lo da i18next. El texto real en inglés: avisoTarjetasIsr.test.ts.
describe('Isr · aviso de tarjetas de regalo con el panel en inglés', () => {
  const REPORTE_EN: IsrProvisionalResponse = {
    needsFiscalSetup: false, organizationId: 'org1', rfc: 'TESC900101AAA', period: '2026-10', regime: 'RESICO', venueIds: ['v1'],
    ingresosMesCents: 4500000, ingresosAcumCents: 27000000, deduccionesAcumCents: 0, costoVentasAcumCents: 0, deduccionInversionesAcumCents: 0,
    perdidasFiscalesAplicadaCents: 0, utilidadFiscalCents: 0, tasaResico: 0.011, isrCausadoCents: 49500, pagosProvisionalesPreviosCents: 0,
    retencionesIsrCents: 0, isrAPagarCents: 49500, excedeTopeResico: false, zeroActivity: false, computedAt16Percent: true,
    rfcSpansMultipleOrgs: false, isEstimate: true,
    tarjetasCobradasNoIncluidasCents: 150000, pagadoConSaldoIncluidoCents: 30000,
    avisoTarjetasDeRegalo: 'El ISR estimado no incluye $1,500.00 de tarjetas de regalo cobradas en el periodo y sí incluye $300.00 pagado con saldo de tarjetas; tu contador debe ajustarlo con el reporte de tarjetas.',
  }
  beforeAll(async () => {
    await i18next.init({ lng: 'en', fallbackLng: 'en', resources: {} })
  })
  beforeEach(() => {
    vi.mocked(useIsrProvisional).mockReset()
  })
  afterAll(async () => {
    await i18next.changeLanguage('es')
  })

  it('en inglés, el aviso de tarjetas del ISR usa su llave local con las cifras, no el texto del server', () => {
    vi.mocked(useIsrProvisional).mockReturnValue({ isLoading: false, isError: false, error: null, data: REPORTE_EN, refetch: vi.fn() } as never)
    const { container } = pantalla()
    const caja = container.querySelector('[data-tour="isr-gift-cards-notice"]')
    expect(caja).not.toBeNull()
    expect(caja?.textContent).toMatch(/isr\.giftCardsNotice\.main/)
    expect(caja?.textContent).toContain('$1,500.00')
    expect(caja?.textContent).toContain('$300.00')
    expect(screen.queryByText(REPORTE_EN.avisoTarjetasDeRegalo as string)).not.toBeInTheDocument()
    expect(caja?.closest('[role="alert"]')).toBeNull()
  })

  it('en inglés y sin `avisoTarjetasDeRegalo` no aparece nada', () => {
    vi.mocked(useIsrProvisional).mockReturnValue({
      isLoading: false, isError: false, error: null, data: { ...REPORTE_EN, avisoTarjetasDeRegalo: undefined }, refetch: vi.fn(),
    } as never)
    const { container } = pantalla()
    expect(container.querySelector('[data-tour="isr-gift-cards-notice"]')).toBeNull()
  })
})

// hz:7dc9092c:D18 (D18b): la sociedad (RFC de 12) en régimen general va por coeficiente de utilidad.
describe('Isr · sociedad en régimen general (D18b)', () => {
  const SOCIEDAD: IsrProvisionalResponse = {
    needsFiscalSetup: false,
    organizationId: 'org1',
    rfc: 'EKU9003173C9',
    period: '2026-07',
    regime: 'GENERAL',
    venueIds: ['v1'],
    ingresosMesCents: 10_000_000,
    ingresosAcumCents: 70_000_000,
    deduccionesAcumCents: 0,
    costoVentasAcumCents: 0,
    deduccionInversionesAcumCents: 0,
    perdidasFiscalesAplicadaCents: 0,
    utilidadFiscalCents: 8_638_000,
    tasaResico: null,
    isrCausadoCents: 2_591_400,
    pagosProvisionalesPreviosCents: 2_221_200,
    retencionesIsrCents: 0,
    isrAPagarCents: 370_200,
    excedeTopeResico: false,
    zeroActivity: false,
    computedAt16Percent: false,
    rfcSpansMultipleOrgs: false,
    isEstimate: true,
    personaMoral: true,
    coeficienteDeUtilidad: 0.1234,
    coeficienteDesde: '2026-01',
    ptuPagadaCents: 0,
    ptuAplicadaCents: 0,
  }
  const conRespuesta = (r: object) => vi.mocked(useIsrProvisional).mockReturnValue({ isLoading: false, refetch: vi.fn(), ...r } as never)
  const aGeneral = () => fireEvent.click(screen.getByRole('button', { name: 'isr.regime.GENERAL' }))

  beforeEach(() => {
    vi.mocked(useIsrProvisional).mockReset()
    estado.puedeAdministrar = true
    estado.coef = COEF_VACIO
    estado.guardados = []
    estado.guardandoEnOtra = false
    estado.enVuelo = undefined
  })

  const guardar = () => fireEvent.click(screen.getByRole('button', { name: /isr\.coeficiente\.save/ }))
  const redibujar = (vista: ReturnType<typeof pantalla>) =>
    vista.rerender(
      <MemoryRouter>
        <Isr />
      </MemoryRouter>,
    )

  it('🔴 cambia sólo el coeficiente: la PTU que otro guardó mientras tanto llega y no se borra al guardar (Codex código r2 #2)', () => {
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1, desde: '2026-01' }
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    const vista = pantalla()
    aGeneral()
    fireEvent.change(screen.getByLabelText('isr.coeficiente.coefLabel'), { target: { value: '0.15' } })
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1, desde: '2026-01', ptuPagadaCents: 800_000 }
    redibujar(vista)
    expect((screen.getByLabelText('isr.coeficiente.ptuLabel') as HTMLInputElement).value).toBe('8000')
    guardar()
    expect(estado.guardados).toEqual([{ period: expect.any(String), coeficiente: 0.15 }]) // sin PTU: el SERVIDOR conserva la vigente
  })

  it('🔴 cambiar de mes y regresar deja UNA tarjeta de retención, y es la del mes que se ve (hz:45f9fb9c:D2, Codex r10 #1)', () => {
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {})
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    const mes = screen.getByLabelText('trialBalance.period')
    for (const value of ['2026-12', '2026-11', '2026-12']) fireEvent.change(mes, { target: { value } })
    expect(screen.getAllByText('isr.retencion.title')).toHaveLength(1)
    expect(screen.getAllByText('isr.coeficiente.title')).toHaveLength(1)
    expect(consola.mock.calls.filter(([m]) => /same key/.test(String(m)))).toEqual([])
    consola.mockRestore()
  })

  it('🔴 doble clic en «Guardar»: sale UN solo envío aunque `isPending` llegue tarde (full-testing D18b, F2)', () => {
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    fireEvent.change(screen.getByLabelText('isr.coeficiente.coefLabel'), { target: { value: '0.15' } })
    guardar()
    guardar() // el segundo clic llega antes de que el botón se apague
    expect(estado.guardados).toHaveLength(1)
    act(() => estado.enVuelo?.onSettled?.()) // contestó el servidor: se puede volver a guardar
    guardar()
    expect(estado.guardados).toHaveLength(2)
  })

  it('🔴 cambiar de mes y volver mientras sigue el primer envío: no sale otro que lo pise (Codex código r3 #2)', () => {
    estado.guardandoEnOtra = true // el «Guardar desde enero» de la tarjeta anterior sigue en vuelo
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    fireEvent.change(screen.getByLabelText('isr.coeficiente.coefLabel'), { target: { value: '0.2' } })
    fireEvent.click(screen.getByRole('button', { name: /isr\.coeficiente\.sav/ })) // «Guardar…» o «Guardando…»
    expect(estado.guardados).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'isr.coeficiente.saving' })).toBeDisabled()
  })

  it('🔴 PTU con signo o con más de 2 decimales: no se manda redondeada; se dice y «Guardar» se apaga (Codex código r2 #10)', () => {
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1, desde: '2026-01', ptuPagadaCents: 500_000 }
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    fireEvent.change(screen.getByLabelText('isr.coeficiente.ptuLabel'), { target: { value: '-0.004' } })
    expect(screen.getByText('isr.coeficiente.ptuInvalida')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /isr\.coeficiente\.save/ })).toBeDisabled()
  })

  it('RFC en varias organizaciones (aparece entre la carga y el guardado): «Guardar» apagado (Codex código r2 #6)', () => {
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1, desde: '2026-01', rfcEnVariasOrganizaciones: true }
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    expect(screen.getByRole('button', { name: /isr\.coeficiente\.save/ })).toBeDisabled()
  })

  it('🔴 la sociedad enseña la retención ACUMULADA que se acredita, aunque este mes no le retuvieran (Codex código r2 #8)', () => {
    conRespuesta({ isError: false, error: null, data: { ...SOCIEDAD, retencionesIsrCents: 0, retencionesIsrAcumCents: 200_000 } })
    pantalla()
    aGeneral()
    expect(screen.getByText('isr.retencionesIsr')).toBeInTheDocument()
    expect(screen.getByText('isr.retencionesIsrSociedadHint')).toBeInTheDocument()
  })

  it('🔴 mes sin ventas con ISR causado de meses anteriores y $0 a pagar: tampoco dice «no se causa ISR» (Codex código r2 #9)', () => {
    conRespuesta({ isError: false, error: null, data: { ...SOCIEDAD, ingresosMesCents: 0, zeroActivity: true, isrAPagarCents: 0 } })
    pantalla()
    aGeneral()
    expect(screen.queryByText('isr.zeroBody')).not.toBeInTheDocument()
  })

  it('🔴 el GERENTE (sin accounting:manage) ve el coeficiente pero no lo puede cambiar: campos apagados y sin «Guardar» (Codex código r1 #7)', () => {
    estado.puedeAdministrar = false
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1234, desde: '2026-01' }
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    pantalla()
    aGeneral()
    expect(screen.getByLabelText('isr.coeficiente.coefLabel')).toBeDisabled()
    expect(screen.getByLabelText('isr.coeficiente.ptuLabel')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /isr\.coeficiente\.save/ })).not.toBeInTheDocument()
    expect(screen.getByText('isr.coeficiente.soloLectura')).toBeInTheDocument()
  })

  it('🔴 lo que la contadora está escribiendo no se pisa si el coeficiente se recarga (Codex código r1 #8)', () => {
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.1, desde: '2026-01' }
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    const vista = pantalla()
    aGeneral()
    const campo = screen.getByLabelText('isr.coeficiente.coefLabel') as HTMLInputElement
    expect(campo.value).toBe('0.1')
    fireEvent.change(campo, { target: { value: '0.15' } })
    // Otro contador guardó 0.2 desde julio y llega la recarga.
    estado.coef = { ...COEF_VACIO, period: '2026-07', coeficiente: 0.2, desde: '2026-07', capturadoEnEsteMes: true }
    vista.rerender(
      <MemoryRouter>
        <Isr />
      </MemoryRouter>,
    )
    expect((screen.getByLabelText('isr.coeficiente.coefLabel') as HTMLInputElement).value).toBe('0.15')
  })

  it('🔴 mes sin ventas pero con ISR a pagar (el coeficiente subió): no dice «no se causa ISR» (Codex código r1 #12)', () => {
    conRespuesta({ isError: false, error: null, data: { ...SOCIEDAD, ingresosMesCents: 0, zeroActivity: true } })
    pantalla()
    aGeneral()
    expect(screen.queryByText('isr.zeroBody')).not.toBeInTheDocument()
  })

  it('control · mes sin ventas y sin ISR causado: el aviso de siempre', () => {
    conRespuesta({
      isError: false,
      error: null,
      data: { ...SOCIEDAD, ingresosMesCents: 0, zeroActivity: true, isrCausadoCents: 0, pagosProvisionalesPreviosCents: 0, isrAPagarCents: 0 },
    })
    pantalla()
    aGeneral()
    expect(screen.getByText('isr.zeroBody')).toBeInTheDocument()
  })

  it('🔴 enseña el coeficiente que usó, sin los renglones de deducciones de la persona física, y la tarjeta para capturarlo', () => {
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    const { container } = pantalla()
    aGeneral()
    expect(screen.getByText('isr.coeficienteRow')).toBeInTheDocument()
    expect(screen.getByText('0.1234')).toBeInTheDocument()
    expect(screen.getByText('isr.isrCausadoSociedad')).toBeInTheDocument()
    expect(screen.getByText('isr.pagosPreviosSociedad')).toBeInTheDocument()
    expect(screen.getByText('isr.pagosPreviosSociedadHint')).toBeInTheDocument()
    expect(screen.queryByText('isr.pagosPrevios')).not.toBeInTheDocument()
    expect(screen.queryByText('isr.deduccionesAcum')).not.toBeInTheDocument()
    expect(screen.queryByText('isr.costoVentasAcum')).not.toBeInTheDocument()
    expect(container.querySelector('[data-tour="isr-coeficiente"]')).not.toBeNull()
  })

  it('🔴 los pagos previos de la sociedad dicen «estimado» en el renglón, en español y en inglés (decisión A del founder, 5-dic)', () => {
    expect(es.isr.pagosPreviosSociedad).toMatch(/\(estimado\)$/)
    expect(en.isr.pagosPreviosSociedad).toMatch(/\(estimate\)$/)
    expect(es.isr.pagosPreviosSociedadHint).toMatch(/^Estimado:/)
  })

  it('coeficiente 0: lo dice en llano («sin pago provisional»)', () => {
    conRespuesta({
      isError: false,
      error: null,
      data: { ...SOCIEDAD, coeficienteDeUtilidad: 0, utilidadFiscalCents: 0, isrCausadoCents: 0, isrAPagarCents: 0 },
    })
    pantalla()
    aGeneral()
    expect(screen.getByText('isr.coeficienteCero')).toBeInTheDocument()
  })

  it('🔴 sin el coeficiente de enero: el aviso y la tarjeta de enero, sin NINGÚN importe aunque haya un reporte viejo en caché', () => {
    conRespuesta({
      isError: true,
      error: {
        response: { status: 409, data: { code: 'FALTA_COEFICIENTE_DE_UTILIDAD', message: 'Falta…', details: { periodo: '2026-01' } } },
      },
      data: SOCIEDAD, // lo que quedó de antes: no se enseña
    })
    const { container } = pantalla()
    aGeneral()
    expect(screen.getByText('isr.faltaCoeficiente.title')).toBeInTheDocument()
    expect(container.querySelector('[data-tour="isr-coeficiente"]')).not.toBeNull()
    expect(screen.queryByText('isr.isrAPagar')).not.toBeInTheDocument()
    expect(screen.queryByText('$3,702.00')).not.toBeInTheDocument()
    expect(screen.queryByText('accountingError.body')).not.toBeInTheDocument()
  })

  it('RFC en varias organizaciones: su aviso, sin importes ni la tarjeta', () => {
    conRespuesta({
      isError: true,
      error: { response: { status: 409, data: { code: 'RFC_EN_VARIAS_ORGANIZACIONES', message: 'Este RFC…' } } },
      data: undefined,
    })
    const { container } = pantalla()
    expect(screen.getByText('isr.rfcVariasOrgs.title')).toBeInTheDocument()
    expect(container.querySelector('[data-tour="isr-coeficiente"]')).toBeNull()
    expect(screen.queryByText('isr.isrAPagar')).not.toBeInTheDocument()
  })

  it('control · persona física en régimen general: sus renglones de siempre, sin coeficiente', () => {
    conRespuesta({
      isError: false,
      error: null,
      data: { ...SOCIEDAD, rfc: 'CACX7605101P8', personaMoral: false, coeficienteDeUtilidad: null, coeficienteDesde: null },
    })
    const { container } = pantalla()
    aGeneral()
    expect(screen.getByText('isr.deduccionesAcum')).toBeInTheDocument()
    expect(screen.queryByText('isr.coeficienteRow')).not.toBeInTheDocument()
    expect(container.querySelector('[data-tour="isr-coeficiente"]')).toBeNull()
  })

  it('🔴 persona física: sin el renglón «Costo de ventas», que el servidor manda siempre en 0 desde D18 (revisión de apps viejas, 5-dic)', () => {
    conRespuesta({
      isError: false,
      error: null,
      data: { ...SOCIEDAD, rfc: 'CACX7605101P8', personaMoral: false, coeficienteDeUtilidad: null, coeficienteDesde: null },
    })
    pantalla()
    aGeneral()
    expect(screen.getByText('isr.deduccionesAcum')).toBeInTheDocument()
    expect(screen.queryByText('isr.costoVentasAcum')).not.toBeInTheDocument()
    expect(screen.queryByText('isr.costoVentasHint')).not.toBeInTheDocument()
  })

  it('🔴 si se guardó una retención y el ISR todavía es el de antes, dice «Actualizando…»', async () => {
    conRespuesta({ isError: false, error: null, data: SOCIEDAD })
    const queryKey = isrKeys.byPeriod('v1', '2026-12', 'RESICO')
    cliente.setQueryData(queryKey, {})
    const soltar = new QueryObserver(cliente, { queryKey, queryFn: () => new Promise(() => {}), staleTime: Infinity }).subscribe(() => {})
    pantalla()
    expect(screen.queryByText('updating')).not.toBeInTheDocument()
    act(() => void cliente.invalidateQueries({ queryKey }))
    expect(await screen.findByText('updating', {}, { timeout: 2000 })).toBeInTheDocument()
    soltar()
  })
})
