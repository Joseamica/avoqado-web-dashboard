/**
 * 🔴 DINERO (hz:3d4be3d8:D3): dos personas editan el mismo descuento. Quien prende «Caja» o «Activo» con una pantalla vieja no enciende la regla
 * de la otra ni la pisa con la suya: lee que alguien más lo cambió, y al volver a abrirlo ve lo de hoy y ya puede guardar.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'
import type { Discount, UpdateDiscountRequest } from '@/types/discount'

const svc = vi.hoisted(() => ({ toast: vi.fn(), getDiscount: vi.fn(), updateDiscount: vi.fn(), getDiscountPosDevices: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: svc.toast }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [], productOptions: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [] }),
}))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import DiscountForm from '../DiscountForm'
import DiscountDetail from '../Discounts/DiscountDetail'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

const CRUZADO = 'Alguien más lo cambió mientras lo editabas; vuelve a abrirlo e inténtalo otra vez'
const AVISO = { title: comunes.common.error, description: CRUZADO, variant: 'destructive' }

/** Lo que tiene el SERVIDOR: cada cambio de la regla cambia su huella, y con una huella vieja contesta 409 sin escribir. */
let guardado: Discount
let versiones = 0
const seGuarda = (cambio: object) => {
  guardado = { ...guardado, ...cambio, fingerprint: `h${++versiones}` }
}

beforeEach(() => {
  vi.clearAllMocks()
  svc.getDiscountPosDevices.mockResolvedValue({ supporting: 2, notSupporting: [] })
  svc.getDiscount.mockImplementation(async () => ({ ...guardado }))
  svc.updateDiscount.mockImplementation(async (_v: string, _id: string, { expectedFingerprint, ...cambio }: UpdateDiscountRequest) => {
    if (expectedFingerprint !== undefined && expectedFingerprint !== guardado.fingerprint)
      throw { response: { status: 409, data: { message: CRUZADO } } }
    seGuarda(cambio)
    return { ...guardado }
  })
})
afterEach(cleanup)

