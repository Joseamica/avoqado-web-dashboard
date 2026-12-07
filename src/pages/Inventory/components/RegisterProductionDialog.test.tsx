import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { guardarPendiente, leerCantidad, leerPendientes, VENTANA_DE_ENVIO_MS } from '@/lib/produccionPendiente'
import { RegisterProductionDialog } from './RegisterProductionDialog'

/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en el DASHBOARD: exactamente una vez desde el navegador (Codex r4 #3 y #4, y la
 * auditoría de código r1: #3, #4, #9, #10 y #12).
 */
const makeT = (bundle: object) => (key: string | string[], opts?: Record<string, unknown>) => {
  if (typeof key !== 'string') return String(key)
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], bundle)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
const t = makeT(es)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: () => 'piezas' }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: () => '10:42' }) }))
const listRawMaterials = vi.fn()
const register = vi.fn()
vi.mock('@/services/inventory.service', async importOriginal => {
  const mod = await importOriginal<typeof import('@/services/inventory.service')>()
  return {
    ...mod,
    productionApi: {
      listRawMaterials: (...a: unknown[]) => listRawMaterials(...a),
      register: (...a: unknown[]) => register(...a),
    },
  }
})

const CONCHA = { id: 'c-concha', name: 'Concha horneada', sku: 'CH-001', unit: 'PIECE', currentStock: '-2' }
const BOLILLO = { id: 'c-bolillo', name: 'Bolillo horneado', unit: 'PIECE', currentStock: '0' }
const pagina = (items: unknown[]) => ({ data: { success: true, data: { items, total: items.length, hasMore: false, nextOffset: null } } })

// `src/test/setup.ts` deja localStorage vacío de comportamiento: aquí guarda en memoria.
const memoria = new Map<string, string>()
let enLinea = true
beforeEach(() => {
  memoria.clear()
  vi.mocked(localStorage.getItem).mockImplementation(k => memoria.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void memoria.set(k, String(v)))
  vi.mocked(localStorage.removeItem).mockImplementation(k => void memoria.delete(k))
  Object.defineProperty(localStorage, 'length', { configurable: true, get: () => memoria.size })
  Object.defineProperty(localStorage, 'key', { configurable: true, value: (i: number) => [...memoria.keys()][i] ?? null })
  enLinea = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLinea)
  listRawMaterials.mockImplementation(async (_v: string, { search }: { search?: string }) =>
    pagina(search === 'bol' ? [BOLILLO] : [CONCHA, BOLILLO]),
  )
})
afterEach(() => {
  vi.clearAllMocks()
  onlineManager.setOnline(true)
})

function abrir() {
  const onOpenChange = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RegisterProductionDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { onOpenChange, qc }
}
const cantidadDe = (nombre: string) => screen.getByLabelText(`Cantidad de ${nombre}`)
const boton = () => screen.getByRole('button', { name: es.rawMaterials.production.submit })

describe('leerCantidad', () => {
  it.each([
    ['', ''],
    ['40', 40],
    ['1.5', 1.5],
    ['0.125', 0.125],
    ['0', null],
    ['-3', null],
    ['1.2345', null],
    ['abc', null],
    ['1000000', null],
  ])('«%s» → %s', (texto, esperado) => expect(leerCantidad(texto)).toBe(esperado))
})

