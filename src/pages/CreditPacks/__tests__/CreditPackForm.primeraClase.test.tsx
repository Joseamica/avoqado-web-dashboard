/**
 * Vigencia desde la primera clase (hz:79185340:D6): un interruptor por paquete, debajo de «Días de Validez». Sin días sale
 * bloqueado; con días se puede prender y manda `validityStartsOnFirstClass: true`. Al editar, vaciar los días lo apaga y manda
 * `validityDays: null`; al crear no manda el campo. Apagado (o un paquete viejo sin el campo), nada cambia.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => ({
  i18n: { t: (k: string, o?: { context?: string }) => (o?.context ? `${k}:${o.context}` : k), i18n: { language: 'es' } },
}))
const paquetes = vi.hoisted(() => ({ getCreditPack: vi.fn(), createCreditPack: vi.fn(), updateCreditPack: vi.fn() }))
const red = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/api', () => ({ default: red }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/multi-select-combobox', () => import('./selectorFingido'))

import CreditPackFormModal from '../CreditPackForm'

// Con la máquina cargada pasan de los 5 s de fábrica.
vi.setConfig({ testTimeout: 30_000 })

const PRODUCTOS = [
  { id: 'p1', name: 'Lagree', price: 0, type: 'CLASS' },
  { id: 'p2', name: 'Shake', price: 80, type: 'FOOD_AND_BEV' },
  { id: 'p3', name: 'Corte', price: 200, type: 'APPOINTMENTS_SERVICE' },
]

function pintar(packId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const envoltura = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return render(<CreditPackFormModal open onClose={() => {}} packId={packId} onSuccess={() => {}} />, { wrapper: envoltura })
}

// Como la lista: «Editar» abre el modal con un paquete, guardar o la ✕ lo cierran. El formulario sigue montado entre aperturas.
let abrirDesdeLista: (id: string) => void = () => {}
function pintarLista() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function Lista() {
    const [abierto, setAbierto] = useState(true)
    const [packId, setPackId] = useState<string | undefined>('pk1')
    abrirDesdeLista = id => {
      setPackId(id)
      setAbierto(true)
    }
    return (
      <QueryClientProvider client={qc}>
        <CreditPackFormModal open={abierto} onClose={() => setAbierto(false)} packId={packId} onSuccess={() => setAbierto(false)} />
      </QueryClientProvider>
    )
  }
  return render(<Lista />)
}
const editar = (id: string) => act(() => abrirDesdeLista(id))
const cerrar = () => fireEvent.click(screen.getByRole('button', { name: 'common:close' }))
const sinFormulario = () => screen.queryByPlaceholderText('form.placeholders.validityDays') === null

const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
const campoDias = () => screen.getByPlaceholderText('form.placeholders.validityDays')
const interruptor = () => screen.getByRole('switch', { name: /^form\.fields\.validityStartsOnFirstClass/ })

async function llenarAlta() {
  fireEvent.click(await screen.findByRole('button', { name: 'elegir Lagree' }))
  fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 10' } })
  fireEvent.change(screen.getByPlaceholderText('form.placeholders.price'), { target: { value: '1000' } })
}

const renglonClase = {
  id: 'i1',
  productId: 'p1',
  quantity: 10,
  unlimited: false,
  product: { id: 'p1', name: 'Lagree', type: 'CLASS', price: 0 },
}
const renglonShake = {
  id: 'i2',
  productId: 'p2',
  quantity: 2,
  unlimited: false,
  product: { id: 'p2', name: 'Shake', type: 'FOOD_AND_BEV', price: 80 },
}

const renglonCita = {
  id: 'i3',
  productId: 'p3',
  quantity: 1,
  unlimited: false,
  product: { id: 'p3', name: 'Corte', type: 'APPOINTMENTS_SERVICE', price: 200 },
}

const paquete = (over: Record<string, unknown> = {}) => ({
  id: 'pk1',
  venueId: 'v1',
  name: 'Paquete 10',
  price: 1000,
  currency: 'MXN',
  active: true,
  displayOrder: 0,
  items: [renglonClase],
  createdAt: '',
  updatedAt: '',
  ...over,
})

beforeEach(() => {
  red.get.mockResolvedValue({ data: { data: PRODUCTOS } })
  paquetes.getCreditPack.mockReset()
  paquetes.createCreditPack.mockReset()
  paquetes.updateCreditPack.mockReset()
  paquetes.createCreditPack.mockResolvedValue({ id: 'nuevo' })
  paquetes.updateCreditPack.mockResolvedValue({ id: 'pk1' })
})

describe('CreditPackForm · vigencia desde la primera clase', () => {
  it('sin días el interruptor sale apagado y bloqueado, con su aviso', async () => {
    pintar()
    await llenarAlta()
    expect(interruptor()).toBeDisabled()
    expect(interruptor()).not.toBeChecked()
    expect(screen.getByText('form.validityStartsOnFirstClassNeedsDays')).toBeInTheDocument()
    expect(screen.getByText('form.validityStartsOnFirstClassHelp')).toBeInTheDocument()
  })

  it('con 30 días se puede prender y al crear manda validityStartsOnFirstClass: true', async () => {
    pintar()
    await llenarAlta()
    fireEvent.change(campoDias(), { target: { value: '30' } })
    expect(interruptor()).toBeEnabled()
    expect(screen.queryByText('form.validityStartsOnFirstClassNeedsDays')).not.toBeInTheDocument()
    fireEvent.click(interruptor())
    expect(interruptor()).toBeChecked()
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.createCreditPack.mock.calls[0][1]
    expect(cuerpo.validityDays).toBe(30)
    expect(cuerpo.validityStartsOnFirstClass).toBe(true)
  })

  it('al crear con el interruptor apagado no manda el campo (nada cambia), con o sin días', async () => {
    pintar()
    await llenarAlta()
    fireEvent.change(campoDias(), { target: { value: '30' } })
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.createCreditPack.mock.calls[0][1]).not.toHaveProperty('validityStartsOnFirstClass')
  })

  it('al crear sin días no manda validityDays (el SERVIDOR no acepta null ahí)', async () => {
    pintar()
    await llenarAlta()
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.createCreditPack.mock.calls[0][1]
    expect(cuerpo.validityDays).toBeUndefined()
    expect(cuerpo).not.toHaveProperty('validityStartsOnFirstClass')
  })

  it('al crear, prender con 30 y borrar los días lo apaga y no manda ninguno de los dos', async () => {
    pintar()
    await llenarAlta()
    fireEvent.change(campoDias(), { target: { value: '30' } })
    fireEvent.click(interruptor())
    fireEvent.change(campoDias(), { target: { value: '' } })
    expect(interruptor()).toBeDisabled()
    expect(interruptor()).not.toBeChecked()
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.createCreditPack.mock.calls[0][1]
    expect(cuerpo.validityDays).toBeUndefined()
    expect(cuerpo).not.toHaveProperty('validityStartsOnFirstClass')
  })

  it('abrir uno ya prendido lo enseña prendido y lo guarda igual', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, validityStartsOnFirstClass: true }))
    pintar('pk1')
    await screen.findByText('Lagree')
    expect(interruptor()).toBeChecked()
    expect(interruptor()).toBeEnabled()
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 10 nuevo' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.updateCreditPack.mock.calls[0][2]
    expect(cuerpo.validityDays).toBe(30)
    expect(cuerpo.validityStartsOnFirstClass).toBe(true)
  })

  it('al editar, borrar los días lo apaga y manda validityDays: null con el interruptor en false', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, validityStartsOnFirstClass: true }))
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(campoDias(), { target: { value: '' } })
    expect(interruptor()).not.toBeChecked()
    expect(interruptor()).toBeDisabled()
    expect(screen.getByText('form.validityStartsOnFirstClassNeedsDays')).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.updateCreditPack.mock.calls[0][2]
    expect(cuerpo).toHaveProperty('validityDays', null)
    expect(cuerpo).toHaveProperty('validityStartsOnFirstClass', false)
  })

  it('al editar, prender el interruptor de un paquete con días lo manda en true', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, validityStartsOnFirstClass: false }))
    pintar('pk1')
    await screen.findByText('Lagree')
    expect(interruptor()).not.toBeChecked()
    fireEvent.click(interruptor())
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('validityStartsOnFirstClass', true)
  })

  it('un SERVIDOR viejo no manda el campo: sale apagado y se guarda apagado', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30 }))
    pintar('pk1')
    await screen.findByText('Lagree')
    expect(interruptor()).not.toBeChecked()
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('validityStartsOnFirstClass', false)
  })

  it('en la segunda apertura, vaciar los días los deja vacíos (no regresa el 30) y manda null', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, validityStartsOnFirstClass: true }))
    pintarLista()
    await screen.findByText('Lagree')
    cerrar()
    await waitFor(() => expect(sinFormulario()).toBe(true))
    editar('pk1')
    await screen.findByText('Lagree')
    expect(campoDias()).toHaveValue(30)
    expect(interruptor()).toBeChecked()
    fireEvent.change(campoDias(), { target: { value: '' } })
    expect(campoDias()).toHaveValue(null)
    expect(interruptor()).not.toBeChecked()
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    const cuerpo = paquetes.updateCreditPack.mock.calls[0][2]
    expect(cuerpo).toHaveProperty('validityDays', null)
    expect(cuerpo).toHaveProperty('validityStartsOnFirstClass', false)
  })

  it('vaciar los días, guardar y reabrir enseña lo que quedó en el SERVIDOR: sin días y apagado', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, validityStartsOnFirstClass: true }))
    pintarLista()
    await screen.findByText('Lagree')
    fireEvent.change(campoDias(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(sinFormulario()).toBe(true))

    paquetes.getCreditPack.mockResolvedValue(paquete({ validityStartsOnFirstClass: false }))
    editar('pk1')
    await screen.findByText('Lagree')
    expect(campoDias()).toHaveValue(null)
    expect(interruptor()).not.toBeChecked()
    expect(interruptor()).toBeDisabled()
  })

  it('un paquete con algo que no es clase agrega «Usar otro crédito del paquete también los empieza»', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, items: [renglonClase, renglonShake] }))
    pintar('pk1')
    await screen.findByText('Shake')
    expect(screen.getByText('form.validityStartsOnFirstClassOtherCredit')).toBeInTheDocument()
  })

  it('una cita también cuenta como algo que no es clase: agrega la línea', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, items: [renglonClase, renglonCita] }))
    pintar('pk1')
    await screen.findByText('Corte')
    expect(screen.getByText('form.validityStartsOnFirstClassOtherCredit')).toBeInTheDocument()
  })

  // hz:05efe1a4:D2: el interruptor, su ayuda y la del Ilimitado hablan de lo que trae el paquete.
  it.each([
    ['clases', [renglonClase], ''],
    ['clases y un shake', [renglonClase, renglonShake], ''],
    ['citas', [renglonCita], ':cita'],
    ['clases y citas', [renglonClase, renglonCita], ':mixto'],
    [
      'un renglón para una clase y una cita',
      [{ ...renglonClase, alsoProductIds: ['p3'], covers: [renglonClase.product, renglonCita.product] }],
      ':mixto',
    ],
  ])('un paquete de %s usa su palabra', async (_caso, items, context) => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, items }))
    pintar('pk1')
    expect(await screen.findByText(`form.validityStartsOnFirstClassHelp${context}`)).toBeInTheDocument()
    expect(screen.getByText(`form.fields.validityStartsOnFirstClass${context}`)).toBeInTheDocument()
  })

  it('la ayuda del Ilimitado habla de SU renglón; sin elegir nada dice las dos', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30, items: [renglonClase, renglonCita] }))
    pintar('pk1')
    expect(await screen.findByText('form.unlimitedHelp')).toBeInTheDocument()
    expect(screen.getByText('form.unlimitedHelp:cita')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'form.fields.addItem' }))
    expect(await screen.findByText('form.unlimitedHelp:mixto')).toBeInTheDocument()
  })

  it('con días negativos el interruptor se apaga también en el estado: al volver a 30 sigue apagado', async () => {
    pintar()
    await llenarAlta()
    fireEvent.change(campoDias(), { target: { value: '30' } })
    fireEvent.click(interruptor())
    expect(interruptor()).toBeChecked()
    fireEvent.change(campoDias(), { target: { value: '-5' } })
    expect(interruptor()).not.toBeChecked()
    expect(interruptor()).toBeDisabled()
    fireEvent.change(campoDias(), { target: { value: '30' } })
    expect(interruptor()).toBeEnabled()
    expect(interruptor()).not.toBeChecked()
  })

  it('un paquete sólo de clases no agrega esa línea', async () => {
    paquetes.getCreditPack.mockResolvedValue(paquete({ validityDays: 30 }))
    pintar('pk1')
    await screen.findByText('Lagree')
    expect(screen.queryByText('form.validityStartsOnFirstClassOtherCredit')).not.toBeInTheDocument()
  })

  it('al crear, elegir algo que no es clase agrega la línea', async () => {
    pintar()
    await llenarAlta()
    expect(screen.queryByText('form.validityStartsOnFirstClassOtherCredit')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'form.fields.addItem' }))
    // La segunda fila: elige el Shake en el buscador de esa fila.
    const elegir = await screen.findAllByRole('button', { name: 'elegir Shake' })
    fireEvent.click(elegir[elegir.length - 1])
    expect(screen.getByText('form.validityStartsOnFirstClassOtherCredit')).toBeInTheDocument()
  })
})
