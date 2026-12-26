import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import esCommon from '@/locales/es/common.json'
import type { RawMaterial } from '@/services/inventory.service'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import { AdjustStockDialog } from './AdjustStockDialog'

/**
 * «Ajustar existencias» de un INGREDIENTE. La opción «Desperdicio» (SPOILAGE) es merma:
 * pide motivo, viaja con código y folio, y no se bloquea por existencia (D4). Lo demás, igual.
 */
const makeT = (bundle: object) => (key: string | string[], opts?: Record<string, unknown>) => {
  if (typeof key !== 'string') return String(key)
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], bundle)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
const t = makeT(es)
const tCommon = makeT(esCommon)
vi.mock('react-i18next', () => ({
  useTranslation: (ns?: string) => ({ t: ns === 'common' ? tCommon : t, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (...a: unknown[]) => toast(...a) }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: () => '9:55' }) }))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: (_q: number, unit: string) => unit.toLowerCase() }),
}))
const adjustStock = vi.fn()
vi.mock('@/services/inventory.service', async importOriginal => {
  const mod = await importOriginal<typeof import('@/services/inventory.service')>()
  return { ...mod, rawMaterialsApi: { ...mod.rawMaterialsApi, adjustStock: (...a: unknown[]) => adjustStock(...a) } }
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const harina = (currentStock: number) =>
  ({ id: 'rm9', name: 'Harina', sku: 'HAR', currentStock, unit: 'KILOGRAM' }) as unknown as RawMaterial

function renderDialog(stock = 1) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const rawMaterial = harina(stock)
  const onOpenChange = vi.fn()
  const ui = (open: boolean) => (
    <QueryClientProvider client={qc}>
      <AdjustStockDialog open={open} onOpenChange={onOpenChange} rawMaterial={rawMaterial} />
    </QueryClientProvider>
  )
  const utils = render(ui(true))
  // El Dialog de Radix se monta en un portal (document.body), fuera de `container`.
  const guardar = () => utils.baseElement.querySelector('button[type="submit"]') as HTMLButtonElement
  // Como en RawMaterials.tsx: el diálogo NO se desmonta al cerrarse; sólo cambia `open`.
  const reabrir = () => {
    utils.rerender(ui(false))
    utils.rerender(ui(true))
  }
  return { guardar, reabrir, cerrar: () => utils.rerender(ui(false)), onOpenChange, formulario: () => guardar().closest('form') as HTMLFormElement }
}
const cantidad = (value: string) => fireEvent.change(screen.getByRole('spinbutton'), { target: { value } })

describe('AdjustStockDialog (ingredientes)', () => {
  it('D4: «Desperdicio» mayor que la existencia NO bloquea y viaja con código, folio y cantidad negativa', async () => {
    adjustStock.mockResolvedValue({ data: { success: true, message: 'ok', data: { currentStock: 12 } } })
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'EXPIRED')
    cantidad('3')
    expect(guardar()).toBeEnabled()
    await user.click(guardar())
    await waitFor(() => expect(adjustStock).toHaveBeenCalledTimes(1))
    expect(adjustStock.mock.calls[0][2]).toEqual({
      type: 'SPOILAGE',
      quantity: -3,
      reasonCode: 'EXPIRED',
      idempotencyKey: expect.stringMatching(UUID),
      lastSeenMovementId: null,
    })
  })

  it('«Desperdicio» sin motivo no se puede guardar', async () => {
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    cantidad('1')
    expect(guardar()).toBeDisabled()
  })

  it('un AJUSTE que deja la existencia bajo cero sigue bloqueado', () => {
    const { guardar } = renderDialog()
    cantidad('-5')
    expect(guardar()).toBeDisabled()
  })

  it('un uso (USAGE) viaja exactamente como hoy', async () => {
    adjustStock.mockResolvedValue({ data: { success: true, message: 'ok', data: { currentStock: 12 } } })
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'USAGE')
    cantidad('-1')
    await user.click(guardar())
    await waitFor(() => expect(adjustStock).toHaveBeenCalledTimes(1))
    expect(adjustStock.mock.calls[0][2]).toEqual({ type: 'USAGE', quantity: -1, reason: '', reference: '', lastSeenMovementId: null })
  })

  // Un «Uso» es costo de ventas: sumando existencia lo borraría (hz:77bc0e80:D41). El SERVIDOR también lo rechaza.
  it('un uso (USAGE) que sumaría existencia no se puede guardar, y dice qué hacer', async () => {
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'USAGE')
    cantidad('1')
    expect(guardar()).toBeDisabled()
    expect(
      screen.getByText('«Uso» resta existencia: escribe la cantidad con signo menos. Para agregar, elige «Ajuste» o «Compra».'),
    ).toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'ADJUSTMENT')
    expect(guardar()).toBeEnabled()
    expect(screen.queryByText(/«Uso» resta existencia/)).not.toBeInTheDocument()
  })

  // Mismo defecto que cerró la ronda 1 de la Task 3 en el diálogo de productos: `-Math.abs(0)` viaja
  // como 0, el servidor lo manda al ajuste VIEJO (movimiento de 0 sin folio, cada reintento otra
  // fila) y la pantalla diría «Merma registrada» sin haber registrado nada.
  it('«Desperdicio» con cantidad 0 no se puede guardar, y dice por qué', async () => {
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'DROPPED')
    cantidad('0')
    expect(guardar()).toBeDisabled()
    expect(screen.getByText(es.waste.quantityMinimum)).toBeInTheDocument()
  })

  it('«Desperdicio» con cantidad 0 no manda nada aunque el formulario se envíe', async () => {
    const user = userEvent.setup()
    const { formulario } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'DROPPED')
    cantidad('0')
    // Enviar el formulario directo (el botón ya está deshabilitado): así se prueba el candado de
    // `onSubmit`, que es lo que queda si alguien vuelve a habilitar el botón.
    await act(async () => {
      fireEvent.submit(formulario())
      await new Promise(r => setTimeout(r, 50))
    })
    expect(adjustStock).not.toHaveBeenCalled()
  })

  it('un AJUSTE con cantidad 0 se sigue pudiendo guardar, como hoy', () => {
    const { guardar } = renderDialog()
    cantidad('0')
    expect(guardar()).toBeEnabled()
    expect(screen.queryByText(es.waste.quantityMinimum)).not.toBeInTheDocument()
  })

  // Dos clics en el MISMO tick (nunca `user.dblClick`: React deshabilita el botón entre clics y el
  // sabotaje del candado no se cazaría).
  it('dos clics seguidos mandan UNA sola merma', async () => {
    adjustStock.mockImplementation(() => new Promise(r => setTimeout(() => r({ data: { success: true, data: { currentStock: 12 } } }), 30)))
    const user = userEvent.setup()
    const { guardar } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'SPOILED')
    cantidad('1')
    await act(async () => {
      fireEvent.click(guardar())
      fireEvent.click(guardar())
      await new Promise(r => setTimeout(r, 60))
    })
    expect(adjustStock).toHaveBeenCalledTimes(1)
  })

  // Al reabrir, el formulario vuelve a «Ajuste». Si el aviso sólo se viera con «Desperdicio»
  // elegido, la persona podría capturar otra cosa sin enterarse de que la merma pudo entrar.
  it('fallo ambiguo en una merma → cerrar → reabrir: el aviso sigue a la vista aunque el tipo vuelva a Ajuste', async () => {
    adjustStock.mockRejectedValueOnce({ message: 'Network Error' })
    const user = userEvent.setup()
    const { guardar, reabrir } = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'DROPPED')
    cantidad('1')
    await user.click(guardar())
    expect(await screen.findByText(es.waste.ambiguousHint)).toBeInTheDocument()
    reabrir()
    expect((screen.getByRole('combobox', { name: 'adjustmentType' }) as HTMLSelectElement).value).toBe('ADJUSTMENT')
    expect(screen.getByText(es.waste.ambiguousHint)).toBeInTheDocument()
  })

  it('el aviso «sin existencia» avisa de lo que no alcanza, sin bloquear (D4)', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'EXPIRED')
    cantidad('3')
    // Sólo hay 1 kg: se descuenta 1 y quedan 2 «sin existencia».
    expect(screen.getByText(/2 kilogram/i)).toBeInTheDocument()
  })

  // El único caso donde el candado de «bajo cero» se ejercita en una merma: la existencia YA es
  // negativa (hueco legacy). Con D4 la merma se registra igual — el servidor no toca la existencia y
  // todo queda «sin existencia» —, mientras que un AJUSTE sí se sigue bloqueando.
  it('D4: con la existencia en NEGATIVO la merma se puede guardar; un ajuste no', async () => {
    adjustStock.mockResolvedValue({ data: { success: true, message: 'ok', data: { currentStock: 12 } } })
    const user = userEvent.setup()
    const { guardar } = renderDialog(-2)
    // Un AJUSTE que hunde más la existencia sigue bloqueado (−2 − 1 = −3).
    cantidad('-1')
    expect(guardar()).toBeDisabled()
    cantidad('3')
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'EXPIRED')
    expect(guardar()).toBeEnabled()
    await user.click(guardar())
    await waitFor(() => expect(adjustStock).toHaveBeenCalledTimes(1))
    expect(adjustStock.mock.calls[0][2]).toMatchObject({ type: 'SPOILAGE', quantity: -3, reasonCode: 'EXPIRED' })
  })
})

