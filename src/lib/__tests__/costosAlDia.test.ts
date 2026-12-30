import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import { antesDeEnsenarCostos, vigilarCostos } from '../costosAlDia'

// hz:e255fb63:D1 (Codex panel r1) · El dueño quita «Ver costos» mientras el gerente tiene el panel abierto.
let qc: QueryClient
let dejar: () => void
let responde: { status: number; data: unknown; headers: Record<string, string> }
const adaptador = api.defaults.adapter

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  dejar = vigilarCostos(qc)
  api.defaults.adapter = async config => {
    const r = { ...responde, statusText: '', config }
    if (r.status >= 400) throw Object.assign(new Error('403'), { isAxiosError: true, config, response: r })
    return r as never
  }
})
afterEach(() => {
  dejar()
  api.defaults.adapter = adaptador
  qc.clear()
})
const permiso = (venueId = 'v1') => qc.getQueryData<{ costosOcultos?: boolean; role: string }>(accessQueryKey(venueId))
const LA_ORDEN = '/api/v1/dashboard/venues/v1/inventory/purchase-orders'

it('🔴 cuando llega la respuesta tapada, el permiso ya está corregido: nadie pinta «$0.00»', async () => {
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER' }, { updatedAt: 1_000 })
  qc.setQueryData(accessQueryKey('v2'), { role: 'MANAGER' })
  responde = { status: 200, data: [{ total: null }], headers: { 'x-costos-ocultos': '1' } }
  const alRecibir = await api.get(LA_ORDEN).then(() => permiso()?.costosOcultos)
  expect(alRecibir).toBe(true)
  expect(permiso()?.role).toBe('MANAGER')
  expect(permiso('v2')?.costosOcultos).toBeUndefined() // la otra sucursal no cambia
  expect(qc.getQueryState(accessQueryKey('v1'))?.dataUpdatedAt).toBe(1_000) // los demás permisos se releen a su hora
})

it('🔴 un «no puedes ver costos» también lo corrige, y el error le llega a la pantalla', async () => {
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER' })
  responde = { status: 403, data: { code: 'COSTOS_OCULTOS' }, headers: {} }
  await expect(api.get(LA_ORDEN)).rejects.toThrow('403')
  expect(permiso()?.costosOcultos).toBe(true)
})

it('una respuesta sin la marca (o un SERVIDOR anterior) no cambia nada', async () => {
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER' })
  qc.setQueryData(['reporte', 'v1'], { cost: 5 })
  responde = { status: 200, data: [], headers: {} }
  await api.get(LA_ORDEN)
  expect(permiso()).toEqual({ role: 'MANAGER' })
  expect(qc.getQueryData(['reporte', 'v1'])).toEqual({ cost: 5 })
})

it('🔴 al quitarlo, lo que la persona ya había visto se queda como estaba, y a los 5 s se pregunta cuál es el permiso de verdad (r2 #6)', async () => {
  vi.useFakeTimers()
  let lecturas = 0
  const soltar = new QueryObserver(qc, {
    queryKey: accessQueryKey('v1'),
    queryFn: async () => (lecturas++, { role: 'MANAGER' }),
    initialData: { role: 'MANAGER' },
    staleTime: Infinity,
  }).subscribe(() => {})
  qc.setQueryData(['reporte', 'v1'], { cost: 5 })
  responde = { status: 200, data: [], headers: { 'x-costos-ocultos': '1' } }
  await api.get(LA_ORDEN)
  await api.get(LA_ORDEN)
  expect(permiso()?.costosOcultos).toBe(true)
  expect(qc.getQueryData(['reporte', 'v1'])).toEqual({ cost: 5 })
  await vi.advanceTimersByTimeAsync(6_000)
  expect(lecturas).toBe(1) // el SERVIDOR sólo había tropezado: vuelve a verlos sin recargar
  expect(permiso()?.costosOcultos).toBeUndefined()
  soltar()
  vi.useRealTimers()
})

describe('al darlo, primero se relee y después se enseña', () => {
  const VE = { role: 'MANAGER' } as never
  const NO_VE = { role: 'MANAGER', costosOcultos: true } as never
  const abrir = async (queryKey: unknown[], queryFn: () => Promise<unknown>) => {
    const o = new QueryObserver(qc, { queryKey, queryFn, staleTime: Infinity })
    const soltar = o.subscribe(() => {})
    await expect.poll(() => o.getCurrentResult().data).toBeDefined()
    return { o, soltar }
  }

  it('🔴 lo abierto conserva lo suyo mientras llega, y sólo entonces se contesta que ya puede (r2 #5)', async () => {
    let pedidos = 0
    const vistos: unknown[] = []
    const { o, soltar } = await abrir(['ordenes', { venueId: 'v1' }], async () => ({ costo: ++pedidos === 1 ? null : 5 }))
    const dejarDeVer = o.subscribe(r => vistos.push(r.data))
    qc.setQueryData(['reporte', 'v1'], { cost: null })
    qc.setQueryData(accessQueryKey('v1'), NO_VE)
    expect(await antesDeEnsenarCostos(qc, 'v1', VE)).toEqual(VE)
    expect(o.getCurrentResult().data).toEqual({ costo: 5 })
    expect(vistos).not.toContain(undefined) // nunca se quedó sin datos: la pantalla no se desmonta con lo tecleado
    expect(qc.getQueryData(['reporte', 'v1'])).toBeUndefined() // lo cerrado se vuelve a pedir al abrirlo
    dejarDeVer()
    soltar()
  })

  it('🔴 no toca la sesión, otra sucursal ni lo que cuelga de los permisos (r2 #4 y #5)', async () => {
    let sesion = 0
    const { soltar } = await abrir(['status'], async () => ++sesion)
    qc.setQueryData(['reporte', 'v2'], 1)
    qc.setQueryData([...accessQueryKey('v1'), 'recomendacion'], 1)
    qc.setQueryData(accessQueryKey('v1'), NO_VE)
    await antesDeEnsenarCostos(qc, 'v1', VE)
    expect(sesion).toBe(1)
    expect(qc.getQueryData(['reporte', 'v2'])).toBe(1)
    expect(qc.getQueryData([...accessQueryKey('v1'), 'recomendacion'])).toBe(1)
    soltar()
  })

  it('🔴 si algo no se pudo releer, siguen ocultos: nadie pinta «$0.00»', async () => {
    let pedidos = 0
    const { soltar } = await abrir(['ordenes', 'v1'], async () => {
      if (++pedidos > 1) throw new Error('sin red')
      return { costo: null }
    })
    qc.setQueryData(accessQueryKey('v1'), NO_VE)
    expect(await antesDeEnsenarCostos(qc, 'v1', VE)).toEqual(NO_VE)
    soltar()
  })

  it('sin cambio de permiso no relee nada', async () => {
    let pedidos = 0
    const { soltar } = await abrir(['ordenes', 'v1'], async () => ++pedidos)
    for (const [antes, leido] of [
      [VE, VE],
      [NO_VE, NO_VE],
      [VE, NO_VE],
      [undefined, VE],
    ] as never[][]) {
      qc.removeQueries({ queryKey: accessQueryKey('v1') })
      if (antes) qc.setQueryData(accessQueryKey('v1'), antes)
      expect(await antesDeEnsenarCostos(qc, 'v1', leido)).toBe(leido)
    }
    expect(pedidos).toBe(1)
    soltar()
  })
})
