/**
 * hz:99e19f75:D7 — el 401 de una petición que lleva su propia contraseña habla de ESA contraseña, no de la sesión: la pantalla se
 * queda y enseña el motivo. Todo lo demás sigue igual. Usa la instancia de axios de verdad con un adaptador falso.
 */
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import api, { getConnectionStatus } from '@/api'
import { IMPERSONATION_ERROR_CODES, subscribeToImpersonationErrors } from '@/lib/impersonation-errors'

const adaptadorOriginal = api.defaults.adapter
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
  vi.unstubAllGlobals()
})

const RUTA = '/api/v1/invitations/tok-1/accept'
const en = (pathname: string, search = '') => vi.stubGlobal('location', { pathname, search, hash: '', href: pathname + search })
const contesta = (status: number, data: object) => {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    throw new AxiosError(String(status), AxiosError.ERR_BAD_REQUEST, config, null, { status, statusText: '', headers: {}, config, data })
  }
}

describe('conCredencial · el 401 es de la contraseña que se escribió', () => {
  it('🔴 no manda a iniciar sesión y el motivo le llega a la pantalla', async () => {
    en('/invite/tok-1')
    contesta(401, { message: 'Contraseña incorrecta' })
    await expect(api.post(RUTA, { password: 'x' }, { conCredencial: true })).rejects.toMatchObject({
      response: { status: 401, data: { message: 'Contraseña incorrecta' } },
    })
    expect(window.location.href).toBe('/invite/tok-1')
  })

  it.each([
    ['en la invitación', '/invite/tok-1', ''],
    ['en otra pantalla', '/venues/tienda/orders', '?page=2'],
  ])('control: sin la marca, la sesión vencida %s sigue mandando a iniciar sesión y guarda a dónde regresar', async (_n, ruta, search) => {
    en(ruta, search)
    contesta(401, { message: 'No authentication token provided' })
    await expect(api.post(RUTA, {})).rejects.toMatchObject({ response: { status: 401 } })
    expect(window.location.href).toBe(`/login?returnTo=${encodeURIComponent(ruta + search)}`)
  })

  it('control: un rechazo de suplantación se sigue avisando', async () => {
    en('/invite/tok-1')
    const vistos: string[] = []
    const dejarDeOir = subscribeToImpersonationErrors(e => vistos.push(e.code))
    contesta(401, { code: IMPERSONATION_ERROR_CODES.READ_ONLY })
    await expect(api.post(RUTA, { password: 'x' }, { conCredencial: true })).rejects.toMatchObject({ response: { status: 401 } })
    dejarDeOir()
    expect(vistos).toEqual([IMPERSONATION_ERROR_CODES.READ_ONLY])
    expect(window.location.href).toBe('/invite/tok-1')
  })

  it('control: a diferencia de `deFondo`, sin red sí prende «Servidor no disponible»', async () => {
    en('/invite/tok-1')
    api.defaults.adapter = async config => {
      throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
    }
    await expect(api.post(RUTA, { password: 'x' }, { conCredencial: true })).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })
    expect(getConnectionStatus().isServerReachable).toBe(false)
    api.defaults.adapter = async config => ({ status: 200, statusText: 'OK', headers: {}, config, data: {} })
    await api.get('/api/v1/x')
    expect(getConnectionStatus().isServerReachable).toBe(true)
  })
})
