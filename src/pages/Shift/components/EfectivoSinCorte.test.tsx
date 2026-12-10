/**
 * hz:de3ca3e4:D1 (plan v12 §4 + B6): «Efectivo sin corte». El día, el total y las páginas los decide el SERVIDOR
 * (`GET /cash-without-drawer?fecha=&cursor=&limite=`); la pantalla sólo los pinta y pide la página siguiente con su cursor.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  permisos: ['payments:read'] as string[],
  pedidos: [] as Array<{ url: string; params: Record<string, unknown> }>,
  paginas: {} as Record<string, unknown>,
  falla: false,
  /** Días cuya respuesta no llega (para ver qué se pinta mientras tanto). */
  colgados: [] as string[],
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'amount' in o ? `${k}|${o.count}|${o.amount}` : k),
  }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (s: string) => s }) }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string, config: { params: Record<string, unknown> }) => {
      h.pedidos.push({ url, params: config.params })
      if (h.falla) return Promise.reject(Object.assign(new Error('Network Error'), { response: { status: 500 } }))
      if (h.colgados.includes(String(config.params.fecha))) return new Promise(() => {})
      return Promise.resolve({ data: h.paginas[String(config.params.cursor ?? 'primera')] })
    },
  },
}))

import { EfectivoSinCorte } from './EfectivoSinCorte'

const renglon = (over: Record<string, unknown> = {}) => ({
  paymentId: 'p1',
  llave: 'srv-cash-sale:p1',
  tipo: 'VENTA',
  montoCents: 8000,
  hora: '2026-12-07T20:00:00.000Z',
  horaDeRegistro: '2026-12-07T21:00:00.000Z',
  orderId: 'o1',
  aparato: null,
  cobradoPor: 'Cajera',
  ...over,
})

function pintar(ruta = '/venues/demo/shifts') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[ruta]}>
        <EfectivoSinCorte />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.permisos = ['payments:read']
  h.pedidos = []
  h.falla = false
  h.colgados = []
  h.paginas = {
    primera: {
      fecha: '2026-12-07',
      totalCents: 5000,
      cuenta: 3,
      renglones: [renglon(), renglon({ paymentId: 'p2', llave: 'srv-refund:p2', tipo: 'DEVOLUCION', montoCents: -3000, orderId: null, aparato: 'Barra' })],
      siguiente: 'CUR1',
    },
    CUR1: { fecha: '2026-12-07', totalCents: 5000, cuenta: 3, renglones: [renglon({ paymentId: 'p3', llave: 'srv-cash-sale:p3', montoCents: 0 })], siguiente: null },
  }
})