/** hz:5b427945:D1 · El mismo ajuste no entra dos veces, aunque se pierda la respuesta o se capture otra vez. */
describe('AdjustStockDialog: se guarda una sola vez', () => {
  const LISTO = { data: { success: true, message: 'ok', data: { currentStock: 12 } } }
  const rechazo = (status: number, data: object) => Object.assign(new Error('x'), { response: { status, data } })
  const REPETIDO = rechazo(409, {
    message: 'x',
    code: 'STOCK_ADJUST_LOOKS_REPEATED',
    details: { lastMovementId: 'm1', itemName: 'Harina', quantity: 5, count: 1, createdAt: '2026-12-26T15:55:00Z', createdByName: 'Ana Ruiz' },
  })
  const llaves = () => adjustStock.mock.calls.map(c => c[3])
  const cuerpos = () => adjustStock.mock.calls.map(c => c[2])
  /** La pregunta no se contesta en su primer medio segundo (el segundo clic de un doble clic). */
  const contestar = async (boton: string) => {
    const b = await screen.findByRole('button', { name: boton })
    await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50))
    fireEvent.click(b)
  }
  const guardarCinco = (v: ReturnType<typeof renderDialog>) => {
    cantidad('5')
    fireEvent.click(v.guardar())
  }

  it('lleva la llave de la ventana, dice que no ha visto otro y cierra al guardar', async () => {
    adjustStock.mockResolvedValue(LISTO)
    const v = renderDialog()
    guardarCinco(v)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(adjustStock.mock.calls).toEqual([['v1', 'rm9', { type: 'ADJUSTMENT', quantity: 5, reason: '', reference: '', lastSeenMovementId: null }, expect.stringMatching(UUID)]])
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.messages.stockAdjusted }))
  })

  it('se pierde la respuesta: «Reintentar» manda la misma llave y el mismo cuerpo', async () => {
    adjustStock.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue(LISTO)
    const v = renderDialog()
    guardarCinco(v)
    await contestar(es.adjustOnce.retry)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(adjustStock).toHaveBeenCalledTimes(2)
    expect(llaves()[1]).toBe(llaves()[0])
    expect(cuerpos()[1]).toEqual(cuerpos()[0])
  })

  it('se pierde la respuesta y cierra: no dice «guardado»; abrirla otra vez es otra llave y el SERVIDOR pregunta', async () => {
    adjustStock.mockRejectedValueOnce(new Error('Network Error')).mockRejectedValueOnce(REPETIDO)
    const v = renderDialog()
    guardarCinco(v)
    await contestar(es.adjustOnce.close)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: es.rawMaterials.messages.stockAdjusted }))
    v.reabrir()
    await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50)) // Nadie reabre y teclea en medio segundo: es el candado del doble clic.
    guardarCinco(v)
    expect(await screen.findByText(/Ana Ruiz ya guardó un ajuste igual de Harina/)).toBeInTheDocument()
    expect(llaves()[1]).not.toBe(llaves()[0])
    await contestar(es.adjustOnce.no)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledTimes(2))
    expect(adjustStock).toHaveBeenCalledTimes(2)
  })

  it('«Sí, guardar otro» lo manda diciendo cuál vio', async () => {
    adjustStock.mockRejectedValueOnce(REPETIDO).mockResolvedValue(LISTO)
    const v = renderDialog()
    guardarCinco(v)
    await contestar(es.adjustOnce.yes)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(cuerpos().map(c => c.lastSeenMovementId)).toEqual([null, 'm1'])
  })

  it('un «no» claro deja la ventana abierta para corregir, con la misma llave', async () => {
    adjustStock.mockRejectedValueOnce(rechazo(400, { message: 'No alcanza' })).mockResolvedValue(LISTO)
    const v = renderDialog()
    guardarCinco(v)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No alcanza' })))
    expect(v.onOpenChange).not.toHaveBeenCalled()
    cantidad('4')
    fireEvent.click(v.guardar())
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(llaves()).toEqual([expect.stringMatching(UUID), llaves()[0]])
  })

  it('mientras se guarda no se cierra con Escape, y dos clics mandan uno', async () => {
    adjustStock.mockReturnValue(new Promise(() => {}))
    const v = renderDialog()
    cantidad('5')
    const b = v.guardar()
    fireEvent.click(b)
    fireEvent.click(b)
    await waitFor(() => expect(b).toBeDisabled())
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(v.onOpenChange).not.toHaveBeenCalled()
    expect(adjustStock).toHaveBeenCalledTimes(1)
  })

  it('ya cerrada (mientras se va de la pantalla) un Enter no guarda nada', async () => {
    // jsdom no anima: sin esto la ventana se quita al instante y no habría dónde dar Enter.
    const estilo = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((nodo, pseudo) => {
      const animationName = (nodo as HTMLElement).dataset?.state === 'closed' ? 'salir' : 'entrar'
      return new Proxy(estilo(nodo, pseudo), { get: (o, k) => (k === 'animationName' ? animationName : Reflect.get(o, k, o)) })
    })
    const v = renderDialog()
    cantidad('5')
    const formulario = v.formulario()
    v.cerrar()
    expect(formulario).toBeInTheDocument()
    await act(async () => {
      fireEvent.submit(formulario)
      await new Promise(r => setTimeout(r, 50))
    })
    expect(adjustStock).not.toHaveBeenCalled()
  })

  it('una merma igual a otra reciente también pregunta, y «No» cierra sin decir que se registró', async () => {
    adjustStock.mockRejectedValue(REPETIDO)
    const user = userEvent.setup()
    const v = renderDialog()
    await user.selectOptions(screen.getByRole('combobox', { name: 'adjustmentType' }), 'SPOILAGE')
    await user.selectOptions(screen.getByRole('combobox', { name: 'ingredientWasteReason' }), 'EXPIRED')
    cantidad('5')
    await user.click(v.guardar())
    await contestar(es.adjustOnce.no)
    await waitFor(() => expect(v.onOpenChange).toHaveBeenCalledWith(false))
    expect(adjustStock).toHaveBeenCalledTimes(1)
    expect(toast.mock.calls.map(c => c[0].title)).toEqual([es.adjustOnce.notAddedTitle])
  })
})

