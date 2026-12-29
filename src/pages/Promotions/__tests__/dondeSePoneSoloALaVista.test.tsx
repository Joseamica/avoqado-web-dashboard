/** hz:3d4be3d8:D3: lo que se lee de cada descuento en la lista y en la ficha: dónde se pone solo, a qué se aplica, cuándo y cuántas veces. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'

const svc = vi.hoisted(() => ({ getDiscounts: vi.fn(), getDiscount: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('../components/DiscountWizard', () => ({ DiscountWizard: () => null }))
vi.mock('../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ productOptions: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [] }),
}))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import Discounts from '../Discounts'
import DiscountDetail from '../Discounts/DiscountDetail'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

const pintar = (ruta: string) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/" element={<Discounts />} />
            <Route path="/:discountId" element={<DiscountDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

const descuento = (name: string, donde: { autoApplyInPos?: boolean; isAutomatic: boolean }) => ({
  id: name,
  name,
  type: 'PERCENTAGE',
  value: 20,
  scope: 'ITEM',
  active: true,
  priority: 0,
  currentUses: 0,
  ...donde,
})

const CASOS = [
  [descuento('En las dos', { autoApplyInPos: true, isAutomatic: true }), 'Caja · Tienda en línea'],
  [descuento('En la caja', { autoApplyInPos: true, isAutomatic: false }), 'Caja'],
  // Uno de antes, contra un SERVIDOR que todavía no manda `autoApplyInPos`.
  [descuento('En línea', { isAutomatic: true }), 'Tienda en línea'],
  [descuento('En ninguna', { autoApplyInPos: false, isAutomatic: false }), null],
] as const

afterEach(cleanup)

it('la lista marca dónde se pone solo cada uno, y no marca al que escoge el equipo', async () => {
  svc.getDiscounts.mockResolvedValue({ data: CASOS.map(([d]) => d), meta: { totalCount: CASOS.length } })
  pintar('/')
  for (const [d, donde] of CASOS) {
    const fila = (await screen.findByText(d.name)).closest('tr')!
    if (donde) expect(within(fila).getByText(`Se pone solo: ${donde}`)).toBeInTheDocument()
    else expect(within(fila).queryByText(/Se pone solo/)).toBeNull()
  }
})

it.each(CASOS)('la ficha lo dice: $name', async (d, donde) => {
  svc.getDiscount.mockResolvedValue(d)
  pintar(`/${encodeURIComponent(d.id)}`)
  fireEvent.click(await screen.findByRole('button', { name: es.discounts.detail.tabs.config }))
  const pregunta = await screen.findByText('¿Dónde se pone solo?')
  expect(pregunta.parentElement).toHaveTextContent(donde ?? 'En ningún lado')
})

const uno = (cambio: object) => ({ ...descuento('Martes', { isAutomatic: false }), targetItemIds: ['p1'], ...cambio })
/** El renglón de la lista. */
const enLaLista = async (cambio: object) => {
  svc.getDiscounts.mockResolvedValue({ data: [uno(cambio)], meta: { totalCount: 1 } })
  pintar('/')
  return within((await screen.findByText('Martes')).closest('tr')!)
}
/** Una pestaña de la ficha. */
const enLaFicha = async (cambio: object, pestana: keyof typeof es.discounts.detail.tabs) => {
  svc.getDiscount.mockResolvedValue(uno(cambio))
  pintar('/Martes')
  fireEvent.click(await screen.findByRole('button', { name: es.discounts.detail.tabs[pestana] }))
}

// Sin productos elegidos rebaja todos: decir «Productos Específicos» era falso.
it.each([
  ['sin productos elegidos', { targetItemIds: [] }, 'Todos los productos', 'Productos Específicos'],
  ['con productos elegidos', {}, 'Productos Específicos', 'Todos los productos'],
])('a qué se aplica, %s: lo mismo en la lista y en la ficha', async (_caso, cambio, dice, noDice) => {
  const fila = await enLaLista(cambio)
  expect(fila.getByText(dice)).toBeInTheDocument()
  expect(fila.queryByText(noDice)).toBeNull()
  cleanup()
  await enLaFicha(cambio, 'scope')
  expect(screen.getByText(dice)).toBeInTheDocument()
  expect(screen.queryByText(noDice)).toBeNull()
})

it.each([
  ['nada', {}, 'Siempre válido'],
  ['los siete días', { daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }, 'Siempre válido'],
  ['sólo días', { daysOfWeek: [4, 2] }, 'Mar, Jue'],
  ['sólo horas', { timeFrom: '16:00', timeUntil: '20:00' }, '16:00 - 20:00'],
  ['días y horas', { daysOfWeek: [2], timeFrom: '16:00', timeUntil: '20:00' }, 'Mar · 16:00 - 20:00'],
  ['fecha y días', { validUntil: '2026-12-21T05:59:59.999Z', daysOfWeek: [2] }, 'Hasta 20/12/2026 · Mar'],
])('la lista dice cuándo vale con %s', async (_caso, cambio, dice) => {
  expect((await enLaLista(cambio)).getByText(dice)).toBeInTheDocument()
})

it.each([
  [{ currentUses: 0 }, '0 usos'],
  [{ currentUses: 1 }, '1 uso'],
  [{ currentUses: 1, maxTotalUses: 5 }, '1 / 5 usos'],
  [{ currentUses: 0, maxTotalUses: 1 }, '0 / 1 uso'],
  // En español, un millón exacto pide su propia forma (`_many`): sin ella salía en inglés.
  [{ currentUses: 1_000_000 }, '1000000 usos'],
  [{ currentUses: 1, maxTotalUses: 1_000_000 }, '1 / 1000000 usos'],
])('la lista cuenta los usos en singular o plural: %o', async (cambio, dice) => {
  expect((await enLaLista(cambio)).getByText(dice)).toBeInTheDocument()
})

// Con sólo días u horas, «Siempre válido» era falso.
it.each([
  ['nada', {}, 'Sin fecha de inicio', 'Sin fecha de fin'],
  ['sólo días y horas', { daysOfWeek: [2], timeFrom: '16:00', timeUntil: '20:00' }, 'Sin fecha de inicio', 'Sin fecha de fin'],
  ['sólo hasta', { validUntil: '2026-12-21T05:59:59.999Z' }, 'Sin fecha de inicio', '2026'],
])('las reglas de la ficha dicen sus fechas con %s', async (_caso, cambio, desde, hasta) => {
  await enLaFicha(cambio, 'rules')
  expect(screen.getByText(es.discounts.form.fields.validFrom).parentElement).toHaveTextContent(desde)
  expect(screen.getByText(es.discounts.form.fields.validUntil).parentElement).toHaveTextContent(hasta)
  expect(screen.queryByText('Siempre válido')).toBeNull()
})

it('un máximo de $0 no rebaja nada: la ficha no dice «Sin límite»', async () => {
  await enLaFicha({ maxDiscountAmount: 0 }, 'rules')
  expect(screen.getByText(es.discounts.form.fields.maxDiscountAmount).parentElement).toHaveTextContent('$0.00')
})