const hay = (cambio: Partial<Discount>) => {
  versiones = 0
  guardado = {
    ...({ id: 'd1', venueId: 'v1', name: 'Martes', type: 'PERCENTAGE', value: 20, scope: 'ITEM', targetItemIds: [] } as const),
    ...{ isAutomatic: false, autoApplyInPos: false, active: false, priority: 0, requiresApproval: false, currentUses: 0 },
    ...{ applyBeforeTax: true, modifyTaxBasis: true, isStackable: false, stackPriority: 0, createdAt: '', updatedAt: '' },
  }
  seGuarda(cambio)
}
const pintar = (ruta: string) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/" element={null} />
            <Route path="/:discountId" element={<DiscountDetail />} />
            <Route path="/pagina/:discountId" element={<DiscountForm />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

const tocar = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const caja = () => screen.getByRole('switch', { name: 'Caja' })
const activo = () => screen.getAllByRole('switch').slice(-1)[0]
const abrir = async () => {
  fireEvent.click(await screen.findByRole('button', { name: comunes.edit }))
  for (const paso of ['step2', 'step3', 'step4'] as const) {
    tocar(comunes.next)
    await screen.findByText(es.discounts.wizard[paso].header)
  }
}
/** Lo último que viajó (JSON quita lo que va undefined). */
const viajo = () => JSON.parse(JSON.stringify(svc.updateDiscount.mock.lastCall![2]))

const XY: Partial<Discount> = {
  scope: 'QUANTITY',
  buyQuantity: 2,
  getQuantity: 1,
  getDiscountPercent: 100,
  buyItemIds: ['a'],
  getItemIds: ['b'],
}

describe('con mi pantalla abierta, otra persona guarda y yo prendo un interruptor', () => {
  it.each<[string, Partial<Discount>, Partial<Discount>, () => HTMLElement, object]>([
    [
      'CS-4: vació los productos (= todos); yo, «Caja»',
      { targetItemIds: ['m'], active: true },
      { targetItemIds: [] },
      caja,
      { autoApplyInPos: true },
    ],
    [
      'CS2-3: vació los productos; yo reactivo uno con «Caja»',
      { targetItemIds: ['m'], autoApplyInPos: true },
      { targetItemIds: [] },
      activo,
      { active: true },
    ],
    [
      'CA3-3: vació los productos y lo activó; yo, «Caja»',
      { targetItemIds: ['m'] },
      { targetItemIds: [], active: true },
      caja,
      { autoApplyInPos: true },
    ],
    [
      'CA4-1: eligió uno, con prioridad y «Caja»; yo, «Activo»',
      {},
      { targetItemIds: ['m'], priority: 10, autoApplyInPos: true },
      activo,
      { active: true },
    ],
    ['CA4-2: cambió A/B por C/D; yo, «Activo»', XY, { buyItemIds: ['c'], getItemIds: ['d'] }, activo, { active: true }],
    [
      'CA4-2: lo limitó a un grupo; yo, «Activo»',
      { scope: 'ORDER' },
      { scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' },
      activo,
      { active: true },
    ],
  ])('%s', async (_caso, deAntes, suyo, interruptor, mio) => {
    hay(deAntes)
    pintar('/d1')
    await abrir()
    seGuarda(suyo)
    const suya = guardado

    // Dos veces: con la misma pantalla, el segundo intento tampoco impone la regla vieja.
    fireEvent.click(interruptor())
    for (const intento of [1, 2]) {
      tocar(comunes.save)
      await waitFor(() => expect(svc.toast.mock.calls).toEqual(Array(intento).fill([AVISO])))
      expect(viajo()).toEqual({ ...mio, expectedFingerprint: 'h1' })
      expect(guardado).toBe(suya)
      expect(interruptor()).toBeChecked() // lo que escribió sigue ahí
    }

    // Cierra y vuelve a abrirlo: ya es lo de hoy.
    tocar(comunes.cancel)
    await waitFor(() => expect(svc.getDiscount).toHaveBeenCalledTimes(2))
    await abrir()
    expect(caja().getAttribute('aria-checked')).toBe(String(suya.autoApplyInPos))
    expect(interruptor()).not.toBeChecked()
    fireEvent.click(interruptor())
    tocar(comunes.save)
    await waitFor(() => expect(guardado).toMatchObject({ ...suyo, ...mio }))
    expect(viajo()).toEqual({ ...mio, expectedFingerprint: 'h2' })
    expect(svc.toast).toHaveBeenLastCalledWith({ title: es.discounts.toasts.updateSuccess })
  })
})

// El asistente se llena con lo que trae esa lectura: si llega con él abierto, lo que la persona escribió se borra (Codex r5, CA5-4).
describe('volver a leer el descuento no borra lo que se escribe', () => {
  it('🔴 tras cerrar, «Editar» espera a que llegue lo de hoy', async () => {
    hay({})
    pintar('/d1')
    await abrir()
    let llega = (_d: Discount) => {}
    svc.getDiscount.mockReturnValueOnce(new Promise<Discount>(ok => (llega = ok)))
    tocar(comunes.cancel)
    const editar = await screen.findByRole('button', { name: comunes.edit })
    expect(editar).toBeDisabled()
    llega(guardado)
    await waitFor(() => expect(editar).toBeEnabled())
  })

  it('🔴 con el asistente abierto, regresar a la pestaña tras una venta no lo regresa al primer paso', async () => {
    hay({})
    pintar('/d1')
    await abrir()
    fireEvent.click(caja())
    guardado = { ...guardado, currentUses: 1 }
    window.dispatchEvent(new Event('visibilitychange'))
    await new Promise(listo => setTimeout(listo, 50))
    expect(caja()).toBeChecked()
    tocar(comunes.cancel)
    await waitFor(() => expect(svc.getDiscount).toHaveBeenCalledTimes(2))
  })
})

// La página manda el formulario entero, así que con una pantalla vieja pisaría todo.
describe('en la página de editar', () => {
  const abrirPagina = async (cambio: Partial<Discount>) => {
    hay(cambio)
    pintar('/pagina/d1')
    return screen.findByRole('switch', { name: 'Caja' })
  }

  it.each([
    ['«Activo»', {}, () => screen.getByRole('button', { name: es.discounts.status.inactive })],
    ['«Caja»', { active: true }, caja],
  ])('prender %s con la regla ya cambiada: el aviso, y nada se guarda', async (_cual, deAntes, interruptor) => {
    await abrirPagina(deAntes)
    seGuarda({ targetItemIds: ['m'] })
    const suya = guardado
    fireEvent.click(interruptor())
    tocar(es.discounts.actions.save)
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(AVISO))
    expect(guardado).toBe(suya)
  })

  it('sin prender ninguno, no manda la huella', async () => {
    await abrirPagina({ active: true, autoApplyInPos: true })
    tocar(es.discounts.actions.save)
    await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalled())
    expect(viajo()).not.toHaveProperty('expectedFingerprint')
  })
})
