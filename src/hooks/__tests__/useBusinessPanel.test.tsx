import { act, renderHook, waitFor } from '@testing-library/react'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBusinessPanel, type PanelQuery, type PanelScope } from '../useBusinessPanel'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', async original => ({ ...(await original<object>()), default: { get: (...a: unknown[]) => m.get(...a) } }))

const TODOS: PanelScope = { kind: 'ALL' }
const HOY: PanelQuery = { period: 'today' }
const AYER: PanelQuery = { period: 'yesterday' }

// La forma del SERVIDOR: el panel viene dentro de `{ success, data }`.
const respuesta = (asOf: string) => ({ data: { success: true, data: { asOf } } })
const enCamino = () => {
  let llega: (v: unknown) => void
  m.get.mockReturnValueOnce(new Promise(resolve => (llega = resolve)))
  return (v: unknown) => act(async () => llega(v))
}

function montar(scope: PanelScope = TODOS, query: PanelQuery = HOY) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(p => useBusinessPanel(p.scope, p.query), { wrapper, initialProps: { scope, query } })
}

afterEach(() => {
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

describe('useBusinessPanel', () => {
  it('pide todos mis negocios, o uno, con sus parámetros', async () => {
    m.get.mockResolvedValue(respuesta('a'))
    montar(TODOS, { period: 'today', from: '2026-12-01', to: '2026-12-02', venueIds: [] })
    montar(
      { kind: 'ORGANIZATION', organizationId: 'org-1' },
      { period: 'custom', from: '2026-12-01', to: '2026-12-02', venueIds: ['v1', 'v2'] },
    )

    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2))
    expect(m.get.mock.calls).toEqual([
      ['/api/v1/dashboard/my-businesses/overview', { params: { period: 'today' } }],
      [
        '/api/v1/dashboard/organizations/org-1/panel',
        { params: { period: 'custom', from: '2026-12-01', to: '2026-12-02', venueIds: 'v1,v2' } },
      ],
    ])
  })

  it('primera lectura: cargando; luego listo, sin «actualizando»', async () => {
    const llega = enCamino()
    const { result } = montar()
    expect(result.current).toMatchObject({ panel: null, estado: 'cargando', actualizando: false })

    await llega(respuesta('a'))
    await waitFor(() => expect(result.current.estado).toBe('listo'))
    expect(result.current).toMatchObject({ panel: { asOf: 'a' }, actualizando: false })
  })

  it('al cambiar de fecha se conserva lo anterior y dice actualizando', async () => {
    m.get.mockResolvedValueOnce(respuesta('hoy'))
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    const llega = enCamino()
    rerender({ scope: TODOS, query: AYER })
    expect(result.current).toMatchObject({ panel: { asOf: 'hoy' }, estado: 'listo', actualizando: true })

    await llega(respuesta('ayer'))
    await waitFor(() => expect(result.current.panel).toEqual({ asOf: 'ayer' }))
    expect(result.current.actualizando).toBe(false)
  })

  it('cambiar sólo las sucursales elegidas también pide de nuevo', async () => {
    m.get.mockResolvedValue(respuesta('a'))
    const { rerender } = montar()
    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(1))
    rerender({ scope: TODOS, query: { period: 'today', venueIds: ['v1'] } })
    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2))
  })

  it('al pasar a otro negocio NO se enseñan las cifras del anterior', async () => {
    m.get.mockResolvedValueOnce(respuesta('uno'))
    const { result, rerender } = montar({ kind: 'ORGANIZATION', organizationId: 'org-1' })
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    enCamino()
    rerender({ scope: { kind: 'ORGANIZATION', organizationId: 'org-2' }, query: HOY })
    expect(result.current).toMatchObject({ panel: null, estado: 'cargando', actualizando: false })
  })

  it('sin red: caido, nunca cargando eterno', () => {
    onlineManager.setOnline(false)
    const { result } = montar()
    expect(result.current).toMatchObject({ panel: null, estado: 'caido', actualizando: false })
    expect(m.get).not.toHaveBeenCalled()
  })

  it('sin red al cambiar de fecha: caido, sin las cifras de la fecha anterior', async () => {
    m.get.mockResolvedValueOnce(respuesta('hoy'))
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    act(() => onlineManager.setOnline(false))
    rerender({ scope: TODOS, query: AYER })
    expect(result.current).toMatchObject({ panel: null, estado: 'caido', actualizando: false, noSeActualizo: false })
  })

  it('si falla, caido tras un reintento, y «reintentar» vuelve a pedir', async () => {
    m.get.mockRejectedValue(new Error('503'))
    const { result } = montar()
    await waitFor(() => expect(result.current.estado).toBe('caido'))
    expect(result.current).toMatchObject({ panel: null, noSeActualizo: false })
    expect(m.get).toHaveBeenCalledTimes(2)

    m.get.mockResolvedValue(respuesta('a'))
    act(() => result.current.reintentar())
    await waitFor(() => expect(result.current.panel).toEqual({ asOf: 'a' }))
  })

  it('un refresco que falla conserva las cifras y avisa; cuando sale bien se quita el aviso', async () => {
    m.get.mockResolvedValueOnce(respuesta('a'))
    const { result } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))
    expect(result.current.noSeActualizo).toBe(false)

    // Se va a otra pestaña y vuelve: el refresco falla.
    m.get.mockRejectedValue(new Error('503'))
    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await waitFor(() => expect(result.current.noSeActualizo).toBe(true))
    expect(result.current).toMatchObject({ panel: { asOf: 'a' }, estado: 'listo', actualizando: false })

    m.get.mockResolvedValue(respuesta('b'))
    act(() => result.current.reintentar())
    await waitFor(() => expect(result.current.panel).toEqual({ asOf: 'b' }))
    expect(result.current).toMatchObject({ estado: 'listo', noSeActualizo: false })
  })

  it('si falla la lectura de otra fecha: caido, sin las cifras de la fecha anterior', async () => {
    m.get.mockResolvedValueOnce(respuesta('hoy'))
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    m.get.mockRejectedValue(new Error('503'))
    rerender({ scope: TODOS, query: AYER })
    await waitFor(() => expect(result.current.estado).toBe('caido'))
    expect(result.current).toMatchObject({ panel: null, actualizando: false, noSeActualizo: false })
  })

  it('se vuelve a pedir a los 5 minutos sólo con la pestaña a la vista, y al volver a ella', async () => {
    vi.useFakeTimers()
    focusManager.setFocused(true)
    m.get.mockResolvedValue(respuesta('a'))
    const { result } = montar()
    const pasan = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

    await pasan(1)
    expect(m.get).toHaveBeenCalledTimes(1)
    await pasan(299_000)
    expect(m.get).toHaveBeenCalledTimes(1)
    await pasan(1_000)
    expect(m.get).toHaveBeenCalledTimes(2)

    act(() => focusManager.setFocused(false))
    await pasan(900_000)
    expect(m.get).toHaveBeenCalledTimes(2)

    const llega = enCamino()
    act(() => focusManager.setFocused(true))
    await pasan(1)
    expect(m.get).toHaveBeenCalledTimes(3)
    expect(result.current).toMatchObject({ estado: 'listo', actualizando: true }) // las mismas fechas, puestas al día
    await llega(respuesta('b'))
    await pasan(1)
    expect(result.current).toMatchObject({ panel: { asOf: 'b' }, actualizando: false })
  })
})
