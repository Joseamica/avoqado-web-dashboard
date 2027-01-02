/**
 * Redondeo de efectivo (27-nov): la caja del SERVIDOR (`toView`) suma en `cashSales` lo que entró al cajón (venta + redondeo) y
 * manda `cashRounding` aparte. La pantalla enseña «Ventas en efectivo» = cashSales − cashRounding (la venta exacta) y «Redondeo de
 * efectivo» en su renglón; así fondo + ventas + redondeo ± movimientos = esperado. Sin el campo, como siempre.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  open: null as unknown,
  sessions: [] as unknown[],
  siguiente: null as unknown,
  pedidos: [] as unknown[],
  fallaSesion: false,
  avisoTarda: false,
  historialColgado: false,
  paginacion: null as unknown,
  variasCajas: undefined as boolean | undefined,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o && 'amount' in o ? `${k}|${o.amount}` : k) }),
}))
vi.mock('./CajonSinVenta', () => ({ CajonSinVenta: () => null }))
vi.mock('./EfectivoSinCorte', () => ({ EfectivoSinCorte: () => null }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (s: string) => s }) }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string, config?: { params?: Record<string, unknown> }) => {
      h.pedidos.push({ url, params: config?.params })
      // La página siguiente de «Llegó después» de UNA sesión (`?sesionId=&llegoDespuesCursor=`).
      if (config?.params?.sesionId) {
        if (h.fallaSesion) return Promise.reject(Object.assign(new Error('Network Error'), { response: { status: 500 } }))
        const sessions = h.siguiente ? [h.siguiente] : []
        const data = { data: { sessions, pagination: { page: 1, pageSize: 1, total: sessions.length, totalPages: 1 } } }
        return h.avisoTarda ? new Promise(r => setTimeout(() => r(data), 50)) : Promise.resolve(data)
      }
      if (h.historialColgado && !url.endsWith('/cash-drawer/status')) return new Promise(() => {})
      return Promise.resolve({
        data: url.endsWith('/cash-drawer/status')
          ? { open: h.open, anomalies: [], variasCajas: h.variasCajas }
          : {
              sessions: h.sessions,
              pagination: h.paginacion ?? { page: 1, pageSize: 10, total: h.sessions.length, totalPages: 1 },
              variasCajas: h.variasCajas,
            },
      })
    },
  },
}))

import { CashDrawerSection } from './CashDrawerSection'

const caja = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  status: 'OPEN',
  deviceName: 'Caja 1',
  openedByName: 'Cajera',
  openedAt: '2026-11-27T15:00:00.000Z',
  closedByName: null,
  closedAt: null,
  startingAmount: 500,
  cashSales: 40,
  payIns: 0,
  payOuts: 0,
  expectedAmount: 540,
  counted: false,
  actualAmount: null,
  overShort: null,
  closingNote: null,
  ...over,
})

function pintar(ruta = '/venues/demo/shifts') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[ruta]}>
        <CashDrawerSection />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** El valor que acompaña a una etiqueta de la caja de ahora (`<dt>` → `<dd>`). */
const valorDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent

beforeEach(() => {
  h.open = null
  h.sessions = []
  h.siguiente = null
  h.pedidos = []
  h.variasCajas = undefined
  h.fallaSesion = false
  h.avisoTarda = false
  h.historialColgado = false
  h.paginacion = null
})

