import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import { vigilarCostos } from '../costosAlDia'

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

it('🔴 al quitarlo, lo guardado se tira y lo abierto se vuelve a pedir; no se repite en cada lectura', async () => {
  let pedidos = 0
  const abierta = new QueryObserver(qc, { queryKey: ['ordenes', 'v1'], queryFn: async () => ({ costo: ++pedidos === 1 ? 5 : null }) })
  const soltar = abierta.subscribe(() => {})
  await expect.poll(() => abierta.getCurrentResult().data).toEqual({ costo: 5 })
  qc.setQueryData(['reporte', 'v1'], { cost: 5 })

  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER' })
  expect(qc.getQueryData(['reporte', 'v1'])).toEqual({ cost: 5 }) // la primera lectura no tira nada
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER', costosOcultos: true })
  expect(qc.getQueryData(['reporte', 'v1'])).toBeUndefined()
  await expect.poll(() => abierta.getCurrentResult().data).toEqual({ costo: null })
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER', costosOcultos: true })
  expect(pedidos).toBe(2)
  soltar()
})

it('al darlo, lo abierto se vacía hasta que llega con su costo: lo guardado traía `null`', async () => {
  let pedidos = 0
  const abierta = new QueryObserver(qc, { queryKey: ['ordenes', 'v1'], queryFn: async () => ({ costo: ++pedidos === 1 ? null : 5 }) })
  const soltar = abierta.subscribe(() => {})
  await expect.poll(() => abierta.getCurrentResult().data).toEqual({ costo: null })
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER', costosOcultos: true })
  qc.setQueryData(accessQueryKey('v1'), { role: 'MANAGER' })
  expect(abierta.getCurrentResult().data).toBeUndefined()
  await expect.poll(() => abierta.getCurrentResult().data).toEqual({ costo: 5 })
  soltar()
})
