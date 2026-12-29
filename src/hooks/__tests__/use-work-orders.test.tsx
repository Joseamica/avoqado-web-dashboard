// Encargos: lo que hace cada acción con lo ya leído. TanStack y el hook son los de verdad; la acción es una promesa cualquiera.
import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { FichaVista, FotoSubida } from '@/types/workOrder'

vi.mock('@/api', () => ({ default: {} }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))

import { useWorkOrderAction, workOrderKeys as llaves } from '../use-work-orders'

const ficha = (cambio: Partial<FichaVista> = {}) => ({ id: 'w1', version: 1, ...cambio }) as FichaVista
const LISTA = llaves.list('v1', { view: 'active' })
const LO_DEMAS = [llaves.settings('v1'), LISTA, llaves.board('v1'), llaves.column('v1', 'e1'), llaves.history('v1', 'w1')]
const FICHA = llaves.detail('v1', 'w1')
const OTRA_FICHA = llaves.detail('v1', 'w2')
const DE_OTRA_SUCURSAL = [llaves.board('v2'), llaves.detail('v2', 'w1')]

/** Todo leído antes, y la acción lista para tocarse. */
function montar<R extends FichaVista | FotoSubida = FichaVista>() {
  const cliente = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  for (const llave of [...LO_DEMAS, FICHA, OTRA_FICHA, ...DE_OTRA_SUCURSAL]) cliente.setQueryData(llave, ficha())
  const viejas = (cuales: readonly (readonly unknown[])[]) => cuales.map(llave => cliente.getQueryState(llave)?.isInvalidated)
  return { cliente, viejas, ...renderHook(() => useWorkOrderAction<R>('v1'), { wrapper }) }
}

describe('useWorkOrderAction', () => {
  it.each([
    ['la ficha', ficha({ version: 2 })],
    ['la de una foto, `{ photoId, ficha }`', { photoId: 'p1', ficha: ficha({ version: 2 }) }],
  ])('contesta %s: queda a la vista y lo demás de ESTA sucursal se vuelve a pedir', async (_forma, respuesta) => {
    const { result, cliente, viejas } = montar<FichaVista | FotoSubida>()
    await act(async () => expect(await result.current.mutateAsync(() => Promise.resolve(respuesta))).toBe(respuesta))
    expect(cliente.getQueryData(FICHA)).toEqual(ficha({ version: 2 }))
    expect(viejas(LO_DEMAS)).toEqual(LO_DEMAS.map(() => true))
    expect(viejas([FICHA, OTRA_FICHA])).toEqual([false, false]) // la que contestó es la última; la de otro encargo no cambió
    expect(viejas(DE_OTRA_SUCURSAL)).toEqual([false, false])
  })

  it('una lectura de la ficha que salió antes no pisa lo que contestó la acción', async () => {
    const { result, cliente } = montar()
    let llega: (f: FichaVista) => void
    const lectura = cliente.fetchQuery({ queryKey: FICHA, queryFn: () => new Promise<FichaVista>(r => (llega = r)) }).catch(() => undefined)
    await act(() => result.current.mutateAsync(() => Promise.resolve(ficha({ version: 2 }))))
    llega!(ficha({ version: 1 }))
    await lectura
    expect(cliente.getQueryData(FICHA)).toEqual(ficha({ version: 2 }))
  })

  it('si falla, el error le llega a quien la pidió y también la ficha se vuelve a pedir: pudo hacerse, o alguien más la cambió', async () => {
    const { result, cliente, viejas } = montar()
    const error = { response: { status: 409 } }
    await act(async () => expect(await result.current.mutateAsync(() => Promise.reject(error)).catch(e => e)).toBe(error))
    expect(viejas([...LO_DEMAS, FICHA, OTRA_FICHA])).toEqual([...LO_DEMAS, FICHA, OTRA_FICHA].map(() => true))
    expect(viejas(DE_OTRA_SUCURSAL)).toEqual([false, false])
    expect(cliente.getQueryData(FICHA)).toEqual(ficha())
  })

  it('se cerró la pantalla a media acción: quien esperó `mutateAsync` se entera; las opciones de `mutate`, no', async () => {
    const seEntera = async (pedir: (accion: ReturnType<typeof useWorkOrderAction>, avisar: () => void) => void) => {
      const { result, unmount, viejas } = montar()
      const avisar = vi.fn()
      act(() => pedir(result.current, avisar))
      unmount()
      await waitFor(() => expect(viejas([FICHA])).toEqual([true])) // ya falló
      await new Promise(r => setTimeout(r, 20))
      return avisar.mock.calls.length > 0
    }
    const falla = () => new Promise<FichaVista>((_, mal) => setTimeout(() => mal(new Error('sin red')), 20))
    expect(await seEntera((accion, avisar) => void accion.mutateAsync(falla).catch(avisar))).toBe(true)
    expect(await seEntera((accion, avisar) => accion.mutate(falla, { onError: avisar }))).toBe(false)
  })
})
