/**
 * hz:433063d4:D18 · La compra dice de dónde vino. La lista de compras pinta «Tienda · folio W7K3P» (con liga a la cuenta) sólo si el SERVIDOR
 * manda `origen`, y «Devuelto por … el …: $1,000, 10 clases» con lo devuelto de verdad ($600 y luego $400 de «Devolver más»). Con el texto
 * real en es y en en (no con una `t` falsa). Nada del `refundDecision` crudo llega a la pantalla.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import enPacks from '@/locales/en/creditPacks.json'
import esPacks from '@/locales/es/creditPacks.json'
import type { CreditPackPurchase } from '@/types/creditPack'

const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn() }))
const permisos = vi.hoisted(() => ({ lista: new Set<string>(['orders:read']) }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => permisos.lista.has(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/tienda' }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => `el-${d.slice(0, 10)}` }) }))

import CreditPackPurchasesTab from '../CreditPackPurchases'

const saldo = (type: string) => ({
  id: 'b1',
  productId: 'p1',
  product: { id: 'p1', name: 'Uno', type },
  originalQuantity: 10,
  remainingQuantity: 10,
})

const compra = (over: Partial<CreditPackPurchase>): CreditPackPurchase => ({
  id: 'c1',
  venueId: 'v1',
  customerId: 'cu1',
  customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
  creditPackId: 'pk1',
  creditPack: { name: '10 clases' },
  purchasedAt: '2026-12-01T06:00:00.000Z',
  status: 'ACTIVE',
  amountPaid: 1000,
  itemBalances: [saldo('CLASS')],
  createdAt: '2026-12-01T06:00:00.000Z',
  ...over,
})

const DEVUELTA = compra({
  id: 'devuelta',
  customer: { id: 'cu2', firstName: 'Bea' },
  status: 'REFUNDED',
  origen: { folio: 'W7K3P', orderId: 'ord1' },
  // $600 y luego $400 con «Devolver más»: el SERVIDOR ya manda la suma.
  devolucion: { estado: 'DEVUELTO', devueltoCents: 100000, quien: 'Lupita Prueba', at: '2026-12-14T18:30:00.000Z', clasesRetiradas: 10 },
})

function pintar(lng: 'es' | 'en') {
  const i18n = i18next.createInstance()
  i18n.use(initReactI18next).init({
    lng,
    fallbackLng: 'es',
    defaultNS: 'translation',
    ns: ['translation', 'creditPacks'],
    resources: { es: { creditPacks: esPacks, translation: {} }, en: { creditPacks: enPacks, translation: {} } },
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CreditPackPurchasesTab />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  permisos.lista = new Set(['orders:read'])
  paquetes.getPurchases.mockResolvedValue({
    data: [
      compra({ id: 'folio', origen: { folio: 'W7K3P', orderId: 'ord0' } }),
      compra({ id: 'stripe', customer: { id: 'cu3', firstName: 'Caro' } }),
      DEVUELTA,
    ],
    meta: { page: 1, limit: 20, total: 3, totalPages: 1 },
  })
})

describe('La compra dice de dónde vino', () => {
  it('pinta «Tienda · folio» con su liga sólo en la compra de folio, no en la de Stripe', async () => {
    pintar('es')
    await screen.findByText('Caro')
    const ligas = screen.getAllByRole('link', { name: 'Tienda · folio W7K3P' })
    expect(ligas.map(l => l.getAttribute('href'))).toEqual(['/venues/tienda/orders/ord0', '/venues/tienda/orders/ord1'])
    // La fila de Stripe no trae ninguna.
    const filaStripe = screen.getByText('Caro').closest('tr')!
    expect(filaStripe.textContent).not.toMatch(/Tienda|folio/)
  })

  it('$600 y luego $400 con «Devolver más» → «Devuelto por Lupita Prueba el …: $1,000, 10 clases»', async () => {
    pintar('es')
    expect(await screen.findByText('Devuelto por Lupita Prueba el el-2026-12-14: $1,000.00, 10 clases')).toBeInTheDocument()
  })

  // hz:05efe1a4:D2: un paquete de faciales no devuelve «clases».
  it.each([
    ['citas', [saldo('APPOINTMENTS_SERVICE')]],
    ['clases y citas', [saldo('CLASS'), { ...saldo('APPOINTMENTS_SERVICE'), id: 'b2' }]],
    [
      'un renglón para una clase y una cita',
      [
        {
          ...saldo('CLASS'),
          covers: [
            { id: 'a', name: 'A', type: 'CLASS' },
            { id: 'b', name: 'B', type: 'APPOINTMENTS_SERVICE' },
          ],
        },
      ],
    ],
  ])('de %s dice «10 créditos» (es) y «10 credits» (en)', async (_caso, itemBalances) => {
    paquetes.getPurchases.mockResolvedValue({
      data: [{ ...DEVUELTA, itemBalances }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    const { unmount } = pintar('es')
    expect(await screen.findByText('Devuelto por Lupita Prueba el el-2026-12-14: $1,000.00, 10 créditos')).toBeInTheDocument()
    unmount()
    pintar('en')
    expect(await screen.findByText(/^Returned by Lupita Prueba on el-2026-12-14: .*1,000\.00, 10 credits$/)).toBeInTheDocument()
  })

  it('traída de otro sistema (hz:c222f6db:D1): lo dice y no enseña un «$0.00» como si se hubiera cobrado', async () => {
    paquetes.getPurchases.mockResolvedValue({
      data: [compra({ amountPaid: 0, importada: true })],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    pintar('es')
    expect(await screen.findByText('Traído de otro sistema')).toBeInTheDocument()
    expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument()
  })

  it('en inglés dice «Returned by … on …: $1,000, 10 classes»', async () => {
    pintar('en')
    expect(await screen.findByText(/^Returned by Lupita Prueba on el-2026-12-14: .*1,000\.00, 10 classes$/)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Store · order W7K3P' })).toHaveLength(2)
  })

  it('sin nombre de quien devolvió, la frase queda sin «por …» (es y en)', async () => {
    paquetes.getPurchases.mockResolvedValue({
      data: [{ ...DEVUELTA, devolucion: { ...DEVUELTA.devolucion!, quien: '' } }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    const { unmount } = pintar('es')
    expect(await screen.findByText('Devuelto el el-2026-12-14: $1,000.00, 10 clases')).toBeInTheDocument()
    expect(screen.queryByText(/Devuelto por/)).not.toBeInTheDocument()
    unmount()
    pintar('en')
    expect(await screen.findByText(/^Returned on el-2026-12-14: .*1,000\.00, 10 classes$/)).toBeInTheDocument()
    expect(screen.queryByText(/Returned by/)).not.toBeInTheDocument()
  })

  it('sin permiso de ver pagos el servidor omite devueltoCents: la frase va sin el importe (es y en, con y sin quién, con y sin clases)', async () => {
    const sinMonto = (over: Record<string, unknown>) => {
      const { devueltoCents: _omitido, ...resto } = DEVUELTA.devolucion!
      return { ...DEVUELTA, devolucion: { ...resto, ...over } }
    }
    paquetes.getPurchases.mockResolvedValue({
      data: [
        sinMonto({}),
        { ...sinMonto({ quien: '' }), id: 'b' },
        { ...sinMonto({ clasesRetiradas: 0 }), id: 'c' },
        { ...sinMonto({ quien: '', clasesRetiradas: 0 }), id: 'd' },
      ],
      meta: { page: 1, limit: 20, total: 4, totalPages: 1 },
    })
    const { unmount } = pintar('es')
    expect(await screen.findByText('Devuelto por Lupita Prueba el el-2026-12-14: 10 clases')).toBeInTheDocument()
    expect(screen.getByText('Devuelto el el-2026-12-14: 10 clases')).toBeInTheDocument()
    expect(screen.getByText('Devuelto por Lupita Prueba el el-2026-12-14')).toBeInTheDocument()
    expect(screen.getByText('Devuelto el el-2026-12-14')).toBeInTheDocument()
    expect(screen.queryByText(/NaN|undefined|Devuelto.*\$/)).not.toBeInTheDocument()
    unmount()
    pintar('en')
    expect(await screen.findByText('Returned by Lupita Prueba on el-2026-12-14, 10 classes')).toBeInTheDocument()
    expect(screen.getByText('Returned on el-2026-12-14')).toBeInTheDocument()
  })

  it('H5 · un paquete que se retiró (origen RETIRAR) dice «Retirado por …», sin importe; si se devolvió, como siempre (es y en)', async () => {
    const retirada = (over: Record<string, unknown>) => ({
      ...DEVUELTA,
      devolucion: { ...DEVUELTA.devolucion!, devueltoCents: 0, origen: 'RETIRAR', ...over },
    })
    paquetes.getPurchases.mockResolvedValue({
      data: [
        retirada({ devueltoCents: 0, clasesRetiradas: 5 }),
        { ...retirada({ quien: '', clasesRetiradas: 5 }), id: 'b' },
        { ...retirada({ clasesRetiradas: 0 }), id: 'c' },
        { ...retirada({ quien: '', clasesRetiradas: 0 }), id: 'd' },
        { ...DEVUELTA, id: 'e', devolucion: { ...DEVUELTA.devolucion!, origen: 'PUERTA' } },
      ],
      meta: { page: 1, limit: 20, total: 5, totalPages: 1 },
    })
    const { unmount } = pintar('es')
    expect(await screen.findByText('Retirado por Lupita Prueba el el-2026-12-14: 5 clases')).toBeInTheDocument()
    expect(screen.getByText('Retirado el el-2026-12-14: 5 clases')).toBeInTheDocument()
    expect(screen.getByText('Retirado por Lupita Prueba el el-2026-12-14')).toBeInTheDocument()
    expect(screen.getByText('Retirado el el-2026-12-14')).toBeInTheDocument()
    expect(screen.getByText('Devuelto por Lupita Prueba el el-2026-12-14: $1,000.00, 10 clases')).toBeInTheDocument()
    unmount()
    pintar('en')
    expect(await screen.findByText('Removed by Lupita Prueba on el-2026-12-14, 5 classes')).toBeInTheDocument()
    expect(screen.getByText('Removed on el-2026-12-14')).toBeInTheDocument()
  })

  it('H6 · una compra que viene de un folio no ofrece «Reembolsar»: ofrece devolver desde la venta, con su liga', async () => {
    permisos.lista = new Set(['orders:read', 'creditPacks:delete'])
    paquetes.getPurchases.mockResolvedValue({
      data: [
        compra({ id: 'folio', origen: { folio: 'W7K3P', orderId: 'ord0' } }),
        compra({ id: 'stripe', customer: { id: 'cu3', firstName: 'Caro' } }),
      ],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    })
    const user = userEvent.setup()
    pintar('es')
    await screen.findByText('Caro')
    const filas = screen.getAllByRole('row')
    const filaFolio = filas.find(f => f.textContent?.includes('Ana'))!
    const filaStripe = filas.find(f => f.textContent?.includes('Caro'))!
    await user.click(within(filaFolio).getAllByRole('button').slice(-1)[0])
    const liga = await screen.findByRole('menuitem', { name: 'Devolver desde la venta' })
    expect(liga).toHaveAttribute('href', '/venues/tienda/orders/ord0')
    expect(screen.queryByRole('menuitem', { name: 'Reembolsar' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(within(filaStripe).getAllByRole('button').slice(-1)[0])
    expect(await screen.findByRole('menuitem', { name: 'Reembolsar' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Devolver desde la venta' })).not.toBeInTheDocument()
  })

  it('H5 · un paquete retirado dice siempre «Retirado por …»; si además salió dinero, se suma aparte y sin atribuirlo (es y en)', async () => {
    paquetes.getPurchases.mockResolvedValue({
      data: [{ ...DEVUELTA, devolucion: { ...DEVUELTA.devolucion!, origen: 'RETIRAR', devueltoCents: 50000 } }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    const { unmount } = pintar('es')
    expect(await screen.findByText('Retirado por Lupita Prueba el el-2026-12-14: 10 clases · Se devolvieron $500.00')).toBeInTheDocument()
    expect(screen.queryByText(/Devuelto por/)).not.toBeInTheDocument()
    unmount()
    pintar('en')
    expect(await screen.findByText(/^Removed by Lupita Prueba on el-2026-12-14, 10 classes · .*500\.00 refunded$/)).toBeInTheDocument()
  })

  it('H6 · sin orders:read la compra de folio no lleva liga: el texto va sin ser un enlace', async () => {
    permisos.lista = new Set(['creditPacks:delete'])
    paquetes.getPurchases.mockResolvedValue({
      data: [compra({ id: 'folio', origen: { folio: 'W7K3P', orderId: 'ord0' } })],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    const user = userEvent.setup()
    pintar('es')
    await screen.findByText(/Ana/)
    await user.click(
      within(screen.getAllByRole('row').find(f => f.textContent?.includes('Ana'))!)
        .getAllByRole('button')
        .slice(-1)[0],
    )
    const item = await screen.findByRole('menuitem', { name: 'Devolver desde la venta' })
    expect(item).not.toHaveAttribute('href')
    expect(item).toHaveAttribute('aria-disabled', 'true')
  })

  it('«Tienda · folio …» es una liga sólo con orders:read; sin él, texto plano', async () => {
    permisos.lista = new Set()
    pintar('es')
    await screen.findByText('Caro')
    expect(screen.getAllByText('Tienda · folio W7K3P')).toHaveLength(2)
    expect(screen.queryByRole('link', { name: 'Tienda · folio W7K3P' })).not.toBeInTheDocument()
  })

  it('una devolución de mostrador (sin origen) se pinta, pero no dice «Tienda»', async () => {
    paquetes.getPurchases.mockResolvedValue({
      data: [{ ...DEVUELTA, origen: undefined }],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    pintar('es')
    expect(await screen.findByText(/^Devuelto por Lupita Prueba/)).toBeInTheDocument()
    expect(screen.queryByText(/Tienda/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
