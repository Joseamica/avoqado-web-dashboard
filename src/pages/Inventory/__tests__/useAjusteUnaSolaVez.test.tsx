/**
 * hz:5b427945:D1 y D2 · Un ajuste de existencias a mano se guarda una sola vez aunque se pierda la respuesta, se cierre la ventana o lo capture otra
 * persona. Quien lo sabe es el SERVIDOR; aquí sólo se enseña su pregunta «¿Es otro?» y se repite el mismo envío.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'

const mocks = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: () => '9:55' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts: Record<string, unknown> = {}) => {
      const buscar = (k: string) => k.split('.').reduce<any>((o, p) => o?.[p], es)
      const texto = buscar(key) ?? buscar(`${key}_${opts.count === 1 ? 'one' : 'other'}`)
      return typeof texto === 'string' ? texto.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts[k] ?? '')) : key
    },
  }),
}))

import { useAjusteUnaSolaVez } from '../useAjusteUnaSolaVez'

type Hook = ReturnType<typeof useAjusteUnaSolaVez>
const HARINA = { nombre: 'Harina', cantidad: 5 }
const LISTO = { data: { message: 'ok', data: { currentStock: 12 } } }
const error = (status: number, data: object) => Object.assign(new Error('x'), { response: { status, data } })
const SIN_RED = new Error('Network Error')
const repetido = (extra: object = {}) =>
  error(409, {
    message: 'Ana ya guardó…',
    code: 'STOCK_ADJUST_LOOKS_REPEATED',
    details: { lastMovementId: 'm1', itemName: 'Harina', quantity: 5, count: 1, createdAt: '2026-12-26T15:55:00Z', createdByName: 'Ana Ruiz', ...extra },
  })

let hook: Hook
function Pantalla() {
  hook = useAjusteUnaSolaVez()
  return <>{hook.dialogo}</>
}
const montar = () => render(<Pantalla />)
/** Empieza el ajuste y guarda cómo acabó, sin esperarlo: puede quedarse en una pregunta. */
function ajustar(enviar: (visto: string | null) => Promise<unknown>, duda: typeof HARINA | null = HARINA) {
  const fin = { estado: 'pendiente' as string, valor: undefined as unknown }
  act(() => {
    hook.ajustar(enviar as never, duda ?? undefined).then(
      v => Object.assign(fin, { estado: 'listo', valor: v }),
      e => Object.assign(fin, { estado: 'error', valor: e }),
    )
  })
  return fin
}
/** La pregunta no se contesta en su primer medio segundo: ahí cae el segundo clic de un doble clic. */
const esperarQueConteste = () => act(() => vi.advanceTimersByTimeAsync(RATO_DEL_DOBLE_CLIC_MS))
const tocar = async (nombre: string) => {
  await esperarQueConteste()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nombre }))
    await vi.advanceTimersByTimeAsync(0)
  })
}
const t = es.adjustOnce

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useAjusteUnaSolaVez', () => {
  it('lo normal: manda una vez, sin nada visto, y no pregunta', async () => {
    montar()
    const enviar = vi.fn().mockResolvedValue(LISTO)
    const fin = ajustar(enviar)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: LISTO }))
    expect(enviar.mock.calls).toEqual([[null]])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('ya hay uno igual: dice quién, qué y a qué hora; «Sí» lo manda diciendo cuál vio', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValueOnce(repetido()).mockResolvedValue(LISTO)
    const fin = ajustar(enviar)
    const pregunta = await screen.findByRole('alertdialog')
    expect(pregunta).toHaveTextContent('A las 9:55, Ana Ruiz ya guardó un ajuste igual de Harina (+5).')
    expect(pregunta).not.toHaveTextContent('Van ')
    await tocar(t.yes)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: LISTO }))
    expect(enviar.mock.calls).toEqual([[null], ['m1']])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('«No, ya estaba» no manda nada más y lo dice', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValue(repetido({ quantity: -2, createdByName: null, count: 3 }))
    const fin = ajustar(enviar)
    const pregunta = await screen.findByRole('alertdialog')
    expect(pregunta).toHaveTextContent('A las 9:55, alguien ya guardó un ajuste igual de Harina (−2). Van 3 iguales en las últimas horas.')
    await tocar(t.no)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: undefined }))
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: t.notAddedTitle }))
  })

  it('si mientras contestaba entró otro igual, vuelve a preguntar por ése', async () => {
    montar()
    const enviar = vi
      .fn()
      .mockRejectedValueOnce(repetido())
      .mockRejectedValueOnce(repetido({ lastMovementId: 'm1,m2', createdByName: 'Beto Díaz', count: 2 }))
      .mockResolvedValue(LISTO)
    const fin = ajustar(enviar)
    await screen.findByRole('alertdialog')
    await tocar(t.yes)
    await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent('Beto Díaz'))
    await tocar(t.yes)
    await waitFor(() => expect(fin.estado).toBe('listo'))
    expect(enviar.mock.calls).toEqual([[null], ['m1'], ['m1,m2']])
  })

  it.each([
    ['sin red', () => Promise.reject(SIN_RED)],
    ['un 502', () => Promise.reject(error(502, { message: 'Bad Gateway' }))],
    ['el primero sigue en curso', () => Promise.reject(error(409, { message: 'x', error: 'IDEMPOTENCY_IN_FLIGHT' }))],
    ['un 200 que no es del SERVIDOR (la página de un WiFi de hotel)', () => Promise.resolve({ data: '<html>' })],
    ['un 200 que dice que no', () => Promise.resolve({ data: { success: false, message: 'x' } })],
    ['un 200 con el aviso de un intermediario', () => Promise.resolve({ data: { message: 'Servicio temporalmente no disponible' } })],
  ])('%s: dice que no supo, y «Reintentar» repite el mismo envío', async (_c, perdida) => {
    montar()
    const enviar = vi.fn().mockRejectedValueOnce(repetido()).mockImplementationOnce(perdida).mockResolvedValue(LISTO)
    const fin = ajustar(enviar)
    await screen.findByRole('alertdialog')
    await tocar(t.yes)
    await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent(t.unsureTitle))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Harina (+5)')
    await tocar(t.retry)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: LISTO }))
    // El mismo cuerpo: la llave de la ventana es la misma y el SERVIDOR reconoce el envío.
    expect(enviar.mock.calls).toEqual([[null], ['m1'], ['m1']])
  })

  it('sin respuesta y «Cerrar»: no lo da por guardado y pide revisar', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValue(SIN_RED)
    const fin = ajustar(enviar)
    await screen.findByRole('alertdialog')
    await tocar(t.close)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: undefined }))
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: t.unsureTitle, variant: 'destructive' }))
  })

  it('la misma ventana mandó otra cantidad y la primera sí había entrado: lo dice y no suma la segunda', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValue(error(409, { message: 'x', error: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY' }))
    const fin = ajustar(enviar)
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: undefined }))
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: t.alreadySavedTitle }))
  })

  it('un «no» claro del SERVIDOR se regresa a la ventana: no pregunta', async () => {
    montar()
    const no = error(400, { message: 'El stock no puede quedar negativo' })
    const fin = ajustar(vi.fn().mockRejectedValue(no))
    await waitFor(() => expect(fin).toEqual({ estado: 'error', valor: no }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('la merma avisa sola cuando no supo (tiene su folio): sin `duda` el error se regresa, pero «¿Es otro?» sí se pregunta', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValueOnce(repetido()).mockRejectedValue(SIN_RED)
    act(() => void hook.ajustar(enviar as never).catch(e => mocks.toast(e)))
    await screen.findByRole('alertdialog')
    await tocar(t.yes)
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(SIN_RED))
    expect(enviar.mock.calls).toEqual([[null], ['m1']])
  })

  it('🔴 la merma tampoco se da por registrada con un 200 que no es del SERVIDOR (código r5 #6)', async () => {
    montar()
    const fin = ajustar(vi.fn().mockResolvedValue({ data: '<html>' }), null)
    await waitFor(() => expect(fin.estado).toBe('error'))
  })

  it('el segundo clic de un doble clic sobre «Guardar» no contesta la pregunta que salió ahí', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValueOnce(repetido()).mockResolvedValue(LISTO)
    const fin = ajustar(enviar)
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: t.yes }))
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(fin.estado).toBe('pendiente')
    expect(enviar).toHaveBeenCalledTimes(1)
    await tocar(t.yes)
    await waitFor(() => expect(fin.estado).toBe('listo'))
  })

  it('🔴 contó −3 cuando había −5 y ya entró mercancía: no ofrece «Dejar en −3», que el SERVIDOR rechaza (hz:5b427945:D4, Codex código r2 #4)', async () => {
    montar()
    const enviar = vi.fn().mockRejectedValue(error(409, { message: 'x', code: 'STOCK_CHANGED_SINCE_SEEN', details: { itemName: 'Harina', currentStock: 0 } }))
    let fin: unknown = 'pendiente'
    await act(async () => void hook.recontar(enviar as never, 'Harina', -3, -5).then(v => (fin = v)))
    await waitFor(() => expect(fin).toBeUndefined())
    expect(enviar.mock.calls).toEqual([[{ quantity: 2, expectedStock: -5 }]])
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mocks.toast.mock.calls.map(c => c[0].title)).toEqual([t.recountNotSavedTitle])
  })

  it('dos ajustes preguntan a la vez: una pregunta después de la otra, cada quien con su respuesta', async () => {
    montar()
    const harina = vi.fn().mockRejectedValueOnce(repetido()).mockResolvedValue(LISTO)
    const azucar = vi.fn().mockRejectedValue(repetido({ itemName: 'Azúcar', lastMovementId: 'z1' }))
    const a = ajustar(harina)
    await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent('Harina'))
    const b = ajustar(azucar, { nombre: 'Azúcar', cantidad: 5 })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
    await tocar(t.yes)
    await waitFor(() => expect(screen.getByRole('alertdialog')).toHaveTextContent('Azúcar'))
    expect(b.estado).toBe('pendiente')
    await tocar(t.no)
    await waitFor(() => expect([a.valor, b.valor]).toEqual([LISTO, undefined]))
    expect(harina.mock.calls).toEqual([[null], ['m1']])
    expect(azucar).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['con la pregunta abierta', true],
    ['antes de la respuesta', false],
  ])('si se va de la pantalla %s, un aviso le dice que no se guardó otra vez', async (_c, conPregunta) => {
    const { unmount } = montar()
    let rechazar!: (e: unknown) => void
    const enviar = vi.fn().mockReturnValue(new Promise((_, no) => (rechazar = no)))
    const fin = ajustar(enviar)
    if (conPregunta) {
      await act(async () => rechazar(repetido()))
      await screen.findByRole('alertdialog')
      unmount()
    } else {
      unmount()
      rechazar(repetido())
    }
    await waitFor(() => expect(fin).toEqual({ estado: 'listo', valor: undefined }))
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: t.notAddedTitle }))
  })
})
