/**
 * Máximo por cliente (hz:bfb358f8:D1): al editar, vaciar el campo manda `maxPerCustomer: null` y el SERVIDOR quita el límite
 * (`undefined` no viaja en el PATCH y conservaba el de antes). Al crear, vacío no manda el campo (el SERVIDOR no acepta null ahí).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => ({
  i18n: { t: (k: string) => k, i18n: { language: 'es' } },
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

function pintar(packId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const envoltura = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return render(<CreditPackFormModal open onClose={() => {}} packId={packId} onSuccess={() => {}} />, { wrapper: envoltura })
}

// Como la lista: «Editar» abre el modal con un paquete, guardar o la ✕ lo cierran.
let abrirDesdeLista: (id: string) => void = () => {}
function pintarLista(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }), abiertoAlEntrar = true) {
  function Lista() {
    const [abierto, setAbierto] = useState(abiertoAlEntrar)
    // Como la página: abierto al entrar es «Editar pk1»; cerrado, todavía no hay paquete elegido.
    const [packId, setPackId] = useState<string | undefined>(abiertoAlEntrar ? 'pk1' : undefined)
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
const sinFormulario = () => screen.queryByPlaceholderText('form.placeholders.maxPerCustomer') === null
function diferida() {
  let entregar: (v: unknown) => void = () => {}
  const promesa = new Promise(r => (entregar = r))
  return { promesa, entregar: (v: unknown) => act(() => entregar(v)) }
}

const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
const campoMaximo = () => screen.getByPlaceholderText('form.placeholders.maxPerCustomer')

const paqueteConMaximo = (maxPerCustomer: number | null) => ({
  id: 'pk1',
  venueId: 'v1',
  name: 'Paquete 10',
  price: 1000,
  currency: 'MXN',
  maxPerCustomer,
  active: true,
  displayOrder: 0,
  items: [{ id: 'i1', productId: 'p1', quantity: 10, unlimited: false, product: { id: 'p1', name: 'Lagree', type: 'CLASS', price: 0 } }],
  createdAt: '',
  updatedAt: '',
})

beforeEach(() => {
  red.get.mockResolvedValue({ data: { data: [{ id: 'p1', name: 'Lagree', price: 0 }] } })
  paquetes.getCreditPack.mockReset()
  paquetes.createCreditPack.mockReset()
  paquetes.updateCreditPack.mockReset()
  paquetes.createCreditPack.mockResolvedValue({ id: 'nuevo' })
  paquetes.updateCreditPack.mockResolvedValue({ id: 'pk1' })
})

describe('CreditPackForm · máximo por cliente', () => {
  it('al editar, vaciar el máximo manda maxPerCustomer: null', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintar('pk1')
    await screen.findByText('Lagree')
    expect(campoMaximo()).toHaveValue(1)
    fireEvent.change(campoMaximo(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('maxPerCustomer', null)
  })

  it('al editar, cambiar el máximo a 2 manda 2', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(campoMaximo(), { target: { value: '2' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('maxPerCustomer', 2)
  })

  it('al editar sin tocar el máximo, lo manda como estaba', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 10 nuevo' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('maxPerCustomer', 1)
  })

  it('escribir 0 no guarda y avisa junto al campo (antes quitaba el máximo en silencio)', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(campoMaximo(), { target: { value: '0' } })
    guardar()
    expect(await screen.findByText('form.validation.maxPerCustomerPositive')).toBeInTheDocument()
    expect(paquetes.updateCreditPack).not.toHaveBeenCalled()
  })

  it('al reabrir el paquete recién guardado no enseña el máximo viejo mientras carga', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(null))
    pintarLista()
    await screen.findByText('Lagree')
    fireEvent.change(campoMaximo(), { target: { value: '2' } })
    guardar()
    await waitFor(() => expect(sinFormulario()).toBe(true))
    expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1)

    const lectura = diferida()
    paquetes.getCreditPack.mockReturnValue(lectura.promesa)
    editar('pk1')
    // Mientras llega la lectura nueva no hay formulario (ni «Guardar» habilitado) con el máximo vacío de antes.
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(2))
    expect(sinFormulario()).toBe(true)
    lectura.entregar(paqueteConMaximo(2))
    await waitFor(() => expect(campoMaximo()).toHaveValue(2))
  })

  it('vaciar, guardar y reabrir enseña el campo vacío, como quedó en el SERVIDOR (no el 1 de antes)', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintarLista()
    await screen.findByText('Lagree')
    fireEvent.change(campoMaximo(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(sinFormulario()).toBe(true))

    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(null))
    editar('pk1')
    await screen.findByText('Lagree')
    expect(campoMaximo()).toHaveValue(null)
  })

  it('en la segunda apertura, vaciar el campo lo deja vacío (no regresa el 1)', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    pintarLista()
    await screen.findByText('Lagree')
    cerrar()
    await waitFor(() => expect(sinFormulario()).toBe(true))
    editar('pk1')
    await screen.findByText('Lagree')
    expect(campoMaximo()).toHaveValue(1)
    fireEvent.change(campoMaximo(), { target: { value: '' } })
    expect(campoMaximo()).toHaveValue(null)
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('maxPerCustomer', null)
  })

  // Antes se podía cerrar a media guardada y abrir otro paquete: la respuesta del primero cerraba el segundo (hz:fefe1a4f:D4).
  it('mientras guarda no se cierra, y al volver a abrirlo lo lee otra vez (Codex r2 #1)', async () => {
    paquetes.getCreditPack.mockImplementation((_v: string, id: string) => Promise.resolve({ ...paqueteConMaximo(1), id }))
    const guardado = diferida()
    paquetes.updateCreditPack.mockReturnValue(guardado.promesa)
    pintarLista()
    await screen.findByText('Lagree')
    fireEvent.change(campoMaximo(), { target: { value: '2' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    cerrar()
    expect(campoMaximo()).toHaveValue(2)
    guardado.entregar({ id: 'pk1' })
    await waitFor(() => expect(sinFormulario()).toBe(true))

    const lectura = diferida()
    paquetes.getCreditPack.mockReturnValue(lectura.promesa)
    const lecturasAntes = paquetes.getCreditPack.mock.calls.length
    editar('pk1')
    await waitFor(() => expect(paquetes.getCreditPack.mock.calls.length).toBe(lecturasAntes + 1))
    expect(paquetes.getCreditPack.mock.lastCall?.[1]).toBe('pk1')
    expect(sinFormulario()).toBe(true)
    lectura.entregar(paqueteConMaximo(2))
    await waitFor(() => expect(campoMaximo()).toHaveValue(2))
  })

  it('al salir de la página y volver, la copia de la visita anterior no se pinta (Codex r3 #2)', async () => {
    paquetes.getCreditPack.mockResolvedValue(paqueteConMaximo(1))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const primera = pintarLista(qc)
    await screen.findByText('Lagree')
    primera.unmount() // «Atrás» con el modal abierto: la página se va y la caché se queda.

    const lectura = diferida()
    paquetes.getCreditPack.mockReturnValue(lectura.promesa)
    pintarLista(qc, false)
    editar('pk1')
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(2))
    expect(sinFormulario()).toBe(true)
    lectura.entregar(paqueteConMaximo(null))
    await screen.findByText('Lagree')
    expect(campoMaximo()).toHaveValue(null)
  })

  it('al reabrir con una lectura de antes todavía en camino, lee otra vez y no usa la vieja (Codex r4 #1)', async () => {
    const vieja = diferida()
    const nueva = diferida()
    paquetes.getCreditPack.mockReturnValueOnce(vieja.promesa).mockReturnValueOnce(nueva.promesa)
    pintarLista()
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(1))
    cerrar()
    await waitFor(() => expect(sinFormulario()).toBe(true))
    editar('pk1')
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(2))
    nueva.entregar(paqueteConMaximo(2))
    await waitFor(() => expect(campoMaximo()).toHaveValue(2))
    vieja.entregar(paqueteConMaximo(1))
    await act(async () => {})
    expect(campoMaximo()).toHaveValue(2)
  })

  it('si el reloj de la computadora se atrasa mientras lee, el formulario no se queda trabado (Codex r4 #2)', async () => {
    const reloj = vi.spyOn(Date, 'now').mockReturnValue(2_000_000_000_000)
    try {
      const lectura = diferida()
      paquetes.getCreditPack.mockReturnValue(lectura.promesa)
      pintar('pk1')
      await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(1))
      reloj.mockReturnValue(1_999_999_000_000)
      lectura.entregar(paqueteConMaximo(1))
      await waitFor(() => expect(campoMaximo()).toHaveValue(1))
    } finally {
      reloj.mockRestore()
    }
  })

  it('mientras lee, el aviso de carga queda dentro de la ventana y la ✕ se puede tocar (Codex r5 #1)', async () => {
    paquetes.getCreditPack.mockReturnValue(diferida().promesa)
    pintar('pk1')
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('status')).toHaveTextContent('loading')
    // La pantalla de carga de toda la app (fija, encima de todo) taparía la ✕ si el SERVIDOR no contesta.
    expect(document.querySelector('.loading-screen')).toBeNull()
    expect(screen.getByRole('button', { name: 'common:close' })).toBeEnabled()
  })

  it('si falla la lectura de otro paquete, el título no se queda con el nombre del anterior (Codex r5 #2)', async () => {
    paquetes.getCreditPack.mockResolvedValueOnce(paqueteConMaximo(1)).mockRejectedValueOnce(new Error('sin red'))
    pintarLista()
    await screen.findByText('Lagree')
    expect(screen.getAllByText('Paquete 10').length).toBeGreaterThan(0)
    cerrar()
    await waitFor(() => expect(sinFormulario()).toBe(true))
    editar('pk2')
    await waitFor(() => expect(paquetes.getCreditPack).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(screen.queryByText('Paquete 10')).toBeNull()
    expect(screen.getByRole('heading', { name: 'edit.title' })).toBeInTheDocument()
  })

  it('al abrir otro paquete nunca se pinta, ni un instante, el nombre del anterior (Codex r6 #1)', async () => {
    paquetes.getCreditPack.mockImplementation((_v: string, id: string) =>
      Promise.resolve({ ...paqueteConMaximo(1), id, name: id === 'pk1' ? 'Paquete A' : 'Paquete B' }),
    )
    pintarLista()
    await screen.findByRole('heading', { name: 'Paquete A' })
    cerrar()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Paquete A' })).toBeNull())

    // Cada texto que llega a la pantalla, aunque dure un solo cuadro.
    const pintados: string[] = []
    const observador = new MutationObserver(registros =>
      registros.forEach(r => {
        if (r.oldValue) pintados.push(r.oldValue)
        r.addedNodes.forEach(n => pintados.push(n.textContent ?? ''))
        r.removedNodes.forEach(n => pintados.push(n.textContent ?? ''))
      }),
    )
    observador.observe(document.body, { subtree: true, childList: true, characterData: true, characterDataOldValue: true })
    editar('pk2')
    await screen.findByRole('heading', { name: 'Paquete B' })
    cerrar()
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Paquete B' })).toBeNull())
    // «Crear» después de editar tampoco enseña el paquete anterior.
    editar(undefined as unknown as string)
    await screen.findAllByRole('heading', { name: 'create.title' })
    await act(async () => {})
    observador.disconnect()
    expect(pintados.filter(t => t.includes('Paquete A'))).toEqual([])
    expect(pintados.filter(t => t.includes('Paquete B') && !t.includes('Paquete A')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Paquete B')).toBeNull()
  })

  it('al crear con el máximo vacío no manda el campo', async () => {
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'elegir Lagree' }))
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 5' } })
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.price'), { target: { value: '500' } })
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.createCreditPack.mock.calls[0][1].maxPerCustomer).toBeUndefined()
  })

  it('al crear con máximo 3 lo manda', async () => {
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'elegir Lagree' }))
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 5' } })
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.price'), { target: { value: '500' } })
    fireEvent.change(campoMaximo(), { target: { value: '3' } })
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.createCreditPack.mock.calls[0][1]).toHaveProperty('maxPerCustomer', 3)
  })
})

// hz:e8c8a280:D1: la descripción sigue el mismo trato que el máximo.
describe('CreditPackForm · descripción', () => {
  const conDescripcion = () => ({ ...paqueteConMaximo(null), description: 'Diez clases' })
  const campo = () => screen.getByDisplayValue('Diez clases')

  it('al editar, vaciarla manda description: null', async () => {
    paquetes.getCreditPack.mockResolvedValue(conDescripcion())
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(campo(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('description', null)
  })

  it('al editar, con texto manda el texto', async () => {
    paquetes.getCreditPack.mockResolvedValue(conDescripcion())
    pintar('pk1')
    await screen.findByText('Lagree')
    fireEvent.change(campo(), { target: { value: 'Ocho clases' } })
    guardar()
    await waitFor(() => expect(paquetes.updateCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.updateCreditPack.mock.calls[0][2]).toHaveProperty('description', 'Ocho clases')
  })

  it('al crear sin descripción no manda null', async () => {
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'elegir Lagree' }))
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.name'), { target: { value: 'Paquete 5' } })
    fireEvent.change(screen.getByPlaceholderText('form.placeholders.price'), { target: { value: '500' } })
    guardar()
    await waitFor(() => expect(paquetes.createCreditPack).toHaveBeenCalledTimes(1))
    expect(paquetes.createCreditPack.mock.calls[0][1].description).toBeUndefined()
  })
})
