// Planes libres D3b (T3): quitar la tarjeta y «Paga 12 meses» (APUNTE) mandan lo que vio la dueña, una vez por toque; un 409 o
// «quitada: false» se dicen y no cierran.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDowngradePreview } from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'
import { planesLibres } from '@/services/planesLibres.service'
import { type CambioDeLaTarjeta, CambioDeLaTarjetaDialog } from '../CambioDeLaTarjeta'

const idioma = vi.hoisted(() => ({ valor: 'es' as 'es' | 'en' }))
vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const { default: en } = await import('@/locales/en/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], idioma.valor === 'en' ? en : es)
  return {
    useTranslation: () => ({
      i18n: { language: idioma.valor },
      t: (key: string, params: Record<string, unknown> = {}) =>
        String(lookup(key) ?? lookup(`${key}_${params.count === 1 ? 'one' : 'other'}`) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) =>
          String(params[name]),
        ),
    }),
  }
})
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
vi.mock('@/services/planesLibres.service', () => ({ planesLibres: { quitarTarjeta: vi.fn(), cambiarIntervalo: vi.fn() } }))
vi.mock('@/services/features.service', () => ({ getDowngradePreview: vi.fn() }))
vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { contracts: vi.fn() } }))
vi.mock('@/components/billing/DowngradeReconcileDialog', () => ({
  DowngradeReconcileDialog: ({
    onConfirm,
    onSkip,
    textos,
  }: {
    onConfirm: (keep: string[]) => void
    onSkip?: () => void
    textos?: { titulo: string; cuerpo: string }
  }) => (
    <div>
      <p>quién se queda</p>
      <p>{textos?.titulo}</p>
      <p>{textos?.cuerpo}</p>
      <button onClick={() => onConfirm(['sv-owner', 'sv-1'])}>quedarse con dos</button>
      <button onClick={onSkip}>sin elegir</button>
    </div>
  ),
}))
const LIBRE = { required: false, cap: 2, currentActive: 2, keepMax: 2, staff: [] }

const QUITAR: CambioDeLaTarjeta = {
  tipo: 'QUITAR',
  obligacionId: 'ap1',
  revision: 3,
  planName: 'Básico',
  ultimos4: '4242',
  sigueHasta: '2027-01-15T06:00:00.000Z',
  enLaGracia: false,
  pasaAGratis: true,
  gratis: 'Gratis',
}
const ANUAL: CambioDeLaTarjeta = {
  tipo: 'ANUAL',
  apunteId: 'ap1',
  revision: 3,
  planName: 'Básico',
  importeCents: 578840,
  desde: '2027-01-15T06:00:00.000Z',
}

const contratos = (...items: object[]) =>
  vi.mocked(hybridBilling.contracts).mockResolvedValue({ items, total: items.length, page: 1, pageSize: 10 } as never)

function abrir(cambio: CambioDeLaTarjeta, onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <CambioDeLaTarjetaDialog venueId="venue" cambio={cambio} onClose={onClose} />
    </QueryClientProvider>,
  )
  return onClose
}

