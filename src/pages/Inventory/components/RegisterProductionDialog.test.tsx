import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { leerCantidad, leerPendientes } from '@/lib/produccionPendiente'
import { RegisterProductionDialog } from './RegisterProductionDialog'

/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en el DASHBOARD: exactamente una vez desde el navegador (Codex r4 #3 y #4).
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

const CONCHA = { id: 'c-concha', name: 'Concha horneada', unit: 'PIECE', currentStock: '-2' }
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
  enLinea = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLinea)
  listRawMaterials.mockImplementation(async (_v: string, { search }: { search?: string }) =>
    pagina(search === 'bol' ? [BOLILLO] : [CONCHA, BOLILLO]),
  )
})
afterEach(() => vi.clearAllMocks())

function abrir() {
  const onOpenChange = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RegisterProductionDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { onOpenChange }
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
    expect(screen.getByText(/Vas a registrar: Concha horneada: 40 piezas/)).toBeInTheDocument()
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
    expect(await screen.findByText(/Tu registro de las 10:42 \(Concha horneada: 40 piezas\) no se confirmó/)).toBeInTheDocument()

    register.mockResolvedValueOnce({ data: { success: true, data: { runId: 'r1', replayed: true } } })
    await userEvent.click(screen.getByRole('button', { name: es.rawMaterials.production.confirmNow }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1]).toEqual(register.mock.calls[0][1])
    await waitFor(() => expect(leerPendientes('v1')).toEqual([]))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.production.alreadyRegistered }))
  })

  it('un rechazo que prueba que no se aplicó (409): sin pendiente, el diálogo sigue abierto con el mensaje del SERVIDOR', async () => {
    register.mockRejectedValueOnce({ response: { status: 409, data: { message: 'Marca «Lo hacemos aquí» en «Concha horneada»' } } })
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
})