describe('CashDrawerSection · redondeo de efectivo', () => {
  it('🔴 caja abierta con cashSales 40.00 y cashRounding 0.08: «Ventas en efectivo $39.92» y «Redondeo de efectivo $0.08» aparte', async () => {
    h.open = caja({ cashRounding: 0.08 })
    pintar()
    await screen.findByText('drawer.cashRounding')
    expect(valorDe('drawer.cashSales')).toBe('$39.92')
    expect(valorDe('drawer.cashRounding')).toBe('+$0.08')
    expect(valorDe('drawer.expected')).toBe('$540.00')
  })

  it('sin el campo (servidor viejo, o conteo ciego) queda como hoy: ventas = cashSales y sin renglón de redondeo', async () => {
    h.open = caja()
    pintar()
    await screen.findByText('drawer.cashSales')
    expect(valorDe('drawer.cashSales')).toBe('$40.00')
    expect(screen.queryByText('drawer.cashRounding')).not.toBeInTheDocument()
  })

  it('en el historial: las ventas exactas y la columna de redondeo sólo si alguna caja lo tuvo', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED', cashRounding: -0.42, cashSales: 39.5 })]
    const { unmount } = pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('drawer.cashRounding')).toBeInTheDocument()
    expect(within(tabla).getByText('$39.92')).toBeInTheDocument()
    expect(within(tabla).getByText('−$0.42')).toBeInTheDocument()
    unmount()

    h.sessions = [caja({ id: 'b', status: 'CLOSED', cashRounding: 0 })]
    pintar()
    const otra = await screen.findByRole('table')
    expect(within(otra).queryByText('drawer.cashRounding')).not.toBeInTheDocument()
  })
})

/** hz:38821b26:D8: el SERVIDOR ya devolvía `closingNote` y la tabla no la pintaba; el dueño no veía ninguna nota de cierre. */
describe('CashDrawerSection · nota del cierre', () => {
  it('🔴 una caja cerrada con nota la enseña en el historial, completa', async () => {
    const nota = 'Faltó cambio · Contó $3,344.50 · Fondo para mañana: $2,000.00 · Para retirar: $1,344.50'
    h.sessions = [caja({ id: 'a', status: 'CLOSED', closedAt: '2026-11-28T03:00:00.000Z', closingNote: nota })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('drawer.closingNote')).toBeInTheDocument()
    expect(within(tabla).getByText(nota)).toBeInTheDocument()
    // El renglón de la nota abarca exactamente las columnas de la tabla (una de más agrega una columna vacía).
    expect((within(tabla).getByText(nota).closest('td') as HTMLTableCellElement).colSpan).toBe(tabla.querySelectorAll('thead th').length)
  })

  it('con la columna de redondeo, la nota abarca también esa columna', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED', cashRounding: 0.08, closingNote: 'nota' })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect((within(tabla).getByText('nota').closest('td') as HTMLTableCellElement).colSpan).toBe(tabla.querySelectorAll('thead th').length)
  })

  it('sin nota (o sólo espacios) no agrega nada', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED' }), caja({ id: 'b', status: 'CLOSED', closingNote: '   ' })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).queryByText('drawer.closingNote')).not.toBeInTheDocument()
  })
})

