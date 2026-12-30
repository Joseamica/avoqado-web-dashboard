import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import { accessQueryKey } from '@/hooks/access-query-key'
import { sinEnsenarlosAMedias, vigilarCostos } from '../costosAlDia'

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

describe('al darlo, se enseñan al recargar', () => {
  const VE = { role: 'MANAGER' } as never
  const NO_VE = { role: 'MANAGER', costosOcultos: true } as never
  const AL_RECARGAR = { role: 'MANAGER', costosOcultos: true, costosAlRecargar: true }

  it('🔴 lo abierto no se toca ni se vuelve a pedir: ni «$0.00» copiado en una ventana, ni un importe que no se pudo releer (panel r3 #1 a #3)', () => {
    qc.setQueryData(['ordenes', 'v1'], { total: null })
    qc.setQueryData(accessQueryKey('v1'), NO_VE)
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toEqual(AL_RECARGAR)
    expect(qc.getQueryState(['ordenes', 'v1'])).toMatchObject({ data: { total: null }, isInvalidated: false })
    // La siguiente lectura dice lo mismo; si se lo vuelven a quitar, ya no se ofrece.
    qc.setQueryData(accessQueryKey('v1'), AL_RECARGAR)
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toEqual(AL_RECARGAR)
    expect(sinEnsenarlosAMedias(qc, 'v1', NO_VE)).toBe(NO_VE)
  })

  it('🔴 al recargar, lo tapado llega ANTES que el permiso: no se enseñan sobre eso, y a los 5 s se vuelve a preguntar (panel r4 #1)', async () => {
    vi.useFakeTimers()
    const releer = vi.spyOn(qc, 'invalidateQueries')
    responde = { status: 200, data: [{ total: null }], headers: { 'x-costos-ocultos': '1' } }
    await api.get(LA_ORDEN)
    await api.get(LA_ORDEN)
    expect(sinEnsenarlosAMedias(qc, 'v2', VE)).toBe(VE)
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toEqual(AL_RECARGAR)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(releer).toHaveBeenCalledTimes(1)
    // Con el internet malo el permiso tarda: la marca no caduca a los 5 min (cierre r1 #2).
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    vi.useRealTimers()
    // Un permiso tardío de quien salió no se la quita a quien entró (r5 H1); al cerrar sesión se olvida.
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toEqual(AL_RECARGAR)
    qc.clear()
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toBe(VE)
  })

  it('🔴 se los quitan otra vez con el aviso a la vista: deja de ofrecerse (panel r4 #3)', async () => {
    qc.setQueryData(accessQueryKey('v1'), AL_RECARGAR)
    responde = { status: 200, data: [], headers: { 'x-costos-ocultos': '1' } }
    await api.get(LA_ORDEN)
    expect(permiso()).toEqual({ role: 'MANAGER', costosOcultos: true })
  })

  it('al abrir el panel, o sin cambio, el permiso queda como llegó', () => {
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toBe(VE)
    qc.setQueryData(accessQueryKey('v2'), NO_VE)
    qc.setQueryData(accessQueryKey('v1'), VE)
    expect(sinEnsenarlosAMedias(qc, 'v1', VE)).toBe(VE)
    expect(sinEnsenarlosAMedias(qc, 'v1', NO_VE)).toBe(NO_VE)
  })
})
