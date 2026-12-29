import axios, { type InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'

/**
 * hz:dffff673:D9 (Codex código r22 #2): preguntar por un guardado de antes puede contestar 401 porque la sesión se cerró en otra pestaña. En el panel
 * manda a iniciar sesión; en un registro o una invitación a medio llenar borraba lo escrito, y ahí no hace falta sesión.
 */
const QUIEN = 'aaaaaaaa-1'
const contesta = async (config: InternalAxiosRequestConfig) => {
  const pregunta = config.url!.endsWith('/envios/cerrar')
  return { status: pregunta ? 401 : 200, statusText: '', headers: { 'x-envio-unico': pregunta ? '1' : QUIEN }, config, data: '{}' }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
  sessionStorage.clear()
})

it.each([
  ['/signup', '/signup'],
  ['/invite/x', '/invite/x'],
  ['/receipts/public/x', '/receipts/public/x'],
  ['/venues/tienda/home', '/login?returnTo=%2Fvenues%2Ftienda%2Fhome'],
])('en %s, el 401 de esa pregunta deja la página en %s', async (pagina, queda) => {
  vi.useFakeTimers()
  vi.spyOn(axios, 'getAdapter').mockReturnValue(contesta as never)
  vi.stubGlobal('location', { pathname: pagina, search: '', hash: '', href: pagina, origin: 'http://localhost', hostname: 'localhost' })
  const ahora = Date.now()
  sessionStorage.setItem('guardados-pendientes', JSON.stringify([{ numero: 'envio_x_aaaaaaaa', desde: ahora, hasta: ahora, de: QUIEN }]))
  const { default: api, guardados } = await import('@/api')
  await api.get('/api/v1/dashboard/auth/status')
  await vi.advanceTimersByTimeAsync(5_000)
  expect(guardados.estado().pendiente).toBe(true) // se sigue sabiendo que falta
  expect(window.location.href).toBe(queda)
})