describe('EfectivoSinCorte', () => {
  it('🔴 sin ?fecha= no manda fecha (el servidor toma «hoy» de la sucursal) y pinta el día que contesta', async () => {
    pintar()
    expect(await screen.findByTestId('sin-corte-total')).toHaveTextContent('drawer.withoutDrawer.total|3|+$50.00')
    expect(h.pedidos[0]).toEqual({ url: '/api/v1/dashboard/venues/v1/cash-without-drawer', params: { limite: 50 } })
    expect((screen.getByDisplayValue('2026-12-07') as HTMLInputElement).type).toBe('date')
  })

  it('con ?fecha=AAAA-MM-DD (lo que abre un aviso) pide ese día', async () => {
    pintar('/venues/demo/shifts?fecha=2026-12-01')
    await screen.findByTestId('sin-corte-total')
    expect(h.pedidos[0].params).toEqual({ fecha: '2026-12-01', limite: 50 })
    expect(screen.getByDisplayValue('2026-12-01')).toBeInTheDocument()
  })

  it('cada renglón: importe con signo, tipo, liga a la venta si viene y «Aparato no disponible» si no se sabe', async () => {
    pintar()
    expect(await screen.findByText('+$80.00')).toBeInTheDocument()
    expect(screen.getByText('−$30.00')).toBeInTheDocument()
    expect(screen.getByText('drawer.after.type.refund')).toBeInTheDocument()
    expect(screen.getByText('drawer.withoutDrawer.viewSale').closest('a')).toHaveAttribute('href', '/venues/demo/orders/o1')
    expect(screen.getByText('drawer.after.noDevice')).toBeInTheDocument()
    expect(screen.getByText('Barra')).toBeInTheDocument()
  })

  it('🔴 «Ver más» pide la página siguiente con el cursor y el día que contestó el servidor, aunque no se eligió día', async () => {
    pintar()
    fireEvent.click(await screen.findByText('drawer.after.more'))
    expect(await screen.findByText('$0.00')).toBeInTheDocument()
    // Si pasan las 4:00 entre una página y otra, el cursor de ayer no cae en el día nuevo: va con su `fecha`.
    expect(h.pedidos[1].params).toEqual({ fecha: '2026-12-07', cursor: 'CUR1', limite: 50 })
    expect(screen.queryByText('drawer.after.more')).not.toBeInTheDocument()
    expect(screen.getByTestId('sin-corte-total')).toHaveTextContent('drawer.withoutDrawer.total|3|+$50.00')
  })

  it('servidor anterior sin `fecha` en la respuesta: «Ver más» va sólo con el cursor, como antes', async () => {
    const { fecha: _f, ...sinFecha } = h.paginas.primera as Record<string, unknown>
    h.paginas.primera = sinFecha
    pintar()
    fireEvent.click(await screen.findByText('drawer.after.more'))
    expect(await screen.findByText('$0.00')).toBeInTheDocument()
    expect(h.pedidos[1].params).toEqual({ cursor: 'CUR1', limite: 50 })
  })

  it('🔴 al cambiar de día, mientras llega la respuesta no se ven los renglones ni el total del día anterior', async () => {
    h.colgados = ['2026-12-05']
    pintar()
    const dia = await screen.findByDisplayValue('2026-12-07')
    expect(screen.getByText('+$80.00')).toBeInTheDocument()
    fireEvent.change(dia, { target: { value: '2026-12-05' } })
    await screen.findByDisplayValue('2026-12-05')
    expect(await screen.findByText('drawer.loading')).toBeInTheDocument()
    expect(screen.queryByText('+$80.00')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sin-corte-total')).not.toBeInTheDocument()
  })

  it('cambiar el día pide ese día desde la primera página', async () => {
    pintar()
    const dia = await screen.findByDisplayValue('2026-12-07')
    fireEvent.change(dia, { target: { value: '2026-12-05' } })
    await screen.findByDisplayValue('2026-12-05')
    expect(h.pedidos[h.pedidos.length - 1]?.params).toEqual({ fecha: '2026-12-05', limite: 50 })
  })

  it('día sin nada: estado vacío, distinto del de carga y del de error', async () => {
    h.paginas.primera = { fecha: '2026-12-07', totalCents: 0, cuenta: 0, renglones: [], siguiente: null }
    pintar()
    expect(await screen.findByText('drawer.withoutDrawer.empty')).toBeInTheDocument()
  })

  it('si falla la lectura no se pinta «vacío»', async () => {
    h.falla = true
    pintar()
    // La consulta reintenta una vez (retry: 1, ~1 s) antes de rendirse; luego sale el aviso de que no cargó.
    expect(await screen.findByText('loadFailure.empty', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.queryByText('drawer.withoutDrawer.empty')).not.toBeInTheDocument()
  })

  it('sin permiso de cobros (payments:read) no se pinta ni se pide', () => {
    h.permisos = []
    const { container } = pintar()
    expect(container).toBeEmptyDOMElement()
    expect(h.pedidos).toEqual([])
  })
})

describe('EfectivoSinCorte · al entrar desde el aviso', () => {
  it('🔴 con ?fecha= al abrir, la pantalla baja hasta la lista en cuanto carga (una vez)', async () => {
    const bajar = vi.fn()
    Element.prototype.scrollIntoView = bajar
    pintar('/venues/demo/shifts?fecha=2026-12-01')
    await screen.findByTestId('sin-corte-total')
    await vi.waitFor(() => expect(bajar).toHaveBeenCalledTimes(1))
    // Cambiar el día aquí mismo no vuelve a mover la pantalla.
    fireEvent.change(screen.getByDisplayValue('2026-12-01'), { target: { value: '2026-12-02' } })
    await screen.findByDisplayValue('2026-12-02')
    expect(bajar).toHaveBeenCalledTimes(1)
  })

  it('sin ?fecha= (entrar a Turnos normal) no mueve la pantalla', async () => {
    const bajar = vi.fn()
    Element.prototype.scrollIntoView = bajar
    pintar()
    await screen.findByTestId('sin-corte-total')
    expect(bajar).not.toHaveBeenCalled()
  })

  it('si el servidor manda el folio, se pinta junto a «Ver venta»; sin orden, sólo el folio', async () => {
    h.paginas.primera = {
      fecha: '2026-12-07',
      totalCents: 9000,
      cuenta: 2,
      renglones: [renglon({ folio: 'A-128' }), renglon({ paymentId: 'p9', llave: 'srv-cash-sale:p9', orderId: null, folio: 77, montoCents: 1000 })],
      siguiente: null,
    }
    pintar()
    expect(await screen.findAllByText('drawer.withoutDrawer.folio')).toHaveLength(2)
    expect(screen.getAllByText('drawer.withoutDrawer.viewSale')).toHaveLength(1)
  })
})
