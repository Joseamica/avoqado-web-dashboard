// hz:fefe1a4f:D4 — la ventana se cierra en cuanto se guardó. Lo de atrás se queda a la vista, marcado como viejo hasta que llega una lectura buena: quien lo
// copia para empezar otra captura se apaga mientras tanto.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, keepPreviousData, onlineManager, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { marcarViejas, useConVieja, useLecturasViejas } from '../lecturaVieja'

const LLAVE = ['clase', 'c1']
function diferida() {
  let soltar: (v: string) => void = () => undefined
  let fallar: (e: unknown) => void = () => undefined
  const promesa = new Promise<string>((a, b) => {
    soltar = a
    fallar = b
  })
  return { promesa, soltar, fallar }
}
async function montar(primera: Promise<string> = Promise.resolve('viejo')) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const leer = vi.fn<() => Promise<string>>().mockReturnValueOnce(primera)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  const { result } = renderHook(
    () => ({
      suya: useConVieja(useQuery({ queryKey: LLAVE, queryFn: leer }), LLAVE),
      ajena: useConVieja(useQuery({ queryKey: ['clientes'], queryFn: async () => 'ajeno' }), ['clientes']),
    }),
    { wrapper },
  )
  await waitFor(() => expect(result.current.ajena.data).toBe('ajeno'))
  return { cliente, leer, result }
}
const listo = async () => {
  const x = await montar()
  await waitFor(() => expect(x.result.current.suya.data).toBe('viejo'))
  return x
}

afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})
const pasan16s = () => {
  const ahora = Date.now() + 16_000
  vi.spyOn(Date, 'now').mockImplementation(() => ahora)
}

describe('lecturaVieja', () => {
  it('🔴 desde que se guarda hasta que llega lo nuevo: se sigue viendo, pero vieja; lo demás no se toca', async () => {
    const { cliente, leer, result } = await listo()
    expect(result.current.suya.vieja).toBe(false)
    const nueva = diferida()
    leer.mockReturnValueOnce(nueva.promesa)
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.vieja).toBe(true))
    expect(result.current.suya.data).toBe('viejo')
    expect(result.current.ajena.vieja).toBe(false)
    await act(async () => nueva.soltar('nuevo'))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
    expect(leer).toHaveBeenCalledTimes(2)
  })

  it('🔴 si volver a leer falla, sigue vieja y a la vista; «Reintentar» la pone al día', async () => {
    const { cliente, leer, result } = await listo()
    leer.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue('nuevo')
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'viejo', isError: true, vieja: true }))
    await act(async () => void (await result.current.suya.refetch()))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
  })

  it('🔴 sin red espera a que vuelva, vieja todo ese rato', async () => {
    const { cliente, leer, result } = await listo()
    leer.mockResolvedValue('nuevo')
    onlineManager.setOnline(false)
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'viejo', isPaused: true, vieja: true }))
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
  })

  it('🔴 una lectura que salió antes de guardar y llega después no la da por nueva', async () => {
    const deAntes = diferida()
    const { cliente, leer, result } = await montar(deAntes.promesa)
    const nueva = diferida()
    leer.mockReturnValueOnce(nueva.promesa)
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.vieja).toBe(true))
    await act(async () => {
      deAntes.soltar('viejo')
      await new Promise(r => setTimeout(r, 20))
    })
    expect(result.current.suya).toMatchObject({ data: undefined, vieja: true })
    await act(async () => nueva.soltar('nuevo'))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
  })

  it('una relectura normal, sin que nadie haya guardado, no la marca', async () => {
    const { leer, result } = await listo()
    const otra = diferida()
    leer.mockReturnValueOnce(otra.promesa)
    act(() => void result.current.suya.refetch())
    await waitFor(() => expect(result.current.suya.isFetching).toBe(true))
    expect(result.current.suya.vieja).toBe(false)
    await act(async () => otra.soltar('igual'))
  })
})

