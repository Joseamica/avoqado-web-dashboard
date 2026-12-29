// hz:dffff673:D9 · la pieza está puesta en `api` (y sólo ahí), y un guardado perdido no prende el reintento a ciegas de `api.ts`.
import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const RAIZ = path.resolve(__dirname, '..')
const salieron: InternalAxiosRequestConfig[] = []
let perder = false
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  const mandar = async (config: InternalAxiosRequestConfig) => {
    salieron.push(config)
    if (perder && config.method !== 'get') throw new real.AxiosError('Network Error', 'ERR_NETWORK', config)
    return {
      status: 200,
      statusText: '',
      headers: { 'content-type': 'application/json', 'x-envio-unico': 'sesion-a', 'x-envio-estado': 'nuevo' },
      config,
      data: '{}',
    }
  }
  return { ...real, default: Object.assign(real.default, { getAdapter: () => mandar }) }
})

beforeEach(() => {
  salieron.length = 0
  perder = false
  vi.resetModules()
})
afterEach(() => vi.useRealTimers())

describe('`api` guarda seguro', () => {
  it('🔴 un PUT perdido ya no se repite a ciegas: se repite con su número', async () => {
    vi.useFakeTimers()
    const { default: api, getConnectionStatus } = await import('@/api')
    await api.get('/api/v1/dashboard/venues/v1')
    perder = true
    const guardado = api.put('/api/v1/dashboard/venues/v1/products/p1', { price: 10 }).catch(e => e)
    await vi.advanceTimersByTimeAsync(1500)
    const urls = salieron.slice(1).map(c => new URL(c.url!, 'http://x').pathname)
    expect(urls).toEqual(Array(2).fill('/api/v1/dashboard/una-vez/venues/v1/products/p1'))
    const [uno, dos] = salieron.slice(1).map(c => AxiosHeaders.from(c.headers).get('Idempotency-Key'))
    expect(uno).toMatch(/^envio_[0-9a-f-]{32,36}_sesion-a$/) // con la persona que lo pidió, desde el primero
    expect(dos).toBe(uno)
    expect(getConnectionStatus()).toMatchObject({ isServerReachable: false, pendiente: true })
    perder = false
    await vi.advanceTimersByTimeAsync(3000)
    expect(await guardado).toMatchObject({ status: 200 })
  })

  it('lo que trae su propia llave en el cuerpo sale como siempre', async () => {
    const { default: api } = await import('@/api')
    await api.get('/api/v1/dashboard/venues/v1')
    await api.post('/api/v1/dashboard/venues/v1/refunds', { idempotencyKey: 'mia' })
    expect(AxiosHeaders.from(salieron[1].headers).get('Idempotency-Key')).toBeUndefined()
  })
})

// Un cliente nuevo con sesión se saltaría la pieza sin que nadie lo note.
it('sólo `api.ts` crea un cliente de axios con sesión', () => {
  const archivos = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory()
        ? e.name === '__tests__'
          ? []
          : archivos(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    )
  const crean = archivos(RAIZ).filter(f =>
    readFileSync(f, 'utf8')
      .split('axios.create(')
      .slice(1)
      .some(resto => !resto.split(')\n')[0].includes('withCredentials: false')),
  )
  expect(crean.map(f => path.relative(RAIZ, f))).toEqual(['api.ts'])
})