describe('CambioDeLaTarjetaDialog (D3b)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    idioma.valor = 'es'
    vi.mocked(planesLibres.quitarTarjeta).mockResolvedValue({ mensaje: 'Quitamos tu tarjeta', quitada: true })
    vi.mocked(planesLibres.cambiarIntervalo).mockResolvedValue({ mensaje: 'Pasaste a 12 meses' })
    vi.mocked(getDowngradePreview).mockResolvedValue(LIBRE as never)
    contratos()
  })

  // La suelta tiene su propio cobro: quitar la tarjeta del plan no lo detiene, y nadie se lo decía (hz:e5b93316:D6, W3).
  describe('la función comprada aparte que se sigue cobrando', () => {
    // El nombre del contrato lo manda el SERVIDOR en español: aquí nunca se usa.
    const suelta = (codes: string[], extra: object = {}) => ({
      id: codes.join(),
      name: 'Nombre del contrato',
      kind: 'FEATURES',
      featureCodes: codes,
      paidThrough: '2027-01-24T06:00:00.000Z',
      definition: { kind: 'FEATURES', featureCodes: ['X'], terms: { price: 100, renewal: { kind: 'SAME_PRICE' } } },
      cancelAt: null,
      endedAt: null,
      ...extra,
    })
    const APARTE = /cobrando aparte/

    it.each([
      ['una', 'es', [suelta(['COMMISSIONS'])], 'Comisiones se sigue cobrando aparte; se cancela en «Tus contratos».'],
      [
        'dos',
        'es',
        [suelta(['CFDI']), suelta(['COMMISSIONS'])],
        'Facturación CFDI y Comisiones se siguen cobrando aparte; se cancelan en «Tus contratos».',
      ],
      [
        'una promoción de dos y otra repetida',
        'es',
        [suelta(['CFDI', 'COMMISSIONS']), suelta(['CFDI'])],
        'Facturación CFDI y Comisiones se siguen cobrando aparte; se cancelan en «Tus contratos».',
      ],
      [
        'dos en inglés',
        'en',
        [suelta(['CFDI']), suelta(['COMMISSIONS'])],
        'CFDI invoicing and Commissions are still charged separately; cancel them in «Your contracts».',
      ],
    ] as const)('con %s, la ventana lo dice', async (_, lengua, items, linea) => {
      idioma.valor = lengua
      contratos(...items)
      abrir(QUITAR)
      expect(await screen.findByText(linea)).toBeInTheDocument()
      expect(hybridBilling.contracts).toHaveBeenCalledWith('venue', 1)
    })

    it('una promoción que termina sola se cobra hasta entonces y «Tus contratos» la deja cancelar: también la dice', async () => {
      const def = suelta(['X']).definition
      contratos(suelta(['COMMISSIONS'], { definition: { ...def, terms: { price: 100, promotionCycles: 3, renewal: { kind: 'END' } } } }))
      abrir(QUITAR)
      expect(await screen.findByText(APARTE)).toHaveTextContent(/^Comisiones se sigue cobrando aparte;/)
    })

    // Codex b4 sueltas r1 #1: el SERVIDOR crea el contrato antes del pago; decirlo mandaba a cancelar algo que ahí no se cancela.
    it('no cuenta el plan, ni lo ya cancelado o terminado, ni lo que nunca se pagó', async () => {
      const def = suelta(['X']).definition
      contratos(
        suelta(['COMMISSIONS']),
        suelta(['A'], { kind: 'PLAN', definition: { ...def, kind: 'PLAN' } }),
        suelta(['B'], { definition: { ...def, basicPlan: true } }),
        suelta(['C'], { cancelAt: '2027-01-24T06:00:00.000Z' }),
        suelta(['D'], { endedAt: '2026-11-24T06:00:00.000Z' }),
        suelta(['CFDI'], { paidThrough: null }),
      )
      abrir(QUITAR)
      expect(await screen.findByText(APARTE)).toHaveTextContent(/^Comisiones se sigue cobrando aparte;/)
    })

    it('mientras no llegan, «Quitar tarjeta» espera', async () => {
      let responder: (value: unknown) => void = () => undefined
      vi.mocked(hybridBilling.contracts).mockReturnValue(new Promise(resolver => void (responder = resolver)) as never)
      abrir(QUITAR)
      await waitFor(() => expect(getDowngradePreview).toHaveBeenCalled())
      await act(async () => undefined)
      expect(screen.getByRole('button', { name: 'Quitar tarjeta' })).toBeDisabled()
      await act(async () => responder({ items: [suelta(['COMMISSIONS'])], total: 1, page: 1, pageSize: 10 }))
      expect(await screen.findByText(APARTE)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Quitar tarjeta' })).toBeEnabled()
    })

    it.each([
      ['es', 'Si compraste funciones aparte, se siguen cobrando: revísalas en «Tus contratos».'],
      ['en', 'If you bought features separately, they are still charged: check them in «Your contracts».'],
    ] as const)(
      'si no se pudieron leer (%s), no afirma nada y se puede quitar igual; «Paga 12 meses» ni los lee',
      async (lengua, linea) => {
        idioma.valor = lengua
        vi.mocked(hybridBilling.contracts).mockRejectedValue(new Error('network'))
        abrir(QUITAR)
        expect(await screen.findByText(linea)).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: lengua === 'es' ? 'Quitar tarjeta' : 'Remove card' })).toBeEnabled())
        expect(screen.queryByText(APARTE)).toBeNull()
        vi.mocked(hybridBilling.contracts).mockClear()
        abrir(ANUAL)
        expect(hybridBilling.contracts).not.toHaveBeenCalled()
      },
    )
  })

  it('🔴 Codex d3b r3 #1: con más personas de las que caben en Gratis, primero «quién se queda» y la baja manda esa elección', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...LIBRE, required: true, currentActive: 5 } as never)
    abrir(QUITAR)
    await userEvent.click(await screen.findByRole('button', { name: 'quedarse con dos' }))
    expect(getDowngradePreview).toHaveBeenCalledWith('venue')
    const boton = await screen.findByRole('button', { name: 'Quitar tarjeta' })
    await userEvent.click(boton)
    expect(planesLibres.quitarTarjeta).toHaveBeenCalledWith('venue', {
      obligacionId: 'ap1',
      revision: 3,
      keepStaffVenueIds: ['sv-owner', 'sv-1'],
    })
  })

  it('Codex d3b r4 #3: «quién se queda» al quitar dice el plan gratis y que los demás paran al terminar el plan, con su fecha', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...LIBRE, required: true, currentActive: 5 } as never)
    abrir(QUITAR)
    expect(await screen.findByText('El plan Gratis permite 2 usuarios')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Tienes 5 activos. Elige quién se queda; los demás se desactivarán cuando termine tu plan, el 2027-01-15 (no se borran: las activas de nuevo en RH › Personas si vuelves a un plan con más usuarios).',
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ['', true],
    [' (con otro acceso encima pregunta lo mismo)', false],
  ])('Codex d3b r5 #1: en la gracia, «quién se queda» no da la fecha del cobro que falló%s', async (_caso, pasaAGratis) => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...LIBRE, required: true, currentActive: 5 } as never)
    abrir({ ...QUITAR, enLaGracia: true, pasaAGratis })
    expect(await screen.findByText('El plan Gratis permite 2 usuarios')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Tienes 5 activos. Elige quién se queda; los demás se desactivarán cuando termine tu plan (no se borran: las activas de nuevo en RH › Personas si vuelves a un plan con más usuarios).',
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ['es', 'Ya no se cobrará Básico automáticamente.'],
    ['en', 'Básico will no longer be charged automatically.'],
  ] as const)('sin `sigueHasta` (%s) no dice hasta cuándo sigue con el plan', (lengua, texto) => {
    idioma.valor = lengua
    abrir({ ...QUITAR, sigueHasta: null })
    expect(screen.getByText(texto)).toBeInTheDocument()
    expect(screen.queryByText(/Sigues con|You keep/)).toBeNull()
  })

  it('sin `sigueHasta`, «quién se queda» no inventa fecha', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...LIBRE, required: true, currentActive: 5 } as never)
    abrir({ ...QUITAR, sigueHasta: null })
    expect(
      await screen.findByText(
        'Tienes 5 activos. Elige quién se queda; los demás se desactivarán cuando termine tu plan (no se borran: las activas de nuevo en RH › Personas si vuelves a un plan con más usuarios).',
      ),
    ).toBeInTheDocument()
  })

  it('🔴 Codex d3b r4 #1: si no se pudo saber quién se queda, no se quita: lo dice con «Reintentar»', async () => {
    vi.mocked(getDowngradePreview)
      .mockRejectedValueOnce({ message: 'Network Error' })
      .mockResolvedValue({ ...LIBRE, required: true, currentActive: 5 } as never)
    abrir(QUITAR)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quitar tarjeta' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('button', { name: 'quedarse con dos' })).toBeInTheDocument()
    expect(planesLibres.quitarTarjeta).not.toHaveBeenCalled()
  })

  it('«Paga 12 meses» no pregunta quién se queda', async () => {
    abrir(ANUAL)
    await screen.findByRole('button', { name: 'Cambiar a 12 meses' })
    expect(getDowngradePreview).not.toHaveBeenCalled()
  })

  it('quitar dice qué pasa, manda la obligación y la revisión, y un doble toque es una sola baja', async () => {
    let soltar!: (v: { mensaje: string; quitada: boolean }) => void
    vi.mocked(planesLibres.quitarTarjeta).mockImplementation(() => new Promise(resolve => (soltar = resolve)))
    const onClose = abrir(QUITAR)
    expect(screen.getByText('Quitar la tarjeta ••4242')).toBeInTheDocument()
    expect(screen.getByText('Ya no se cobrará Básico el 2027-01-15. Sigues con Básico hasta entonces.')).toBeInTheDocument()
    const boton = screen.getByRole('button', { name: 'Quitar tarjeta' })
    // Hasta saber si hay que elegir quién se queda, no se puede quitar.
    await waitFor(() => expect(boton).toBeEnabled())
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(planesLibres.quitarTarjeta).toHaveBeenCalledTimes(1)
    expect(planesLibres.quitarTarjeta).toHaveBeenCalledWith('venue', { obligacionId: 'ap1', revision: 3 })
    await act(async () => soltar({ mensaje: 'Quitamos tu tarjeta', quitada: true }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledWith({ title: 'Quitamos tu tarjeta' })
  })

  it('en la gracia dice que no se volverá a intentar, con el nombre del plan gratis', () => {
    abrir({ ...QUITAR, enLaGracia: true, gratis: 'Inicial' })
    expect(
      screen.getByText('Ya no volveremos a intentar el cobro de Básico. Si no lo pagas de otra forma, pasas a Inicial.'),
    ).toBeInTheDocument()
  })

  it('en la gracia, con otro acceso encima, no dice que pasa a Gratis ni da una fecha', () => {
    abrir({ ...QUITAR, enLaGracia: true, pasaAGratis: false })
    expect(screen.getByText('Ya no se cobrará Básico automáticamente.')).toBeInTheDocument()
  })

  it('«quitada: false» (ya se cobró) se dice y no cierra', async () => {
    vi.mocked(planesLibres.quitarTarjeta).mockResolvedValue({ mensaje: 'Ya se había cobrado: tu plan sigue', quitada: false })
    const onClose = abrir(QUITAR)
    await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya se había cobrado: tu plan sigue')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Quitar tarjeta' })).not.toBeInTheDocument()
  })

  it('un 409 (otra pestaña cambió algo) dice su texto y no se repite', async () => {
    vi.mocked(planesLibres.quitarTarjeta).mockRejectedValue({
      response: { status: 409, data: { code: 'CONFIRMACION_VIEJA', message: 'Tu plan cambió: revisa y vuelve a intentarlo' } },
    })
    abrir(QUITAR)
    await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu plan cambió: revisa y vuelve a intentarlo')
    expect(planesLibres.quitarTarjeta).toHaveBeenCalledTimes(1)
  })

  it('«Paga 12 meses» por APUNTE dice el importe anual y desde cuándo, y manda el apunte y su revisión', async () => {
    const onClose = abrir(ANUAL)
    expect(screen.getByText('Se cobrarán $5,788.40 cada año desde el 2027-01-15 por Básico, con tu tarjeta guardada.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar a 12 meses' }))
    expect(planesLibres.cambiarIntervalo).toHaveBeenCalledWith('venue', { intervalo: 'YEARLY', apunteId: 'ap1', revision: 3 })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledWith({ title: 'Pasaste a 12 meses' })
  })
})
