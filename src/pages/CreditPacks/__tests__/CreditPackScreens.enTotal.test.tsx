/**
 * hz:cf6cbc51:D5 · Un renglón para varias clases en la lista de paquetes, en Movimientos y en el aviso al apagar una clase, con los
 * textos reales. Los nombres salen de `covers`: el `product.name` de la lista sólo nombra las que hoy aceptan paquetes (es lo que lee la
 * caja). El paquete se vende mientras quede UNA clase que sirva.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import common from '@/locales/es/common.json'
import creditPacks from '@/locales/es/creditPacks.json'
import creditPacksEn from '@/locales/en/creditPacks.json'

const paquetes = vi.hoisted(() => ({ getCreditPacks: vi.fn(), getTransactions: vi.fn() }))

vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
// La sucursal está en otra zona que la máquina que corre la prueba (la Mac, en el centro; el CI, en UTC).
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Tijuana' } }) }))

import CreditPacks from '../CreditPacks'
import CreditPackTransactionsTab from '../CreditPackTransactions'
import { PaquetesQueDejanDeVenderse } from '../PaquetesQueDejanDeVenderse'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  defaultNS: 'common',
  resources: { es: { common, creditPacks }, en: { creditPacks: creditPacksEn } },
  interpolation: { escapeValue: false },
})

const pintar = (ui: ReactNode) =>
  render(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <TooltipProvider>{ui}</TooltipProvider>
        </QueryClientProvider>
      </I18nextProvider>
    </MemoryRouter>,
  )

const clase = (name: string, over: object = {}) => ({
  id: name.toLowerCase(),
  name,
  type: 'CLASS',
  allowCreditRedemption: true,
  active: true,
  deletedAt: null,
  ...over,
})
const NO_ACEPTA = { allowCreditRedemption: false }
const NO_DISPONIBLE = { active: false }
const seis = () => ['Ashtanga', 'Hatha', 'Prenatal', 'Restaurativo', 'Vinyasa', 'Yin'].map(n => clase(n))

/** Como lo manda el SERVIDOR: de una sola clase, igual que hoy; de varias, además `alsoProductIds` y `covers`. */
const renglon = (clases: ReturnType<typeof clase>[], over: object = {}) => {
  const [primera, ...otras] = clases
  return {
    id: `r-${primera.id}`,
    productId: primera.id,
    product: { ...primera, price: 0, ...(otras.length ? { name: 'EL DE LA CAJA' } : {}) },
    quantity: 8,
    unlimited: false,
    ...(otras.length ? { alsoProductIds: otras.map(c => c.id), covers: clases } : {}),
    ...over,
  }
}
const paquete = (name: string, items: object[], clasesSinPaquetes: string[] = []) => ({
  id: name,
  venueId: 'v1',
  name,
  price: 1000,
  currency: 'MXN',
  active: true,
  displayOrder: 0,
  items,
  clasesSinPaquetes,
  createdAt: '',
  updatedAt: '',
})

describe('Lista de paquetes', () => {
  const fila = async (nombre: string) => within((await screen.findByText(nombre)).closest('tr') as HTMLElement)

  it('lista: «8 en Ashtanga, Hatha y 4 más»; un paquete normal sigue «N producto(s)»', async () => {
    paquetes.getCreditPacks.mockResolvedValue([
      paquete('8 CLASES', [renglon(seis())]),
      paquete('Con shake', [renglon([clase('Yin'), clase('Hatha')], { quantity: 4 }), renglon([clase('Shake')], { quantity: 1 })]),
      paquete('Sin límite', [renglon(seis(), { quantity: 99_999, unlimited: true })]),
      paquete(
        'Normal',
        seis().map(c => renglon([c])),
      ),
    ])
    pintar(<CreditPacks />)
    expect((await fila('8 CLASES')).getByText('8 en Ashtanga, Hatha y 4 más')).toBeInTheDocument()
    expect((await fila('Con shake')).getByText('4 en Hatha o Yin, 1 de Shake')).toBeInTheDocument()
    expect((await fila('Sin límite')).getByText('sin límite en Ashtanga, Hatha y 4 más')).toBeInTheDocument()
    expect((await fila('Normal')).getByText('6 producto(s)')).toBeInTheDocument()
  })

  it('sólo dice «No se vende» si ninguna clase de un renglón sirve; y «Sólo en caja», si ninguna de las que sirven está disponible', async () => {
    paquetes.getCreditPacks.mockResolvedValue([
      paquete('Queda una', [renglon([clase('Hatha', NO_DISPONIBLE), clase('Vinyasa'), clase('Yin', NO_ACEPTA)])]),
      paquete('Ninguna disponible', [renglon([clase('Yin', NO_ACEPTA), clase('Hatha', NO_DISPONIBLE)])]),
      paquete('Ninguna', [renglon([clase('Hatha', NO_ACEPTA), clase('Yin', NO_ACEPTA)])], ['Hatha o Yin']),
    ])
    pintar(<CreditPacks />)
    expect((await fila('Queda una')).queryByText(/No se vende|Sólo en caja/)).not.toBeInTheDocument()
    expect((await fila('Ninguna disponible')).getByText('Sólo en caja')).toBeInTheDocument()
    expect((await fila('Ninguna disponible')).getByText(/: «Hatha» no está disponible\./)).toBeInTheDocument()
    expect((await fila('Ninguna')).getByText('No se vende')).toBeInTheDocument()
    expect((await fila('Ninguna')).getByText(/^Lo frena «Hatha o Yin»:/)).toBeInTheDocument()
  })
})

