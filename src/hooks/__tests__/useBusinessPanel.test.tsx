import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBusinessPanel, type PanelQuery, type PanelScope } from '../useBusinessPanel'

const m = vi.hoisted(() => ({ get: vi.fn(), user: { id: 'ana' } as object }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: m.user }) }))
vi.mock('@/api', async original => ({ ...(await original<object>()), default: { get: (...a: unknown[]) => m.get(...a) } }))

const TODOS: PanelScope = { kind: 'ALL' }
const HOY: PanelQuery = { period: 'today' }
const AYER: PanelQuery = { period: 'yesterday' }

// La forma del SERVIDOR: el panel viene dentro de `{ success, data }`.
const respuesta = (asOf: string) => ({ data: { success: true, data: { asOf } } })
const enCamino = () => {
  let resolver: (v: unknown) => void
  let rechazar: (e: unknown) => void
  m.get.mockReturnValueOnce(new Promise((resolve, reject) => ((resolver = resolve), (rechazar = reject))))
  return { llega: (v: unknown) => act(async () => resolver(v)), falla: (e: unknown) => act(async () => rechazar(e)) }
}
const pasan = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** El SERVIDOR no contestó a tiempo: no se reintenta. */
const PLAZO_VENCIDO = { code: 'ECONNABORTED' }
const SIN_PERMISO = Object.assign(new Error('403'), { response: { status: 403 } })

function montar(scope: PanelScope = TODOS, query: PanelQuery = HOY) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(p => useBusinessPanel(p.scope, p.query), { wrapper, initialProps: { scope, query } })
}

