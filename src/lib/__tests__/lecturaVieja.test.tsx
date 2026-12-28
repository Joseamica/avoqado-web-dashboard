// hz:fefe1a4f:D4 — la ventana se cierra en cuanto se guardó. Lo de atrás se queda a la vista, marcado como viejo hasta que llega una lectura buena: quien lo
// copia para empezar otra captura se apaga mientras tanto.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import fs from 'node:fs'
import path from 'node:path'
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

afterEach(() => onlineManager.setOnline(true))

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

// Codex código r12 #2: con el periodo ya cerrado, las clases (apagadas) seguían contando como viejas y «Reintentar» las pedía en vez del recibo.
it('🔴 una consulta que se apagó ya no espera nada, aunque conserve su dato de antes', async () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const leer = vi.fn(async () => 'clases')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  const { result, rerender } = renderHook(
    ({ enabled }) => useConVieja(useQuery({ queryKey: ['clases'], queryFn: leer, enabled }), ['clases']),
    { wrapper, initialProps: { enabled: true } },
  )
  await waitFor(() => expect(result.current.data).toBe('clases'))
  rerender({ enabled: false })
  act(() => marcarViejas(cliente, { queryKey: ['clases'] }))
  await act(() => new Promise(r => setTimeout(r, 20)))
  expect(result.current.vieja).toBe(false)
  expect(leer).toHaveBeenCalledTimes(1)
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

  it('🔴 la segunda todavía no llega: sigue habiendo algo por actualizar', async () => {
    const { cliente, uno, dos, result } = await montarDos()
    expect(result.current.vieja).toBe(false)
    const tarda = diferida()
    uno.mockResolvedValue('a2')
    dos.mockReturnValueOnce(tarda.promesa)
    act(() => marcarViejas(cliente, { queryKey: ['rh'] }))
    await waitFor(() => expect(cliente.getQueryData(['rh', 'puestos', 1])).toBe('a2'))
    expect(result.current.vieja).toBe(true)
    await act(async () => tarda.soltar('b2'))
    await waitFor(() => expect(result.current.vieja).toBe(false))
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

// Codex código r9 a r12: a una pantalla siempre le faltaba la salida de una lectura muda. Ahora la salida es de la lectura, y ésta es la que lo cuida.
it('🔴 toda lectura que apaga botones se rinde sola: va con `leerConPlazoTotal`', () => {
  const archivos = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(x => (x.isDirectory() ? (x.name === '__tests__' ? [] : archivos(path.join(dir, x.name))) : [path.join(dir, x.name)]))
  const veces = (s: string, que: string) => s.split(que).length - 1
  const sinPlazo = archivos(path.resolve(__dirname, '../..'))
    .filter(f => /\.tsx?$/.test(f) && !f.endsWith('lecturaVieja.ts'))
    .map(f => ({ f: path.basename(f), s: fs.readFileSync(f, 'utf8') }))
    .filter(({ s }) => veces(s, 'useConVieja(') > veces(s, 'leerConPlazoTotal('))
    .map(({ f }) => f)
  // La lista de Productos baja el catálogo entero: en una tienda grande puede tardar más de 30 s. Sólo apaga «Agrupar como variantes».
  expect(sinPlazo).toEqual(['Products.tsx'])
})