describe('Movimientos', () => {
  const canje = (id: string, over: object = {}) => ({
    id,
    venueId: 'v1',
    customerId: 'cu1',
    customer: { firstName: 'Ana' },
    type: 'REDEEM',
    quantity: -1,
    creditItemBalance: { product: { id: 'ashtanga', name: 'Ashtanga, Hatha y 4 más' } },
    createdAt: '2027-01-10T18:00:00.000Z',
    ...over,
  })

  it('dice qué clase se usó y cuándo es, a la hora de la sucursal; sin ese dato, el nombre del saldo como hoy', async () => {
    paquetes.getTransactions.mockResolvedValue({
      data: [canje('reserva', { usedFor: { name: 'Yin', startsAt: '2027-01-14T15:00:00.000Z' } }), canje('a mano')],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    })
    pintar(<CreditPackTransactionsTab />)
    expect(await screen.findByText('Yin · 14 ene 2027, 7:00 a.m.')).toBeInTheDocument()
    expect(screen.getByText('Ashtanga, Hatha y 4 más')).toBeInTheDocument()
  })

  it('«Fecha» también va a la hora de la sucursal: lo de anoche a las 11:30 no sale como de hoy', async () => {
    paquetes.getTransactions.mockResolvedValue({
      data: [canje('de noche', { createdAt: '2027-01-11T07:30:00.000Z' })],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    pintar(<CreditPackTransactionsTab />)
    expect(await screen.findByText('10 ene 2027, 11:30 p.m.')).toBeInTheDocument()
  })

  it('lo que ella usó sola dice «Cliente», nunca «reserva»: también puede ser un pedido de la tienda en línea', async () => {
    paquetes.getTransactions.mockResolvedValue({
      data: [canje('de la tienda', { reason: 'Pedido en línea WCMQT' })],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    pintar(<CreditPackTransactionsTab />)
    const fila = (await screen.findByText('Pedido en línea WCMQT')).closest('tr')!
    expect(within(fila).getByText(/^(Cliente|transactions\.columns\.customer)$/)).toBeInTheDocument()
    expect(within(fila).queryByText(/reserva/)).toBeNull()
  })

  it('el crédito que regresa suma: «+1» en verde; el que se gasta, «-1» en rojo', async () => {
    paquetes.getTransactions.mockResolvedValue({
      data: [canje('regresa', { type: 'REFUND', quantity: 1 }), canje('se gasta')],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    })
    pintar(<CreditPackTransactionsTab />)
    expect(await screen.findByText('+1')).toHaveClass('text-green-600')
    expect(screen.getByText('-1')).toHaveClass('text-red-600')
  })
})

describe('Aviso al apagar «Acepta paquetes» en Yin', () => {
  const apagarYin = () => pintar(<PaquetesQueDejanDeVenderse venueId="v1" productId="yin" acepta={false} />)

  it('con otra clase usable: «8 CLASES ya no servirá para Yin…»; si era la única, el aviso de hoy', async () => {
    paquetes.getCreditPacks.mockResolvedValue([
      paquete('8 CLASES', [renglon(seis())]),
      paquete('Sólo Yin', [renglon([clase('Yin')])]),
      paquete('Las demás tampoco', [renglon([clase('Hatha', NO_ACEPTA), clase('Yin'), clase('Vinyasa', { deletedAt: '2026-12-01' })])]),
      paquete('Sin Yin', [renglon([clase('Hatha'), clase('Vinyasa')])]),
    ])
    apagarYin()
    expect(await screen.findByText('«8 CLASES» ya no servirá para Yin mientras esto siga apagado.')).toBeInTheDocument()
    expect(
      screen.getByText('Está en 2 paquetes («Sólo Yin», «Las demás tampoco»): no se venden mientras esto siga apagado.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Sin Yin/)).not.toBeInTheDocument()
  })

  it('en varios, los junta; y si ninguno se deja de vender, no dice nada más', async () => {
    paquetes.getCreditPacks.mockResolvedValue([
      paquete('8 CLASES', [renglon(seis())]),
      // Yin es la primera del renglón, y la otra no está «Disponible»: la caja lo sigue vendiendo.
      paquete('Dúo', [renglon([clase('Yin'), clase('Hatha', NO_DISPONIBLE)])]),
    ])
    apagarYin()
    expect(await screen.findByText('«8 CLASES» y «Dúo» ya no servirán para Yin mientras esto siga apagado.')).toBeInTheDocument()
    expect(screen.queryByText(/no se vende/)).not.toBeInTheDocument()
  })
})

it.each([
  ['es', 'Ya no queda ninguno de Yin.', 'Queda 1 de Yin.', 'Quedan 4 de Yin.'],
  ['en', 'No Yin credits left.', '1 Yin credit left.', '4 Yin credits left.'],
])('«¿Es otro?», en %s: con 0, 1 y 4 dice de cuál quedan', async (lng, ...textos) => {
  const t = i18n.getFixedT(lng, 'creditPacks')
  expect([0, 1, 4].map(count => t('repetido.quedanDe', { count, producto: 'Yin' }))).toEqual(textos)
})
