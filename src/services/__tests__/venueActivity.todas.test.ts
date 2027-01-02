/** La descarga de la bitácora junta todas las páginas de lo que se ve en pantalla (hz:a42a8345:D2). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DemasiadosMovimientos, getTodaLaBitacora, TOPE_DE_LA_DESCARGA } from '@/services/venueActivity.service'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: m.get } }))

const pagina = (desde: number, cuantas: number, total: number, personas: Record<string, string> = {}) => ({
  data: {
    data: {
      logs: Array.from({ length: cuantas }, (_, i) => ({ id: `l${desde + i}` })),
      personas,
      pagination: { page: 1, pageSize: 100, total, totalPages: Math.ceil(total / 100) },
    },
  },
})
const pedidos = () => m.get.mock.calls.map(([url]) => Object.fromEntries(new URLSearchParams(String(url).split('?')[1])))

beforeEach(() => m.get.mockReset())

describe('getTodaLaBitacora', () => {
  it('junta las páginas de 100 con el mismo filtro, y los nombres de todas', async () => {
    m.get.mockResolvedValueOnce(pagina(0, 100, 130, { a: 'Ana' })).mockResolvedValueOnce(pagina(100, 30, 130, { b: 'Beto' }))
    const avance = vi.fn()
    const r = await getTodaLaBitacora('v1', { action: 'X', page: 3, pageSize: 25 }, avance)
    expect(r.logs).toHaveLength(130)
    expect(r.personas).toEqual({ a: 'Ana', b: 'Beto' })
    expect(pedidos()).toEqual([
      { action: 'X', page: '1', pageSize: '100' },
      { action: 'X', page: '2', pageSize: '100' },
    ])
    expect(avance.mock.calls).toEqual([
      [100, 130],
      [130, 130],
    ])
  })

  it('si alguien hace algo mientras baja, no falla ni repite: lo que ya estaba sale completo', async () => {
    // Entró uno nuevo arriba: todo se recorre un lugar y el último de la página 1 llega otra vez.
    m.get
      .mockResolvedValueOnce(pagina(0, 100, 200))
      .mockResolvedValueOnce(pagina(99, 100, 201))
      .mockResolvedValueOnce(pagina(199, 1, 201))
    const r = await getTodaLaBitacora('v1', {})
    expect(r.logs.map(l => l.id)).toEqual(Array.from({ length: 200 }, (_, i) => `l${i}`))
  })

  it('🔴 si falta alguno, falla en vez de bajar un archivo incompleto', async () => {
    m.get.mockResolvedValueOnce(pagina(0, 100, 130)).mockResolvedValueOnce(pagina(101, 29, 130))
    await expect(getTodaLaBitacora('v1', {})).rejects.toThrow()
  })

  it('si no caben en un archivo lo dice con cuántos son, y no sigue pidiendo', async () => {
    m.get.mockResolvedValueOnce(pagina(0, 100, TOPE_DE_LA_DESCARGA + 1))
    const error = await getTodaLaBitacora('v1', {}).catch(e => e)
    expect(error).toBeInstanceOf(DemasiadosMovimientos)
    expect(error.total).toBe(TOPE_DE_LA_DESCARGA + 1)
    expect(m.get).toHaveBeenCalledTimes(1)
  })
})