/** hz:de3ca3e4:D1 (plan v12 §5 + B9): el corte firmado no se mueve; lo que entró después se enseña debajo, aparte. */
describe('CashDrawerSection · llegó después de cerrar', () => {
  const venta = (over: Record<string, unknown> = {}) => ({
    tipo: 'CASH_SALE',
    monto: 80,
    hora: '2026-12-07T23:40:00.000Z',
    horaDeRegistro: '2026-12-08T01:10:00.000Z',
    llave: 'srv-cash-sale:p1',
    aparato: null,
    ...over,
  })
  const firmada = (over: Record<string, unknown> = {}) =>
    caja({ id: 'A', status: 'CLOSED', closedAt: '2026-12-08T00:00:00.000Z', counted: true, actualAmount: 620, overShort: 80, ...over })

  it('🔴 firmó con sobrante de $80 y llegó una venta de +$80: el corte sigue en «Sobrante $80.00» y debajo «Con lo que llegó después: $0.00»', async () => {
    h.sessions = [firmada({ llegoDespues: [venta()], llegoDespuesSiguiente: null, totalLlegoDespues: 80, diferenciaConLoQueLlego: 0 })]
    pintar()
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('drawer.after.title')).toBeInTheDocument()
    // Las cifras firmadas, tal cual del servidor.
    expect(within(tabla).getByText(/drawer\.over/).textContent).toContain('$80.00')
    expect(within(tabla).getByText('drawer.after.type.sale')).toBeInTheDocument()
    expect(within(tabla).getAllByText('+$80.00')).toHaveLength(2) // el renglón y el total
    // Sin aparato (se hizo desde el panel, o no se sabe) el renglón no dice nada de él.
    expect(within(tabla).getByText('drawer.after.type.sale').parentElement?.textContent).toBe('drawer.after.type.sale · 2026-12-07T23:40:00.000Z')
    expect(screen.getByTestId('con-lo-que-llego').textContent).toBe('drawer.after.withBalanced|$0.00')
  })

  it('el retiro resta con su signo, y un faltante con lo que llegó se dice como faltante', async () => {
    h.sessions = [
      firmada({
        llegoDespues: [venta({ tipo: 'PAY_OUT', monto: -50, llave: 'local-9', aparato: 'Barra' })],
        totalLlegoDespues: -50,
        diferenciaConLoQueLlego: -20,
      }),
    ]
    pintar()
    await screen.findByText('drawer.after.title')
    expect(screen.getByText('drawer.after.type.payOut')).toBeInTheDocument()
    expect(screen.getAllByText('−$50.00')).toHaveLength(2)
    expect(screen.getByText(/Barra/)).toBeInTheDocument()
    expect(screen.getByTestId('con-lo-que-llego').textContent).toBe('drawer.after.withShort|$20.00')
  })

  it('sin conteo (diferenciaConLoQueLlego null) no hay línea «Con lo que llegó después»; sin movimientos no hay sección', async () => {
    h.sessions = [
      firmada({
        id: 'A',
        counted: false,
        actualAmount: null,
        overShort: null,
        llegoDespues: [venta()],
        totalLlegoDespues: 80,
        diferenciaConLoQueLlego: null,
      }),
      firmada({ id: 'B', llegoDespues: [], totalLlegoDespues: 0, diferenciaConLoQueLlego: 80 }),
    ]
    pintar()
    await screen.findByText('drawer.after.title')
    expect(screen.getAllByText('drawer.after.title')).toHaveLength(1)
    expect(screen.queryByTestId('con-lo-que-llego')).not.toBeInTheDocument()
  })

  it('«Ver más» pide la página siguiente de ESA sesión con el cursor del servidor y la agrega abajo', async () => {
    h.sessions = [firmada({ llegoDespues: [venta()], llegoDespuesSiguiente: 'CUR1', totalLlegoDespues: 110, diferenciaConLoQueLlego: -30 })]
    h.siguiente = { llegoDespues: [venta({ monto: 30, llave: 'srv-cash-sale:p2' })], llegoDespuesSiguiente: null }
    pintar()
    fireEvent.click(await screen.findByText('drawer.after.more'))
    expect(await screen.findByText('+$30.00')).toBeInTheDocument()
    expect(h.pedidos).toContainEqual({
      url: '/api/v1/dashboard/venues/v1/cash-drawer/sessions',
      params: { page: 1, pageSize: 1, sesionId: 'A', llegoDespuesCursor: 'CUR1' },
    })
    // Ya no hay más: el botón se va. El total sigue siendo el del servidor (exacto), no la suma de lo que se ve.
    expect(screen.queryByText('drawer.after.more')).not.toBeInTheDocument()
    expect(screen.getByText('+$110.00')).toBeInTheDocument()
  })

  it('🔴 dos retiros iguales (misma llave vacía, hora e importe) con eventoId distinto se ven los dos', async () => {
    const retiro = venta({ tipo: 'PAY_OUT', monto: -50, llave: null })
    h.sessions = [
      firmada({
        llegoDespues: [
          { ...retiro, eventoId: 'ev1' },
          { ...retiro, eventoId: 'ev2' },
        ],
        totalLlegoDespues: -100,
        diferenciaConLoQueLlego: -20,
      }),
    ]
    pintar()
    await screen.findByText('drawer.after.title')
    expect(screen.getAllByText('drawer.after.type.payOut')).toHaveLength(2)
  })

  it('una caja ABIERTA nunca pinta «Llegó después»', async () => {
    h.sessions = [caja({ id: 'C', status: 'OPEN', llegoDespues: [venta()], totalLlegoDespues: 80 })]
    pintar()
    await screen.findByRole('table')
    expect(screen.queryByText('drawer.after.title')).not.toBeInTheDocument()
  })
})

