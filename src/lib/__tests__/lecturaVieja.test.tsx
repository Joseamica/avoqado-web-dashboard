// hz:fefe1a4f:D4 — la ventana se cierra en cuanto se guardó. Lo de atrás se queda a la vista, marcado como viejo hasta que llega una lectura buena: quien lo
// copia para empezar otra captura se apaga mientras tanto.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { marcarViejas, useConVieja } from '../lecturaVieja'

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