// Visto en el navegador: la pestaña «Desde Shopify», que nadie había abierto, decía «Actualizando…».
it('🔴 una consulta apagada que nunca se pidió no tiene nada viejo que enseñar', async () => {
  const cliente = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useConVieja(useQuery({ queryKey: ['x'], queryFn: async () => 'x', enabled: false }), ['x']), {
    wrapper,
  })
  act(() => marcarViejas(cliente, { queryKey: ['x'] }))
  await act(() => new Promise(r => setTimeout(r, 20))) // TanStack avisa un instante después
  expect(cliente.getQueryState(['x'])?.isInvalidated).toBe(true)
  expect(result.current.vieja).toBe(false)
})

// Codex código r10 #3: TanStack reutiliza la petición que sigue en camino si la consulta todavía no tiene un dato propio. «Reintentar» volvía a contar
// los 15 s sin pedir nada.
describe('«Reintentar» de verdad vuelve a pedir', () => {
  const muda = () => new Promise<string>(() => undefined)

  it('🔴 la primera lectura nunca contestó', async () => {
    const { leer, result } = await montar(muda())
    leer.mockResolvedValue('nuevo')
    await act(async () => void (await result.current.suya.refetch()))
    expect(leer).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
  })

  it('🔴 la página nueva no contesta y se ve la anterior', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const leer = vi.fn<(pagina: number) => Promise<string>>().mockResolvedValueOnce('página 1').mockReturnValueOnce(muda())
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    const { result, rerender } = renderHook(
      ({ pagina }) =>
        useConVieja(useQuery({ queryKey: ['reporte', pagina], queryFn: () => leer(pagina), placeholderData: keepPreviousData }), [
          'reporte',
          pagina,
        ]),
      { wrapper, initialProps: { pagina: 1 } },
    )
    await waitFor(() => expect(result.current.data).toBe('página 1'))
    rerender({ pagina: 2 })
    await waitFor(() => expect(result.current).toMatchObject({ data: 'página 1', vieja: true, isFetching: true }))
    leer.mockResolvedValue('página 2')
    await act(async () => void (await result.current.refetch()))
    expect(leer).toHaveBeenCalledTimes(3)
    await waitFor(() => expect(result.current).toMatchObject({ data: 'página 2', vieja: false }))
  })

  it('una lectura marcada que sigue muda', async () => {
    const { cliente, leer, result } = await listo()
    leer.mockReturnValueOnce(muda())
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.vieja).toBe(true))
    leer.mockResolvedValue('nuevo')
    await act(async () => void (await result.current.suya.refetch()))
    await waitFor(() => expect(result.current.suya).toMatchObject({ data: 'nuevo', vieja: false }))
  })
})