/** hz:de3ca3e4:D1: el aviso «llegó después» abre `?sesion=<id>`; ese corte se pide aparte, aunque no esté en la primera página. */
describe('CashDrawerSection · ?sesion= del aviso', () => {
  const tardio = {
    tipo: 'CASH_SALE',
    monto: 80,
    hora: '2026-12-07T23:40:00.000Z',
    horaDeRegistro: '2026-12-08T01:10:00.000Z',
    llave: 'srv-cash-sale:p1',
    aparato: 'Barra',
  }

  it('🔴 pide ESA sesión con sesionId, la muestra resaltada con su «Llegó después» y baja la pantalla hasta ella', async () => {
    const bajar = vi.fn()
    Element.prototype.scrollIntoView = bajar
    h.sessions = [caja({ id: 'otra', status: 'CLOSED' })] // la primera página del historial NO la trae
    h.siguiente = caja({
      id: 'cvieja001',
      status: 'CLOSED',
      counted: true,
      actualAmount: 620,
      overShort: 80,
      llegoDespues: [tardio],
      llegoDespuesSiguiente: null,
      totalLlegoDespues: 80,
      diferenciaConLoQueLlego: 0,
    })
    pintar('/venues/demo/shifts?sesion=cvieja001')
    const corte = await screen.findByTestId('corte-del-aviso')
    expect(h.pedidos).toContainEqual({
      url: '/api/v1/dashboard/venues/v1/cash-drawer/sessions',
      params: { page: 1, pageSize: 1, sesionId: 'cvieja001' },
    })
    expect(within(corte).getByText('drawer.fromNotice')).toBeInTheDocument()
    expect(within(corte).getByText('drawer.after.title')).toBeInTheDocument()
    expect(within(corte).getByText(/Barra/)).toBeInTheDocument() // el aparato tal cual llega, sin formatearlo
    expect(within(corte).getByTestId('con-lo-que-llego').textContent).toBe('drawer.after.withBalanced|$0.00')
    await vi.waitFor(() => expect(bajar).toHaveBeenCalledTimes(1))
  })

  it('si el id no existe o es de otra sucursal (el servidor contesta vacío), la pantalla carga normal y sin error', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED' })]
    h.siguiente = null
    pintar('/venues/demo/shifts?sesion=cnoexiste')
    await screen.findByRole('table')
    await vi.waitFor(() =>
      expect(h.pedidos.some(p => (p as { params?: { sesionId?: string } }).params?.sesionId === 'cnoexiste')).toBe(true),
    )
    expect(screen.queryByTestId('corte-del-aviso')).not.toBeInTheDocument()
    expect(screen.queryByText('drawer.error')).not.toBeInTheDocument()
  })

  const firmadoConTardio = (over: Record<string, unknown> = {}) =>
    caja({
      id: 'creciente1',
      status: 'CLOSED',
      counted: true,
      actualAmount: 620,
      overShort: 80,
      llegoDespues: [tardio],
      llegoDespuesSiguiente: null,
      totalLlegoDespues: 80,
      diferenciaConLoQueLlego: 0,
      ...over,
    })

  it('🔴 el historial contesta primero y la consulta del aviso trae un movimiento más: se ve ese movimiento, una sola vez', async () => {
    h.avisoTarda = true
    h.sessions = [caja({ id: 'otra', status: 'CLOSED' }), firmadoConTardio()]
    h.siguiente = firmadoConTardio({
      llegoDespues: [tardio, { ...tardio, monto: 30, llave: 'srv-cash-sale:p2', aparato: 'Caja 2' }],
      totalLlegoDespues: 110,
      diferenciaConLoQueLlego: 30,
    })
    pintar('/venues/demo/shifts?sesion=creciente1')
    await screen.findAllByRole('table')
    const corte = await screen.findByTestId('corte-del-aviso')
    expect(within(corte).getByText('+$30.00')).toBeInTheDocument()
    expect(screen.getAllByText('+$30.00')).toHaveLength(1)
    expect(screen.getAllByText('drawer.after.title')).toHaveLength(1)
  })

  it('🔴 el historial sigue cargando y el aviso ya contestó: el recuadro ya se ve', async () => {
    h.historialColgado = true
    h.siguiente = firmadoConTardio()
    pintar('/venues/demo/shifts?sesion=creciente1')
    const corte = await screen.findByTestId('corte-del-aviso')
    expect(within(corte).getByText('drawer.after.title')).toBeInTheDocument()
    // La única tabla es la del recuadro: el historial sigue «Cargando…».
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(corte).toContainElement(screen.getByRole('table'))
  })

  it('🔴 la sesión está en la página del historial: aparece una sola vez, en el recuadro, y la pantalla baja a él', async () => {
    const bajar = vi.fn()
    Element.prototype.scrollIntoView = bajar
    h.sessions = [caja({ id: 'otra', status: 'CLOSED' }), firmadoConTardio()]
    h.siguiente = firmadoConTardio()
    pintar('/venues/demo/shifts?sesion=creciente1')
    const corte = await screen.findByTestId('corte-del-aviso')
    await vi.waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(2))
    expect(screen.getAllByText('drawer.after.title')).toHaveLength(1)
    expect(within(corte).getByText(/Barra/)).toBeInTheDocument()
    expect(screen.getAllByText(/Barra/)).toHaveLength(1)
    // El historial conserva las demás sesiones.
    const historial = screen.getAllByRole('table').find(t => !corte.contains(t)) as HTMLElement
    expect(within(historial).getAllByRole('row')).toHaveLength(2) // encabezado + «otra»
    await vi.waitFor(() => expect(bajar).toHaveBeenCalledTimes(1))
    expect(bajar.mock.contexts[0]).toBe(corte)
  })

  it('si la consulta del aviso falla, el historial no omite nada', async () => {
    h.sessions = [firmadoConTardio()]
    h.fallaSesion = true
    pintar('/venues/demo/shifts?sesion=creciente1')
    await screen.findByTestId('corte-del-aviso-error', {}, { timeout: 4000 })
    expect(within(screen.getByRole('table')).getByText('drawer.after.title')).toBeInTheDocument()
  })

  it('🔴 servidor anterior que ignora sesionId y devuelve otro corte: no se rotula como «Corte del aviso»', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED' })]
    h.siguiente = caja({ id: 'lamasreciente', status: 'CLOSED', llegoDespues: [tardio], totalLlegoDespues: 80 })
    pintar('/venues/demo/shifts?sesion=cvieja001')
    await screen.findByRole('table')
    await vi.waitFor(() =>
      expect(h.pedidos.some(p => (p as { params?: { sesionId?: string } }).params?.sesionId === 'cvieja001')).toBe(true),
    )
    await new Promise(r => setTimeout(r, 0))
    expect(screen.queryByTestId('corte-del-aviso')).not.toBeInTheDocument()
    expect(screen.queryByText('drawer.fromNotice')).not.toBeInTheDocument()
  })

  it('🔴 si la consulta de ese corte FALLA, lo dice en una línea con «Reintentar» (no queda igual que «no existe»)', async () => {
    h.sessions = [caja({ id: 'a', status: 'CLOSED' })]
    h.fallaSesion = true
    pintar('/venues/demo/shifts?sesion=cvieja001')
    // La consulta reintenta una vez (retry: 1, ~1 s) antes de rendirse.
    const linea = await screen.findByTestId('corte-del-aviso-error', {}, { timeout: 4000 })
    expect(within(linea).getByText('drawer.fromNoticeError')).toBeInTheDocument()
    const antes = h.pedidos.length
    h.fallaSesion = false
    h.siguiente = caja({ id: 'cvieja001', status: 'CLOSED' })
    fireEvent.click(within(linea).getByText('drawer.retry'))
    expect(await screen.findByTestId('corte-del-aviso')).toBeInTheDocument()
    expect(h.pedidos.length).toBeGreaterThan(antes)
    expect(screen.queryByTestId('corte-del-aviso-error')).not.toBeInTheDocument()
  })

  it('🔴 el recuadro enseña lo mismo que una fila del historial: nota del cierre, ventas en efectivo y redondeo', async () => {
    h.sessions = [caja({ id: 'otra', status: 'CLOSED' })]
    h.siguiente = caja({ id: 'cvieja001', status: 'CLOSED', cashSales: 40, cashRounding: 0.08, closingNote: 'Faltó cambio' })
    pintar('/venues/demo/shifts?sesion=cvieja001')
    const corte = await screen.findByTestId('corte-del-aviso')
    expect(within(corte).getByText('drawer.closingNote')).toBeInTheDocument()
    expect(within(corte).getByText('Faltó cambio')).toBeInTheDocument()
    expect(within(corte).getByText('drawer.cashSales')).toBeInTheDocument()
    expect(within(corte).getByText('$39.92')).toBeInTheDocument()
    expect(within(corte).getByText('drawer.cashRounding')).toBeInTheDocument()
    expect(within(corte).getByText('+$0.08')).toBeInTheDocument()
  })

  it('🔴 11 sesiones, aviso de la más antigua, página 2 de 2: la página queda sin filas pero no dice «no hay cajas»', async () => {
    const vieja = caja({ id: 'cvieja001', status: 'CLOSED' })
    h.sessions = [vieja] // la página 2 sólo trae la más antigua
    h.paginacion = { page: 2, pageSize: 10, total: 11, totalPages: 2 }
    h.siguiente = vieja
    pintar('/venues/demo/shifts?sesion=cvieja001')
    await screen.findByTestId('corte-del-aviso')
    await vi.waitFor(() => expect(screen.getByText('drawer.page')).toBeInTheDocument())
    expect(screen.queryByText('drawer.empty')).not.toBeInTheDocument()
  })

  it('un ?sesion= que no tiene forma de id ni se pide', async () => {
    pintar('/venues/demo/shifts?sesion=..%2Fotra')
    await screen.findByText('drawer.empty')
    expect(h.pedidos.some(p => (p as { params?: { sesionId?: string } }).params?.sesionId)).toBe(false)
  })
})

