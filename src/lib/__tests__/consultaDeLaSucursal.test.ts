// hz:025bca09:D3: las pantallas que comparten la copia de la sucursal la leen con la misma función: si una usara otra, su lectura en camino
// (sin plazo) se la daría TanStack a «Información Básica» y la dejaría esperando para siempre.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { consultaDeLaSucursal } from '../consultaDeLaSucursal'

const h = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: h.get } }))

const archivos = (carpeta: string): string[] =>
  readdirSync(carpeta).flatMap(nombre => {
    const ruta = join(carpeta, nombre)
    if (statSync(ruta).isDirectory()) return nombre === '__tests__' ? [] : archivos(ruta)
    return /\.tsx?$/.test(nombre) && !/\.test\.tsx?$/.test(nombre) ? [ruta] : []
  })

describe('consultaDeLaSucursal', () => {
  it('lee con plazo', async () => {
    h.get.mockResolvedValue({ data: { id: 'v1' } })
    expect(await consultaDeLaSucursal('v1').queryFn()).toEqual({ id: 'v1' })
    expect(h.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1', { timeout: 15_000 })
  })

  it('no repite un 404 ni un plazo agotado; lo demás, dos veces', () => {
    const { retry } = consultaDeLaSucursal('v1')
    expect(retry(0, { response: { status: 404 } })).toBe(false)
    expect(retry(0, { code: 'ECONNABORTED' })).toBe(false)
    expect([0, 1, 2].map(n => retry(n, new Error('Network Error')))).toEqual([true, true, false])
  })

  it('nadie más pide esa clave con su propia lectura', () => {
    const propias = archivos(join(process.cwd(), 'src')).filter(ruta =>
      /useQuery[^]{0,400}queryKey: \['get-venue-data'/.test(readFileSync(ruta, 'utf8')),
    )
    expect(propias).toEqual([])
  })
})