describe('RegisterProductionDialog', () => {
  it('registra 40 conchas con una clave guardada ANTES de mandar, y al confirmar la quita y cierra', async () => {
    let pendienteAlMandar: unknown[] = []
    register.mockImplementation(async () => {
      pendienteAlMandar = leerPendientes('v1')
      return { data: { success: true, data: { runId: 'r1', replayed: false } } }
    })
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    // «antes → después»: venía en −2, quedan 38 (spec-b, Codex código r1 #10).
    expect(screen.getByText(/Vas a registrar: Concha horneada: 40 piezas \(quedarán cerca de 38 piezas\)/)).toBeInTheDocument()
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const [venueId, cuerpo] = register.mock.calls[0]
    expect(venueId).toBe('v1')
    expect(cuerpo).toEqual({
      idempotencyKey: expect.stringMatching(/^prod-[0-9a-f-]{36}$/),
      items: [{ rawMaterialId: 'c-concha', quantity: 40 }],
    })
    expect(pendienteAlMandar).toHaveLength(1)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(leerPendientes('v1')).toEqual([])
  })

  it('«quedarán» usa el saldo que la lista ya trajo, no el de cuando se tecleó (Codex código r2 #4)', async () => {
    const { qc } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    expect(screen.getByText(/quedarán cerca de 38 piezas/)).toBeInTheDocument()
    // La CAJERA vende una concha: la lista se refresca con −3.
    listRawMaterials.mockImplementation(async () => pagina([{ ...CONCHA, currentStock: '-3' }, BOLILLO]))
    await qc.invalidateQueries()
    await waitFor(() => expect(screen.getByText(/quedarán cerca de 37 piezas/)).toBeInTheDocument())
  })

  it('sin red al tocar: no manda, no guarda pendiente y lo dice', async () => {
    enLinea = false
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    expect(register).not.toHaveBeenCalled()
    expect(leerPendientes('v1')).toEqual([])
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.production.offline }))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('respuesta perdida: queda el aviso, y «Confirmar ahora» reenvía la MISMA clave', async () => {
    register.mockRejectedValueOnce({ message: 'Network Error' })
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const clave = register.mock.calls[0][1].idempotencyKey
    await waitFor(() => expect(leerPendientes('v1').map(p => p.clave)).toEqual([clave]))
    expect(leerPendientes('v1')[0].enviando).toBeUndefined()
    expect(await screen.findByText(/Tu registro de las 10:42 \(Concha horneada: 40 piezas\) no se confirmó/)).toBeInTheDocument()

    register.mockResolvedValueOnce({ data: { success: true, data: { runId: 'r1', replayed: true } } })
    await userEvent.click(screen.getByRole('button', { name: es.rawMaterials.production.confirmNow }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1]).toEqual(register.mock.calls[0][1])
    await waitFor(() => expect(leerPendientes('v1')).toEqual([]))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.production.alreadyRegistered }))
  })

  it('un rechazo que prueba que no se aplicó (409): sin pendiente, el diálogo sigue abierto con el mensaje del SERVIDOR', async () => {
    register.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Marca «Lo hacemos aquí» en «Concha horneada»', code: 'NOT_PRODUCED_IN_HOUSE' } },
    })
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Lo hacemos aquí/) })),
    )
    expect(leerPendientes('v1')).toEqual([])
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('lo capturado se conserva aunque la búsqueda lo saque de la lista', async () => {
    register.mockResolvedValue({ data: { success: true, data: { runId: 'r1', replayed: false } } })
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    const buscador = screen.getByPlaceholderText(es.rawMaterials.production.search)
    await userEvent.type(buscador, 'bol')
    await waitFor(() => expect(screen.queryByLabelText('Cantidad de Concha horneada')).not.toBeInTheDocument())
    expect(buscador).toHaveFocus()
    fireEvent.change(cantidadDe('Bolillo horneado'), { target: { value: '12' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][1].items).toEqual([
      { rawMaterialId: 'c-concha', quantity: 40 },
      { rawMaterialId: 'c-bolillo', quantity: 12 },
    ])
  })

  it('una cantidad inválida no deja registrar y dice por qué', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '1.2345' } })
    expect(boton()).toBeDisabled()
    expect(screen.getByText(es.rawMaterials.production.invalidQuantity)).toBeInTheDocument()
  })

  it('sin insumos «Lo hacemos aquí»: explica cómo marcarlos', async () => {
    listRawMaterials.mockResolvedValue(pagina([]))
    abrir()
    expect(await screen.findByText(es.rawMaterials.production.empty)).toBeInTheDocument()
  })

  it('sin red y sin lista todavía: dice «sin conexión», no «no tienes nada marcado» (Codex código r1 #10)', async () => {
    onlineManager.setOnline(false)
    abrir()
    expect(await screen.findByText(es.rawMaterials.production.listOffline)).toBeInTheDocument()
    expect(screen.queryByText(es.rawMaterials.production.empty)).not.toBeInTheDocument()
  })

  it('enseña el SKU para distinguir dos insumos con el mismo nombre (Codex código r1 #9)', async () => {
    abrir()
    expect(await screen.findByText('SKU CH-001')).toBeInTheDocument()
  })

  it('un 409 sin código (no es un rechazo de producción): la duda se queda (Codex código r1 #4)', async () => {
    register.mockRejectedValueOnce({ response: { status: 404, data: '<html>Cannot POST</html>' } })
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(leerPendientes('v1')).toHaveLength(1)
  })

  it('un 2xx sin el comprobante de la corrida: la duda se queda (Codex código r1 #4)', async () => {
    register.mockResolvedValueOnce({ data: { success: true, data: {} } })
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: es.rawMaterials.production.notConfirmed })),
    )
    expect(leerPendientes('v1')).toHaveLength(1)
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.production.registered }))
  })

  it('si el navegador no puede guardar la clave: no manda, lo dice, y al liberar espacio se puede volver a tocar (Codex código r1 #12)', async () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('lleno', 'QuotaExceededError')
    })
    register.mockResolvedValue({ data: { success: true, data: { runId: 'r1', replayed: false } } })
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    expect(register).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: es.rawMaterials.production.storageFailed }))

    vi.mocked(localStorage.setItem).mockImplementation((k, v) => void memoria.set(k, String(v)))
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
  })

  it('un registro en camino en OTRA pestaña: se ve «va en camino», sin «Confirmar» ni «Descartar», y no deja registrar otro (Codex código r1 #3)', async () => {
    guardarPendiente('v1', {
      clave: 'prod-otra-pestana',
      hora: new Date().toISOString(),
      items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: 40 }],
      enviando: new Date().toISOString(),
    })
    abrir()
    expect(await screen.findByText(/Tu registro de las 10:42 \(Concha horneada: 40 piezas\) va en camino/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: es.rawMaterials.production.confirmNow })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: es.rawMaterials.production.discard })).not.toBeInTheDocument()
    fireEvent.change(await screen.findByLabelText('Cantidad de Bolillo horneado'), { target: { value: '12' } })
    expect(boton()).toBeDisabled()
  })

  it('un envío que quedó a medias (la pestaña se cerró): pasada la ventana sale «no se confirmó» con su clave (Codex código r1 #3)', async () => {
    guardarPendiente('v1', {
      clave: 'prod-pestana-cerrada',
      hora: new Date().toISOString(),
      items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: 40 }],
      enviando: new Date(Date.now() - VENTANA_DE_ENVIO_MS - 1000).toISOString(),
    })
    register.mockResolvedValueOnce({ data: { success: true, data: { runId: 'r1', replayed: true } } })
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: es.rawMaterials.production.confirmNow }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][1].idempotencyKey).toBe('prod-pestana-cerrada')
    await waitFor(() => expect(leerPendientes('v1')).toEqual([]))
  })
})