// Codex código r10 #2: el aviso vigilaba una sola consulta y otra era la que tenía apagados los botones.
describe('un aviso para todas las que apagan algo', () => {
  const montarDos = async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const uno = vi.fn<() => Promise<string>>().mockResolvedValueOnce('a')
    const dos = vi.fn<() => Promise<string>>().mockResolvedValueOnce('b')
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    const { result } = renderHook(
      () => {
        useQuery({ queryKey: ['rh', 'puestos', 1], queryFn: uno })
        useQuery({ queryKey: ['rh', 'puestos', 2], queryFn: dos })
        return useLecturasViejas(['rh'])
      },
      { wrapper },
    )
    await waitFor(() => expect(uno.mock.calls.length + dos.mock.calls.length).toBe(2))
    await waitFor(() => expect(cliente.isFetching()).toBe(0))
    return { cliente, uno, dos, result }
  }

  it('🔴 la segunda sigue muda: hay algo por actualizar, y «Reintentar» pide sólo ésa', async () => {
    const { cliente, uno, dos, result } = await montarDos()
    expect(result.current.vieja).toBe(false)
    uno.mockResolvedValue('a2')
    dos.mockReturnValueOnce(new Promise(() => undefined))
    act(() => marcarViejas(cliente, { queryKey: ['rh'] }))
    await waitFor(() => expect(cliente.getQueryData(['rh', 'puestos', 1])).toBe('a2'))
    expect(result.current.vieja).toBe(true)
    dos.mockResolvedValue('b2')
    pasan16s()
    await act(async () => void (await result.current.refetch()))
    await waitFor(() => expect(result.current.vieja).toBe(false))
    expect([uno.mock.calls.length, dos.mock.calls.length]).toEqual([2, 3])
  })

  it('🔴 una lleva 16 s y otra acaba de salir: «Reintentar» no corta la que acaba de salir', async () => {
    const { cliente, uno, dos, result } = await montarDos()
    const buena = diferida()
    dos.mockReturnValueOnce(new Promise(() => undefined))
    act(() => marcarViejas(cliente, { queryKey: ['rh', 'puestos', 2] }))
    await waitFor(() => expect(result.current.vieja).toBe(true))
    pasan16s()
    uno.mockReturnValueOnce(buena.promesa)
    act(() => marcarViejas(cliente, { queryKey: ['rh', 'puestos', 1] }))
    dos.mockResolvedValue('b2')
    await act(async () => void (await result.current.refetch()))
    await act(async () => buena.soltar('a2'))
    await waitFor(() => expect(result.current.vieja).toBe(false))
    expect([uno.mock.calls.length, dos.mock.calls.length]).toEqual([2, 3])
    expect(cliente.getQueryData(['rh', 'puestos', 1])).toBe('a2')
  })

  it('la que falló o espera la red ya trae su propio aviso: aquí no cuenta', async () => {
    const { cliente, uno, dos, result } = await montarDos()
    uno.mockResolvedValue('a2')
    dos.mockRejectedValue(new Error('x'))
    act(() => marcarViejas(cliente, { queryKey: ['rh'] }))
    await waitFor(() => expect(cliente.getQueryState(['rh', 'puestos', 2])?.status).toBe('error'))
    await waitFor(() => expect(result.current.vieja).toBe(false))
  })
})

// Codex código r11 #2: el reloj de «Reintentar» contaba el rato que llevaba esperando la pantalla, no el de la lectura: ofrecía cortar una que acababa de
// salir, o tardaba 27 s en ofrecerlo.
describe('desde cuándo se espera la lectura que va en camino', () => {
  const muda = () => new Promise<string>(() => undefined)

  it('🔴 otro guardado la vuelve a pedir: cuenta de nuevo; al llegar ya no espera nada', async () => {
    const { cliente, leer, result } = await listo()
    expect(result.current.suya.desde).toBeUndefined()
    leer.mockReturnValueOnce(muda())
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.desde).toBeDefined())
    const primera = result.current.suya.desde!
    pasan16s()
    const buena = diferida()
    leer.mockReturnValueOnce(buena.promesa)
    act(() => marcarViejas(cliente, { queryKey: ['clase'] }))
    await waitFor(() => expect(result.current.suya.desde).toBeGreaterThanOrEqual(primera + 15_000))
    await act(async () => buena.soltar('nuevo'))
    await waitFor(() => expect(result.current.suya).toMatchObject({ vieja: false, desde: undefined }))
  })

  it('🔴 la página siguiente tiene su propio rato', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    const { result, rerender } = renderHook(
      ({ pagina }) =>
        useConVieja(useQuery({ queryKey: ['reporte', pagina], queryFn: muda, placeholderData: keepPreviousData }), ['reporte', pagina]),
      { wrapper, initialProps: { pagina: 1 } },
    )
    await waitFor(() => expect(result.current.desde).toBeDefined())
    const primera = result.current.desde!
    pasan16s()
    rerender({ pagina: 2 })
    await waitFor(() => expect(result.current.desde).toBeGreaterThanOrEqual(primera + 15_000))
  })
})
