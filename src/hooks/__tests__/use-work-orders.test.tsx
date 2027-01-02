// Encargos: lo que hace cada acción con lo ya leído. TanStack y el hook son los de verdad; la acción es una promesa cualquiera.
import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { FichaVista } from '@/types/workOrder'

vi.mock('@/api', () => ({ default: {} }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
const { getWorkOrder, getCashRegisters } = vi.hoisted(() => ({ getWorkOrder: vi.fn(), getCashRegisters: vi.fn() }))
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), getWorkOrder, getCashRegisters }))

import { useCashRegisters, useWorkOrderAction, useWorkOrderDetail, workOrderKeys as llaves } from '../use-work-orders'

const ficha = (cambio: Partial<FichaVista> = {}) => ({ id: 'w1', version: 1, ...cambio }) as FichaVista
const LISTA = llaves.list('v1', { view: 'active' })
const LO_DEMAS = [llaves.settings('v1'), LISTA, llaves.board('v1'), llaves.column('v1', 'e1'), llaves.history('v1', 'w1')]
const FICHA = llaves.detail('v1', 'w1')
const OTRA_FICHA = llaves.detail('v1', 'w2')
const DE_OTRA_SUCURSAL = [llaves.board('v2'), llaves.detail('v2', 'w1')]

/** Todo leído antes, y la acción lista para tocarse. */
function montar() {
  const cliente = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  for (const llave of [...LO_DEMAS, FICHA, OTRA_FICHA, ...DE_OTRA_SUCURSAL]) cliente.setQueryData(llave, ficha())
  const viejas = (cuales: readonly (readonly unknown[])[]) => cuales.map(llave => cliente.getQueryState(llave)?.isInvalidated)
  return { cliente, viejas, ...renderHook(() => useWorkOrderAction('v1'), { wrapper }) }
}

describe('useWorkOrderAction', () => {
  it('la ficha que contesta queda a la vista y lo demás de ESTA sucursal se vuelve a pedir', async () => {
    const respuesta = ficha({ version: 2 })
    const { result, cliente, viejas } = montar()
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

  describe('con la ficha a la vista', () => {
    /** `tarda`: lo que pasó entre el toque y la respuesta. `otra`: como la dejó otra persona mientras tanto. */
    const tocar = async (tarda: number, otra: Partial<FichaVista>) => {
      getWorkOrder.mockReset().mockResolvedValueOnce(ficha()).mockResolvedValue(ficha(otra))
      const cliente = new QueryClient()
      const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
      const vista = renderHook(() => ({ accion: useWorkOrderAction('v1'), detalle: useWorkOrderDetail('v1', 'w1') }), { wrapper })
      await waitFor(() => expect(vista.result.current.detalle.data?.version).toBe(1))
      const apagada: boolean[] = []
      cliente.getQueryCache().subscribe(() => apagada.push(!!cliente.getQueryState(FICHA)?.isInvalidated))
      const accion = () => new Promise<FichaVista>(listo => setTimeout(() => listo(ficha({ version: 2 })), tarda))
      await act(() => vista.result.current.accion.mutateAsync(accion))
      await act(() => new Promise(r => setTimeout(r, 20)))
      return { ...vista, cliente, apagada }
    }

    it('🔴 la respuesta se perdió, se averiguó después y mientras tanto otra persona la cambió: queda como está hoy', async () => {
      const { result, cliente, apagada } = await tocar(1_050, { version: 3, promisedOn: '2027-02-14' })
      expect(cliente.getQueryData(FICHA)).toMatchObject({ version: 3, promisedOn: '2027-02-14' })
      expect(result.current.detalle.data?.version).toBe(3)
      expect(apagada).not.toContain(true) // de fondo: sus botones siguen prendidos
    })

    it('la que contestó en su momento no se vuelve a pedir: cada lectura trae otras ligas y las fotos parpadearían', async () => {
      await tocar(0, { version: 3 })
      expect(getWorkOrder).toHaveBeenCalledTimes(1)
    })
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

describe('useCashRegisters', () => {
  const caja = (register: string) => ({
    open: [{ register, name: register, openedAt: '2027-01-10T15:00:00.000Z', openedBy: 'María' }],
    usesCash: true,
  })
  const abrir = (abierta: boolean) => {
    const cliente = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    return { cliente, ...renderHook(p => useCashRegisters('v1', p.abierta), { wrapper, initialProps: { abierta } }) }
  }

  it('con la ventana cerrada no se pide nada', async () => {
    getCashRegisters.mockResolvedValue(caja('PRINCIPAL'))
    abrir(false)
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(getCashRegisters).not.toHaveBeenCalled()
  })

  it('🔴 cada vez que se abre se pregunta de nuevo, y mientras tanto no ofrece la caja de antes: pudo cerrarse', async () => {
    getCashRegisters
      .mockResolvedValueOnce(caja('PRINCIPAL'))
      .mockImplementationOnce(async () => (await new Promise(r => setTimeout(r, 20)), caja('BARRA')))
    const { result, rerender } = abrir(true)
    await waitFor(() => expect(result.current.data?.open[0].register).toBe('PRINCIPAL'))
    rerender({ abierta: false })
    rerender({ abierta: true })
    expect(result.current.data).toBeUndefined()
    await waitFor(() => expect(result.current.data?.open[0].register).toBe('BARRA'))
  })

  it('con la ventana abierta, una acción que falla la vuelve a pedir: la caja pudo cerrarse entre escoger y guardar', async () => {
    getCashRegisters.mockResolvedValueOnce(caja('PRINCIPAL')).mockResolvedValue(caja('BARRA'))
    const cliente = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
    const { result } = renderHook(() => ({ cajas: useCashRegisters('v1', true), accion: useWorkOrderAction('v1') }), { wrapper })
    await waitFor(() => expect(result.current.cajas.data?.open[0].register).toBe('PRINCIPAL'))
    await act(() => result.current.accion.mutateAsync(() => Promise.reject(new Error('caja'))).catch(() => undefined))
    await waitFor(() => expect(result.current.cajas.data?.open[0].register).toBe('BARRA'))
  })
})