// hz:fefe1a4f:D11: el aviso nombra la caja; el corte también. Manda `variasCajas` del SERVIDOR; sin él (anterior), `cajaId`.
describe('varias cajas', () => {
  const principal = (over = {}) => caja({ id: 'p', status: 'CLOSED', cajaId: null, cajaNombre: 'Caja principal', ...over })
  const barra = (over = {}) => caja({ id: 'b', status: 'CLOSED', cajaId: 'cr1', cajaNombre: 'Barra', ...over })

  it('SERVIDOR anterior, dos cajas a la vista: cada corte dice la suya (la principal, con texto propio del panel)', async () => {
    h.sessions = [principal(), barra()]
    pintar()
    expect(await screen.findByText('Barra')).toBeInTheDocument()
    expect(screen.getByText('drawer.mainRegister')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'drawer.col.register' })).toBeInTheDocument()
  })

  it('una sola caja: igual que hoy', async () => {
    h.sessions = [principal()]
    pintar()
    await screen.findByRole('table')
    expect(screen.queryByText('drawer.mainRegister')).not.toBeInTheDocument()
    expect(screen.queryByText('drawer.col.register')).not.toBeInTheDocument()
  })

  it('`variasCajas: true` y puros cortes de la principal: cada corte dice su caja', async () => {
    h.variasCajas = true
    h.sessions = [principal()]
    pintar()
    expect(await screen.findByText('drawer.mainRegister')).toBeInTheDocument()
  })

  it('`variasCajas: false`: ningún corte la dice, aunque uno viejo traiga otra caja', async () => {
    h.variasCajas = false
    h.sessions = [principal(), barra()]
    pintar()
    await screen.findByRole('table')
    expect(screen.queryByText('drawer.col.register')).not.toBeInTheDocument()
  })

  it('«la caja de ahora» dice cuál es', async () => {
    h.variasCajas = true
    h.open = caja({ cajaId: null, cajaNombre: 'Caja principal' })
    pintar()
    await screen.findByText('drawer.col.register')
    expect(valorDe('drawer.col.register')).toBe('drawer.mainRegister')
  })

  it('el recuadro que abre el aviso (`?sesion=`) dice la caja', async () => {
    h.siguiente = barra()
    pintar('/venues/demo/shifts?sesion=b')
    const recuadro = await screen.findByTestId('corte-del-aviso')
    expect(within(recuadro).getByText('Barra')).toBeInTheDocument()
  })
})
