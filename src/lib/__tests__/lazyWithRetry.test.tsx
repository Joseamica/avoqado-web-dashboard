import { Suspense } from 'react'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearChunkReloadGuard, isChunkLoadError, lazyWithRetry, reloadForChunkError } from '../lazyWithRetry'

const pagina = (version: string) => `<div id="root"></div><script type="module" src="/assets/index-${version}.js"></script>`
const publicar = (version: string) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(pagina(version))),
  )

/** Una falla nueva, con la página recién cargada: cuántas recargas pide. */
async function fallar(veces = 1): Promise<number> {
  const reload = vi.fn()
  for (let i = 0; i < veces; i++) {
    await reloadForChunkError(reload)
    await vi.advanceTimersByTimeAsync(60 * 60_000) // una hora entre fallas: el tiempo no reabre nada
  }
  return reload.mock.calls.length
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  publicar('a')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('reloadForChunkError (hz:18da2479:D1)', () => {
  it('🔴 una pieza que falla siempre recarga dos veces y ya, tarde lo que tarde cada intento', async () => {
    expect(await fallar(6)).toBe(2)
  })

  it('🔴 una versión nueva sí recarga, aunque la anterior ya haya gastado las suyas hace un momento', async () => {
    expect(await fallar(3)).toBe(2)
    publicar('b')
    expect(await fallar(6)).toBe(2)
  })

  it('una misma falla que avisa por varios lados recarga una sola vez, y todos reciben la misma respuesta', async () => {
    const reload = vi.fn()
    expect(await Promise.all([reloadForChunkError(reload), reloadForChunkError(reload)])).toEqual([true, true])
    expect(reload).toHaveBeenCalledTimes(1)
    await vi.runAllTimersAsync()
  })

  it.each([
    ['no contesta', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'contesta la página de otro (WiFi que pide aceptar condiciones)',
      async () => new Response('<script type="module" src="/x.js"></script>'),
    ],
    ['contesta un error', async () => new Response(pagina('z'), { status: 503 })],
  ])('si el sitio %s, cuenta como la misma versión', async (_caso, respuesta) => {
    vi.stubGlobal('fetch', vi.fn(respuesta))
    expect(await fallar(6)).toBe(2)
  })

  it('«Reintentar» borra la cuenta', async () => {
    await fallar(3)
    clearChunkReloadGuard()
    expect(await fallar()).toBe(1)
  })

  it('🔴 que otra pantalla cargue bien NO reabre la cuenta (era el bucle de dashboardv2, 8-oct)', async () => {
    await fallar(2)
    vi.useRealTimers()
    const Menu = lazyWithRetry(async () => ({ default: () => <p>menú</p> }))
    render(
      <Suspense fallback={null}>
        <Menu />
      </Suspense>,
    )
    await screen.findByText('menú')
    vi.useFakeTimers()
    expect(await fallar()).toBe(0)
  })

  it('sin red no recarga: cambiaría la página por la de «sin internet» del navegador', async () => {
    const red = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await fallar()).toBe(0)
    red.mockReturnValue(true)
    expect(await fallar()).toBe(1)
  })

  it('sin sessionStorage no recarga, porque no podría frenar el bucle', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(await fallar()).toBe(0)
  })
})

describe('isChunkLoadError', () => {
  it('reconoce errores de pieza faltante, en Error o en el error de ruta', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'))).toBe(true)
    expect(isChunkLoadError(new SyntaxError("Unexpected token '<'"))).toBe(true)
    expect(isChunkLoadError({ statusText: 'Loading chunk 12 failed' })).toBe(true)
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})
