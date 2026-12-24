/**
 * hz:433063d4:D18 · El caso de la cuenta («Paquete sin respaldo») y el aviso de la terminal, arriba del folio del panel. La API va
 * simulada con el contrato del SERVIDOR (Tasks 18 y 21). Folio, nombres y montos de ejemplo, inventados.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ordersEs from '@/locales/es/orders.json'
import ordersEn from '@/locales/en/orders.json'
import commonEs from '@/locales/es/common.json'
import type { EstadoDelPaqueteEnElFolio, PaqueteDelFolio } from '@/services/creditPackFolio.service'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: api }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
const dia = (d: string | Date) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10)
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatTime: () => '12:41',
    formatDate: (d: string) => `el-${dia(d)}`,
    formatDateISO: (d: string | Date) => dia(d),
  }),
}))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { PackCaseBanner } from '../PackCaseBanner'

type Estado = EstadoDelPaqueteEnElFolio
const paquete = (p: Partial<PaqueteDelFolio> = {}): PaqueteDelFolio => ({
  orderItemId: 'oi-pack',
  name: 'Paquete 10 clases',
  totalCents: 100000,
  devueltoCents: 0,
  estado: 'ENTREGADO',
  devueltoFueraDespuesDelRetiroCents: 0,
  devolverMas: false,
  compra: {
    id: 'cpp-1',
    status: 'ACTIVE',
    clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 10, restantes: 7 }],
    ilimitado: false,
    vencido: false,
    movimientos: 3,
  },
  sugeridoCents: 70000,
  cobros: [],
  ...p,
})
const caso = (faltanteCents = 90000): NonNullable<Estado['caso']> => ({
  faltanteCents,
  conservadoVentaCents: 100000 - faltanteCents,
  pideCents: 100000,
  evidencia: [{ refundPaymentId: 'r-tpv', amountCents: 100000, at: '2026-12-14T18:41:00Z', terminal: 'Terminal 2', last4: '4242' }],
})
const estado = (e: Partial<Estado> = {}): Estado => ({
  puede: { devolver: true, retirar: true, absorber: true, quitarAviso: true },
  caso: caso(),
  avisos: [],
  devolucionesDelFolio: [],
  paquetes: [paquete()],
  ...e,
})
const rechazo = (status: number, data: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } })
const cuerpo = (n = 0) => api.post.mock.calls[n][1] as Record<string, unknown>

let cliente: QueryClient
function montar(...lecturas: Estado[]) {
  lecturas.slice(0, -1).forEach(e => api.get.mockResolvedValueOnce({ data: e }))
  api.get.mockResolvedValue({ data: lecturas[lecturas.length - 1] })
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <PackCaseBanner venueId="v1" orderId="o1" folio="W7K3P" />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

describe('PackCaseBanner · «Paquete sin respaldo»', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'es',
      resources: { es: { orders: ordersEs, common: commonEs }, en: { orders: ordersEn, common: commonEs } },
      interpolation: { escapeValue: false },
    })
  })
  afterEach(async () => {
    await i18next.changeLanguage('es')
  })
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    toast.mockReset()
  })

  const conEvidencia = (evidencia: NonNullable<Estado['caso']>['evidencia']) => estado({ caso: { ...caso(), evidencia } })
  const POR_FUERA = { refundPaymentId: 'r-out', amountCents: 40000, at: '2026-12-14T18:41:00Z', terminal: null, last4: null }

  it('evidencia registrada por fuera: «de la venta, registrados por fuera» con quién la anotó y la hora', async () => {
    montar(conEvidencia([{ ...POR_FUERA, origen: 'POR_FUERA', quien: 'Lupita' }]))
    expect(await screen.findByText('$400.00 de la venta, registrados por fuera · Lupita · 12:41')).toBeInTheDocument()
    expect(screen.queryByText(/de la venta, devueltos en la terminal/)).not.toBeInTheDocument()
  })

  it('evidencia registrada por fuera sin quién: sin el hueco', async () => {
    montar(conEvidencia([{ ...POR_FUERA, origen: 'POR_FUERA', quien: null }]))
    expect(await screen.findByText('$400.00 de la venta, registrados por fuera · 12:41')).toBeInTheDocument()
  })

  it('evidencia con origen TERMINAL, o sin origen (servidor anterior), se dice como siempre', async () => {
    montar(
      conEvidencia([
        { ...POR_FUERA, refundPaymentId: 'r-a', origen: 'TERMINAL', terminal: 'Terminal 2', last4: '4242' },
        { ...POR_FUERA, refundPaymentId: 'r-b', amountCents: 25000 },
      ]),
    )
    expect(
      await screen.findByText('$400.00 de la venta, devueltos en la terminal · 12:41 · Terminal 2 · tarjeta ···4242'),
    ).toBeInTheDocument()
    expect(screen.getByText('$250.00 de la venta, devueltos en la terminal · 12:41')).toBeInTheDocument()
  })

  it('en inglés: «of the sale, recorded elsewhere»', async () => {
    await i18next.changeLanguage('en')
    montar(conEvidencia([{ ...POR_FUERA, origen: 'POR_FUERA', quien: 'Lupita' }]))
    expect(await screen.findByText('$400.00 of the sale, recorded elsewhere · Lupita · 12:41')).toBeInTheDocument()
  })

  it('en inglés: «of the sale, refunded on the terminal»', async () => {
    await i18next.changeLanguage('en')
    montar(conEvidencia([{ ...POR_FUERA, origen: 'TERMINAL' }]))
    expect(await screen.findByText('$400.00 of the sale, refunded on the terminal · 12:41')).toBeInTheDocument()
  })

  it('PACK_RULE_BROKEN ya no culpa a la terminal (es y en)', () => {
    expect(ordersEs.pack.errors.codes.PACK_RULE_BROKEN).toBe('Ya salió dinero de este paquete: resuélvelo en el caso del folio.')
    expect(ordersEn.pack.errors.codes.PACK_RULE_BROKEN).toBe("Money has already left this pack: resolve it in the order's case.")
  })

  it('enseña el caso, la evidencia y «Retirar el paquete» por paquete', async () => {
    const otro = paquete({
      orderItemId: 'oi-b',
      name: 'Paquete B',
      compra: { ...paquete().compra!, clases: [{ productId: 'cls-yoga', nombre: 'Yoga', total: 5, restantes: 5 }] },
    })
    montar(estado({ paquetes: [paquete(), otro] }))
    expect(await screen.findByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
    expect(
      screen.getByText('Salió dinero de los paquetes: la cuenta conserva $100.00 y a los paquetes les quedan $1,000.00'),
    ).toBeInTheDocument()
    expect(screen.getByText('$1,000.00 de la venta, devueltos en la terminal · 12:41 · Terminal 2 · tarjeta ···4242')).toBeInTheDocument()
    expect(screen.getByText('Paquete 10 clases · le quedan 7 de 10')).toBeInTheDocument()
    expect(screen.getByText('Paquete B · le quedan 5 de 5')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Retirar el paquete' })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'El negocio absorbe $900.00' })).toBeInTheDocument()
  })

  it('sin caso ni avisos no pinta nada', async () => {
    montar(estado({ caso: null }))
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    expect(screen.queryByText(/Paquete sin respaldo/)).not.toBeInTheDocument()
  })

  it('«El negocio absorbe $900» pide confirmar «El paquete se queda con sus 7 clases» y manda el faltante que vio', async () => {
    api.post.mockResolvedValue({ data: {} })
    const user = montar(estado())
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    const confirmar = screen.getByRole('alertdialog')
    expect(within(confirmar).getByText('El paquete se queda con sus 7 clases')).toBeInTheDocument()
    await user.click(within(confirmar).getByRole('button', { name: 'El negocio absorbe $900.00' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.post.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/absorb')
    expect(cuerpo()).toMatchObject({ faltanteVistoCents: 90000 })
    expect(String(cuerpo().idempotencyKey)).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  it('sin puede.absorber → sin «El negocio absorbe»', async () => {
    montar(estado({ puede: { devolver: true, retirar: true, absorber: false, quitarAviso: true } }))
    expect(await screen.findByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /El negocio absorbe/ })).not.toBeInTheDocument()
  })

  it('PACK_CASE_CHANGED vuelve a pintar el faltante', async () => {
    api.post.mockRejectedValueOnce(rechazo(409, { code: 'PACK_CASE_CHANGED', message: 'El faltante cambió: revisa los números.' }))
    const user = montar(estado(), estado({ caso: caso(95000) }))
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'El negocio absorbe $900.00' }))
    expect(await screen.findByRole('button', { name: 'El negocio absorbe $950.00' })).toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'El faltante cambió: revisa los números.', variant: 'destructive' }),
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('«Retirar el paquete» desde el caso manda el faltante que vio; si el folio ya no tiene faltante, lo dice', async () => {
    api.post.mockResolvedValue({ data: { resultado: 'YA_TIENE_DINERO' } })
    const user = montar(estado())
    await user.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retirar el paquete' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.post.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/oi-pack/retire')
    expect(cuerpo()).toMatchObject({
      faltanteVistoCents: 90000,
      clasesVistas: [{ productId: 'cls-pilates', restantes: 7 }],
      movimientosVistos: 3,
    })
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Este folio ya no tiene faltante' })))
  })

  it('tras guardar desde el caso, «Retirar el paquete» y «El negocio absorbe» esperan la relectura con «Actualizando…»', async () => {
    let soltar: (v: { data: Estado }) => void = () => {}
    api.get.mockResolvedValueOnce({ data: estado() }).mockReturnValueOnce(new Promise(r => (soltar = r)))
    api.post.mockResolvedValue({ data: {} })
    const user = montar(estado())
    await user.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retirar el paquete' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Actualizando…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retirar el paquete' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'El negocio absorbe $900.00' })).toBeDisabled()
    await act(async () => soltar({ data: estado({ caso: caso(60000) }) }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'El negocio absorbe $600.00' })).toBeEnabled())
    expect(screen.getByRole('button', { name: 'Retirar el paquete' })).toBeEnabled()
  })

  describe('con la cuenta abierta se vuelve a leer sola cada 20 s', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('una devolución de la terminal abre «Paquete sin respaldo» sin recargar la página', async () => {
      api.get.mockResolvedValueOnce({ data: estado({ caso: null }) })
      montar(estado())
      await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1))
      expect(screen.queryByText('Paquete sin respaldo · folio W7K3P')).not.toBeInTheDocument()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(await screen.findByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
      expect(api.get).toHaveBeenCalledTimes(2)
    })

    it('una lectura de fondo que falla no esconde el caso ni apaga sus botones, y no pinta error', async () => {
      api.get.mockResolvedValueOnce({ data: estado() }).mockRejectedValueOnce(new Error('Network Error'))
      montar(estado())
      expect(await screen.findByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(screen.getByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Retirar el paquete' })).toBeEnabled()
      expect(screen.queryByText(/No se pudo cargar/)).not.toBeInTheDocument()
    })

    it('si la lectura trae devoluciones que la cuenta no tenía, la cuenta también se vuelve a leer', async () => {
      api.get.mockResolvedValueOnce({ data: estado() }).mockResolvedValueOnce({
        data: estado({
          devolucionesDelFolio: [{ refundPaymentId: 'r-new', amountCents: 5000, at: '2026-12-14T19:00:00Z', deLaPuerta: false }],
        }),
      })
      montar(estado())
      await screen.findByText('Paquete sin respaldo · folio W7K3P')
      const invalidar = vi.spyOn(cliente, 'invalidateQueries')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['order', 'v1', 'o1'] }))
    })
  })

  // r5a #4: si el caso cambia o se cierra con una confirmación abierta, ésta se cierra y se olvida; nunca reaparece sola ni manda lo viejo.
  it('«Retirar el paquete»: si el faltante cambia con la confirmación abierta, se cierra y no manda nada; al volver a tocarla trae el faltante de ahora', async () => {
    api.post.mockResolvedValue({ data: {} })
    const user = montar(estado(), estado({ caso: caso(95000) }))
    await user.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    expect(await screen.findByText('El negocio absorbe $950.00')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.post).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Retirar el paquete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retirar el paquete' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(cuerpo()).toMatchObject({ faltanteVistoCents: 95000 })
  })

  it('«El negocio absorbe»: si el caso se cierra con la confirmación abierta, se cierra; y no reaparece si el caso vuelve con el mismo faltante', async () => {
    const user = montar(estado(), estado({ caso: null }), estado())
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.queryByText(/Paquete sin respaldo/)).not.toBeInTheDocument()
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    expect(await screen.findByText('Paquete sin respaldo · folio W7K3P')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('con dos o más paquetes vivos el caso habla de los paquetes', async () => {
    const otro = paquete({ orderItemId: 'oi-b', name: 'Paquete B' })
    montar(estado({ paquetes: [paquete(), otro] }))
    expect(
      await screen.findByText('Salió dinero de los paquetes: la cuenta conserva $100.00 y a los paquetes les quedan $1,000.00'),
    ).toBeInTheDocument()
  })

  // Codex r6: la confirmación es del caso que se vio. Un caso que se cerró y se reabrió con el MISMO faltante es otro caso (otra evidencia).
  it('si el caso se reabre con el mismo faltante pero con otra devolución, la confirmación vieja se cierra', async () => {
    const otraEvidencia = estado({ caso: { ...caso(), evidencia: [{ ...caso().evidencia[0], refundPaymentId: 'r-nueva' }] } })
    const user = montar(estado(), otraEvidencia)
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.post).not.toHaveBeenCalled()
  })

  it('mientras su propia petición va en camino, la confirmación no se cierra aunque el caso cambie', async () => {
    let soltar: (v: { data: unknown }) => void = () => {}
    api.post.mockReturnValue(new Promise(r => (soltar = r)))
    const user = montar(estado(), estado({ caso: caso(95000) }))
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'El negocio absorbe $900.00' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await screen.findByText('El negocio absorbe $950.00')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await act(async () => soltar({ data: {} }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('si el caso desaparece mientras la petición de la confirmación va en camino, la confirmación no se desmonta', async () => {
    let soltar: (v: { data: unknown }) => void = () => {}
    api.post.mockReturnValue(new Promise(r => (soltar = r)))
    const user = montar(estado(), estado({ caso: null }))
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'El negocio absorbe $900.00' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    await cliente.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await waitFor(() => expect(screen.queryByText('Paquete sin respaldo · folio W7K3P')).not.toBeInTheDocument())
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await act(async () => soltar({ data: {} }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('con dos paquetes, «El negocio absorbe» pregunta en plural', async () => {
    const otro = paquete({ orderItemId: 'oi-b', name: 'Paquete B' })
    const user = montar(estado({ paquetes: [paquete(), otro] }))
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    expect(within(screen.getByRole('alertdialog')).getByText('Los paquetes se quedan con sus 14 clases')).toBeInTheDocument()
  })

  // hz:05efe1a4:D3: uno de citas basta para contar en «créditos».
  it('con un paquete de clases y otro de citas dice «créditos»', async () => {
    const con = (tipo: string) => ({ ...paquete().compra!, productTypes: [tipo] })
    const citas = paquete({ orderItemId: 'oi-b', name: 'Paquete B', compra: con('APPOINTMENTS_SERVICE') })
    const user = montar(estado({ paquetes: [paquete({ compra: con('CLASS') }), citas] }))
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    expect(within(screen.getByRole('alertdialog')).getByText('Los paquetes se quedan con sus 14 créditos')).toBeInTheDocument()
  })

  describe('lo que absorbió el negocio', () => {
    const hoy = new Date().toISOString()
    const absorcion = { cents: 50000, at: hoy }

    it('tras absorber, el folio dice cuánto y a qué hora (sin quién), aunque ya no haya caso', async () => {
      montar(estado({ caso: null, absorcion }))
      expect(await screen.findByText('El negocio absorbió $500.00 · 12:41')).toBeInTheDocument()
    })

    it('aunque un servidor anterior todavía mande «quién», la línea no lo atribuye', async () => {
      montar(estado({ caso: null, absorcion: { ...absorcion, quien: 'Ana' } as never }))
      expect(await screen.findByText('El negocio absorbió $500.00 · 12:41')).toBeInTheDocument()
      expect(screen.queryByText(/Ana/)).not.toBeInTheDocument()
    })

    it('en inglés también', async () => {
      await i18next.changeLanguage('en')
      montar(estado({ caso: null, absorcion }))
      expect(await screen.findByText('The business absorbed $500.00 · 12:41')).toBeInTheDocument()
    })

    it('de otro día, también dice la fecha', async () => {
      montar(estado({ caso: null, absorcion: { ...absorcion, at: '2026-12-01T18:41:00Z' } }))
      expect(await screen.findByText('El negocio absorbió $500.00 · el-2026-12-01 · 12:41')).toBeInTheDocument()
    })

    it('con 0 centavos no pinta nada', async () => {
      montar(estado({ caso: null, absorcion: { ...absorcion, cents: 0 } }))
      await waitFor(() => expect(api.get).toHaveBeenCalled())
      expect(screen.queryByText(/absorbió/)).not.toBeInTheDocument()
    })

    it('sin absorción (o nula) no pinta nada', async () => {
      montar(estado({ caso: null, absorcion: null }))
      await waitFor(() => expect(api.get).toHaveBeenCalled())
      expect(screen.queryByText(/absorbió/)).not.toBeInTheDocument()
    })
  })

  it('«El negocio absorbe» en duda: el folio se vuelve a leer y el reintento lleva la MISMA llave', async () => {
    api.post.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })).mockResolvedValueOnce({ data: {} })
    const user = montar(estado())
    await user.click(await screen.findByRole('button', { name: 'El negocio absorbe $900.00' }))
    const confirmar = () => within(screen.getByRole('alertdialog')).getByRole('button', { name: 'El negocio absorbe $900.00' })
    await user.click(confirmar())
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    await user.click(confirmar())
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1).idempotencyKey).toBe(cuerpo(0).idempotencyKey)
  })

  it('el aviso de la terminal: su texto, «Ir al paquete» y «Entendido», que lo quita', async () => {
    const scroll = vi.fn()
    const renglon = document.createElement('div')
    renglon.id = 'pack-line-oi-pack'
    renglon.scrollIntoView = scroll
    document.body.appendChild(renglon)
    api.post.mockResolvedValue({ data: {} })
    const conAviso = estado({ caso: null, avisos: [{ id: 'n-1', amountCents: 10000, at: '2026-12-14T18:41:00Z' }] })
    const user = montar(conAviso, estado({ caso: null }))
    expect(
      await screen.findByText('Se devolvieron $100.00 en la terminal en un folio con paquete: si fue del paquete, retíralo'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ir al paquete' }))
    expect(scroll).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Entendido' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/notices/n-1/dismiss', {}))
    await waitFor(() => expect(screen.queryByText(/Se devolvieron \$100\.00 en la terminal/)).not.toBeInTheDocument())
    renglon.remove()
  })

  it('sin puede.quitarAviso → el aviso sin «Entendido»', async () => {
    montar(
      estado({
        caso: null,
        puede: { devolver: false, retirar: true, absorber: false, quitarAviso: false },
        avisos: [{ id: 'n-1', amountCents: 10000, at: '2026-12-14T18:41:00Z' }],
      }),
    )
    expect(await screen.findByRole('button', { name: 'Ir al paquete' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Entendido' })).not.toBeInTheDocument()
  })
})