afterEach(() => {
  m.user = { id: 'ana' }
  cleanup() // antes de volver a estar en línea: si no, pide otra vez y su reintento cae en la prueba siguiente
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
      [
        '/api/v1/dashboard/my-businesses/overview',
        expect.objectContaining({ params: { period: 'today' }, signal: expect.any(AbortSignal) }),
      ],
      [
        '/api/v1/dashboard/organizations/org-1/panel',
        expect.objectContaining({
          params: { period: 'custom', from: '2026-12-01', to: '2026-12-02', venueIds: 'v1,v2' },
          signal: expect.any(AbortSignal),
        }),
      ],
    ])
  })

  it('primera lectura: cargando; luego listo, sin «actualizando»', async () => {
    const { llega } = enCamino()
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

    const { llega } = enCamino()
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

  it('una falla pasajera se reintenta sola; si sigue, caido, y «reintentar» vuelve a pedir', async () => {
    vi.useFakeTimers()
    m.get.mockRejectedValue(new Error('503'))
    const { result } = montar()
    await pasan(2_000)
    expect(result.current.estado).toBe('cargando')
    await pasan(2_000)
    expect(result.current).toMatchObject({ panel: null, estado: 'caido', noSeActualizo: false })
    expect(m.get).toHaveBeenCalledTimes(4)

    m.get.mockResolvedValue(respuesta('a'))
    act(() => result.current.reintentar())
    await pasan(1)
    expect(result.current.panel).toEqual({ asOf: 'a' })
  })

  it('si el SERVIDOR se queda colgado, a los 30 s está caido, sin volver a esperar otros 30', async () => {
    vi.useFakeTimers()
    // Como axios: sin `timeout`, espera para siempre.
    m.get.mockImplementation((_, { timeout }) => new Promise((_, no) => timeout && setTimeout(no, timeout, PLAZO_VENCIDO)))
    const { result } = montar()
    await pasan(29_000)
    expect(result.current.estado).toBe('cargando')
    await pasan(1_100)
    expect(result.current).toMatchObject({ panel: null, estado: 'caido' })
    expect(m.get).toHaveBeenCalledTimes(1)
  })

  it('un refresco que falla conserva las cifras y avisa; cuando sale bien se quita el aviso', async () => {
    vi.useFakeTimers()
    focusManager.setFocused(true)
    m.get.mockResolvedValueOnce(respuesta('a'))
    const { result } = montar()
    await pasan(1)
    expect(result.current).toMatchObject({ estado: 'listo', noSeActualizo: false })

    m.get.mockRejectedValue(PLAZO_VENCIDO)
    await pasan(300_000)
    await pasan(10)
    expect(result.current).toMatchObject({ panel: { asOf: 'a' }, estado: 'listo', actualizando: false, noSeActualizo: true })

    m.get.mockResolvedValue(respuesta('b'))
    act(() => result.current.reintentar())
    await pasan(10)
    expect(result.current).toMatchObject({ panel: { asOf: 'b' }, estado: 'listo', noSeActualizo: false })
  })

  it.each<[string, PanelQuery]>([
    ['otra fecha', AYER],
    ['otras sucursales', { period: 'today', venueIds: ['v1'] }],
  ])('si falla la lectura de %s: caido, y ni «reintentar» ni el refresco repintan las cifras anteriores', async (_, otra) => {
    vi.useFakeTimers()
    focusManager.setFocused(true)
    m.get.mockResolvedValueOnce(respuesta('anterior'))
    const { result, rerender } = montar()
    await pasan(1)
    expect(result.current.estado).toBe('listo')

    m.get.mockRejectedValue(PLAZO_VENCIDO)
    rerender({ scope: TODOS, query: otra })
    await pasan(10)
    expect(result.current).toMatchObject({ panel: null, estado: 'caido', actualizando: false, noSeActualizo: false })

    for (const pedirOtraVez of [() => act(() => result.current.reintentar()), () => pasan(300_000)]) {
      const { falla } = enCamino()
      await pedirOtraVez()
      await pasan(10)
      expect(result.current).toMatchObject({ panel: null, estado: 'cargando', actualizando: false }) // mientras llega, tampoco
      await falla(PLAZO_VENCIDO)
      await pasan(10)
      expect(result.current).toMatchObject({ panel: null, estado: 'caido' })
    }
  })

  it('un 403 en el refresco quita las cifras, y tampoco vuelven al cambiar de fecha', async () => {
    m.get.mockResolvedValueOnce(respuesta('a'))
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    m.get.mockRejectedValue(SIN_PERMISO)
    act(() => result.current.reintentar())
    await waitFor(() => expect(result.current.estado).toBe('caido'))
    expect(result.current).toMatchObject({ panel: null, actualizando: false, noSeActualizo: false })

    enCamino()
    rerender({ scope: TODOS, query: AYER })
    expect(result.current).toMatchObject({ panel: null, estado: 'cargando', actualizando: false })
  })

  it('un 403 borra también las fechas ya vistas de ese negocio, y no las de otro', async () => {
    const NEGOCIO: PanelScope = { kind: 'ORGANIZATION', organizationId: 'org-1' }
    m.get.mockResolvedValueOnce(respuesta('otro')).mockResolvedValueOnce(respuesta('hoy')).mockRejectedValue(SIN_PERMISO)
    const { result, rerender } = montar(NEGOCIO)
    await waitFor(() => expect(result.current.panel).toEqual({ asOf: 'otro' }))
    rerender({ scope: TODOS, query: HOY })
    await waitFor(() => expect(result.current.panel).toEqual({ asOf: 'hoy' }))
    rerender({ scope: TODOS, query: AYER })
    await waitFor(() => expect(result.current.estado).toBe('caido'))

    enCamino()
    rerender({ scope: TODOS, query: HOY })
    expect(result.current).toMatchObject({ panel: null, estado: 'cargando' })
    rerender({ scope: NEGOCIO, query: HOY })
    expect(result.current.panel).toEqual({ asOf: 'otro' })
  })

  it('después de un 403, las cifras no vuelven tras otra falla ni al cambiar de fecha', async () => {
    m.get.mockResolvedValueOnce(respuesta('a'))
    const { result, rerender } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))

    m.get.mockRejectedValue(SIN_PERMISO)
    act(() => result.current.reintentar())
    await waitFor(() => expect(result.current.estado).toBe('caido'))
    expect(m.get).toHaveBeenCalledTimes(2) // reintentar un 403 no lo arregla

    m.get.mockRejectedValue(PLAZO_VENCIDO)
    act(() => result.current.reintentar())
    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(result.current.estado).toBe('caido'))
    expect(result.current).toMatchObject({ panel: null, actualizando: false })

    enCamino()
    rerender({ scope: TODOS, query: AYER })
    expect(result.current).toMatchObject({ panel: null, estado: 'cargando', actualizando: false })
  })

  it('dos toques a «Reintentar» con la respuesta lenta son una sola petición, y mientras llega lo dice', async () => {
    m.get.mockResolvedValueOnce(respuesta('a'))
    const { result } = montar()
    await waitFor(() => expect(result.current.estado).toBe('listo'))
    expect(result.current.reintentando).toBe(false)

    const { llega } = enCamino()
    act(() => result.current.reintentar())
    await waitFor(() => expect(result.current.reintentando).toBe(true))
    act(() => result.current.reintentar())
    expect(m.get).toHaveBeenCalledTimes(2)
    expect(m.get.mock.calls[1][1].signal.aborted).toBe(false)

    await llega(respuesta('b'))
    await waitFor(() => expect(result.current).toMatchObject({ panel: { asOf: 'b' }, reintentando: false }))
  })

  it('al cambiar de fecha antes de que llegue la respuesta, la petición descartada se cancela', async () => {
    enCamino()
    const { rerender } = montar()
    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(1))
    const { signal } = m.get.mock.calls[0][1]
    expect(signal.aborted).toBe(false)

    enCamino()
    rerender({ scope: TODOS, query: AYER })
    expect(signal.aborted).toBe(true)
  })

  it('se vuelve a pedir a los 5 minutos sólo con la pestaña a la vista, y al volver a ella si pasaron 30 s', async () => {
    vi.useFakeTimers()
    focusManager.setFocused(true)
    m.get.mockResolvedValue(respuesta('a'))
    const { result } = montar()
    const irse = () => act(() => focusManager.setFocused(false))
    const volver = () => act(() => focusManager.setFocused(true))

    await pasan(1)
    expect(m.get).toHaveBeenCalledTimes(1)
    await pasan(20_000)
    irse()
    volver()
    await pasan(1)
    expect(m.get).toHaveBeenCalledTimes(1) // ir y volver enseguida no repite la petición
    await pasan(279_000)
    expect(m.get).toHaveBeenCalledTimes(1)
    await pasan(1_000)
    expect(m.get).toHaveBeenCalledTimes(2)

    irse()
    await pasan(900_000)
    expect(m.get).toHaveBeenCalledTimes(2)

    const { llega } = enCamino()
    volver()
    await pasan(1)
    expect(m.get).toHaveBeenCalledTimes(3)
    expect(result.current).toMatchObject({ estado: 'listo', actualizando: false }) // refrescar las mismas cifras no prende nada
    await llega(respuesta('b'))
    await pasan(1)
    expect(result.current).toMatchObject({ panel: { asOf: 'b' } })
  })

  describe('un 403 que dice por qué, para quien ve sucursales que no son suyas', () => {
    const negado = (code: string) => Object.assign(new Error('403'), { response: { status: 403, data: { code } } })

    it.each(['SIN_VARIAS_SUCURSALES', 'SUCURSAL_AJENA'])(
      '%s: sin cifras y con su razón, también mientras se vuelve a preguntar',
      async code => {
        m.user = { id: 'gina', zonePanel: { venues: 2 } }
        m.get.mockResolvedValueOnce(respuesta('a'))
        const { result, rerender } = montar()
        await waitFor(() => expect(result.current).toMatchObject({ estado: 'listo', negado: null }))

        m.get.mockRejectedValueOnce(negado(code))
        act(() => result.current.reintentar())
        await waitFor(() => expect(result.current).toMatchObject({ panel: null, estado: 'caido', negado: code }))

        const { llega } = enCamino()
        act(() => result.current.reintentar())
        await waitFor(() => expect(result.current.reintentando).toBe(true))
        expect(result.current).toMatchObject({ panel: null, estado: 'caido', negado: code })
        await llega(respuesta('b')) // le regresaron el permiso
        await waitFor(() => expect(result.current).toMatchObject({ panel: { asOf: 'b' }, estado: 'listo', negado: null }))

        // La razón es de lo que se pidió: con otras fechas no se arrastra.
        m.get.mockRejectedValueOnce(negado(code))
        act(() => result.current.reintentar())
        await waitFor(() => expect(result.current.negado).toBe(code))
        enCamino()
        rerender({ scope: TODOS, query: AYER })
        expect(result.current).toMatchObject({ panel: null, estado: 'cargando', negado: null })
      },
    )

    it.each([
      ['al dueño, que no ve ninguna ajena, le contesta como siempre', { id: 'ana' }, 'SUCURSAL_AJENA'],
      ['una razón que este panel no conoce es un 403 cualquiera', { id: 'gina', zonePanel: { venues: 2 } }, 'OTRA'],
    ])('%s', async (_, user, code) => {
      m.user = user
      m.get.mockRejectedValue(negado(code))
      const { result } = montar()
      await waitFor(() => expect(result.current).toMatchObject({ panel: null, estado: 'caido', negado: null }))
    })
  })
})