describe('AdjustStockDialog: un «Conteo» deja lo que se contó (hz:5b427945:D4)', () => {
  it('🔴 se ven y se escriben los gramos: 10.004 no se lee 10.00 (Codex código r1 #3)', () => {
    renderDialog(10.004)
    cantidad('-3.004')
    expect(screen.getByText(/^10\.004/)).toBeInTheDocument()
    expect(screen.getByText(/^7\.00(?!\d)/)).toBeInTheDocument()
    const campo = screen.getByPlaceholderText<HTMLInputElement>('0')
    expect(campo.value).toBe('-3.004')
    expect(campo).toHaveAttribute('step', '0.001')
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    expect(campo.value).toBe('-2.004')
    // «+» suma uno a lo que se lee: 4.0005 se cuenta como 4.001 (Codex código r4 #5).
    cantidad('4.0005')
    fireEvent.click(screen.getByRole('button', { name: '+' }))
    expect(campo.value).toBe('5.001')
  })

  it('🔴 la existencia cambió mientras contaba: pregunta y manda la diferencia contra lo de ahora', async () => {
    adjustStock.mockReset()
    adjustStock
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), {
          response: { status: 409, data: { message: 'x', code: 'STOCK_CHANGED_SINCE_SEEN', details: { itemName: 'Harina', currentStock: 7.5 } } },
        }),
      )
      .mockResolvedValue({ data: { success: true, message: 'ok', data: { currentStock: 7 } } })
    const { guardar, onOpenChange } = renderDialog(10)
    fireEvent.change(screen.getByRole('combobox', { name: 'adjustmentType' }), { target: { value: 'COUNT' } })
    cantidad('-3')
    fireEvent.click(guardar())
    const dejar = await screen.findByRole('button', { name: 'Dejar en 7' })
    expect(screen.getByRole('alertdialog')).toHaveTextContent('La pantalla decía 10 de Harina y ahora hay 7.5')
    await new Promise(r => setTimeout(r, RATO_DEL_DOBLE_CLIC_MS + 50))
    fireEvent.click(dejar)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(adjustStock.mock.calls.map(c => [c[2].type, c[2].quantity, c[2].expectedStock])).toEqual([
      ['COUNT', -3, 10],
      ['COUNT', -0.5, 7.5],
    ])
    expect(adjustStock.mock.calls[1][3]).toBe(adjustStock.mock.calls[0][3])
  })
})
