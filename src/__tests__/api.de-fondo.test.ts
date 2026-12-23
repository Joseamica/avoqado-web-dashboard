/**
 * D54 (hz:77bc0e80:D54, Codex r2 #3): una lectura OPCIONAL (el aviso «Ya pedido», que acompaña al asistente de compras)
 * no puede cambiarle nada a la pantalla cuando falla. Antes, si la sesión vencía con el asistente de compras abierto, el 401 de
 * esa lectura mandaba a iniciar sesión y se perdía lo capturado; y un corte de red prendía «Servidor no disponible».
 * Usa la instancia de axios de verdad con un adaptador falso.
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

const RUTA = '/api/v1/dashboard/venues/v1/inventory/purchase-orders/on-order'
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
const ok = (config: InternalAxiosRequestConfig) => ({ status: 200, statusText: 'OK', headers: {}, config, data: { success: true } })
const sesionVencida = (config: InternalAxiosRequestConfig) =>
  new AxiosError('401', AxiosError.ERR_BAD_REQUEST, config, null, {
    status: 401,
    statusText: 'Unauthorized',
    headers: {},
    config,
    data: { message: 'No autorizado' },
  })
/** Una página con una captura abierta; si el cliente manda a iniciar sesión, `href` cambia. */
const PAGINA = '/venues/tienda/inventory/purchase-orders'
const enUnaCaptura = () => vi.stubGlobal('location', { pathname: PAGINA, search: '', hash: '', href: PAGINA })

describe('D54 · una lectura de fondo que falla no le cambia nada a la pantalla', () => {
  it('🔴 con la sesión vencida NO manda a iniciar sesión (la captura abierta se conserva)', async () => {
    enUnaCaptura()
    api.defaults.adapter = async config => {
      throw sesionVencida(config)
    }

    await expect(api.get(RUTA, { deFondo: true })).rejects.toMatchObject({ response: { status: 401 } })

    expect(window.location.href).toBe(PAGINA)
  })

  it('control: la misma respuesta en una petición normal SÍ manda a iniciar sesión', async () => {
    enUnaCaptura()
    api.defaults.adapter = async config => {
      throw sesionVencida(config)
    }

    await expect(api.get(RUTA)).rejects.toMatchObject({ response: { status: 401 } })

    expect(window.location.href).toBe(`/login?returnTo=${encodeURIComponent(PAGINA)}`)
  })

  it('🔴 sin red: sale UNA vez y no prende «Servidor no disponible»', async () => {
    let salidas = 0
    api.defaults.adapter = async config => {
      salidas += 1
      throw sinRed(config)
    }

    await expect(api.get(RUTA, { deFondo: true })).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })

    expect(salidas).toBe(1)
    expect(getConnectionStatus().isServerReachable).toBe(true)
  })

  it('control: una petición normal sin red se repite una vez y sí lo prende (y se apaga al volver)', async () => {
    let salidas = 0
    api.defaults.adapter = async config => {
      salidas += 1
      throw sinRed(config)
    }

    await expect(api.get(RUTA)).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })
    expect(salidas).toBe(2)
    expect(getConnectionStatus().isServerReachable).toBe(false)

    api.defaults.adapter = async config => ok(config)
    await api.get(RUTA)
    expect(getConnectionStatus().isServerReachable).toBe(true)
  })

  it('🔴 un rechazo de suplantación SÍ se avisa aunque venga de una lectura de fondo (Codex r3 #9)', async () => {
    enUnaCaptura()
    const code = Object.values(IMPERSONATION_ERROR_CODES)[0]
    const vistos: string[] = []
    const dejarDeOir = subscribeToImpersonationErrors(e => vistos.push(e.code))
    api.defaults.adapter = async config => {
      throw new AxiosError('403', AxiosError.ERR_BAD_REQUEST, config, null, {
        status: 403,
        statusText: 'Forbidden',
        headers: {},
        config,
        data: { code, message: 'La persona ya no está activa' },
      })
    }

    await expect(api.get(RUTA, { deFondo: true })).rejects.toMatchObject({ response: { status: 403 } })
    dejarDeOir()

    expect(vistos).toEqual([code])
    expect(window.location.href).toBe(PAGINA)
  })

  // hz:e5b93316:D6: el toque a una función cerrada sale solo al abrir la pantalla. En «Ver como» el SERVIDOR rechaza toda escritura: sin
  // esto, a quien da soporte le salía «sólo lectura» en rojo por algo que no hizo.
  it.each([
    ['de fondo no se avisa', { deFondo: true }, []],
    ['control: la que hizo la persona sí se avisa', undefined, [IMPERSONATION_ERROR_CODES.READ_ONLY]],
  ])('🔴 una escritura rechazada por «sólo lectura»: %s', async (_n, opciones, esperados) => {
    enUnaCaptura()
    const vistos: string[] = []
    const dejarDeOir = subscribeToImpersonationErrors(e => vistos.push(e.code))
    api.defaults.adapter = async config => {
      throw new AxiosError('403', AxiosError.ERR_BAD_REQUEST, config, null, {
        status: 403,
        statusText: 'Forbidden',
        headers: {},
        config,
        data: { code: IMPERSONATION_ERROR_CODES.READ_ONLY },
      })
    }

    await expect(api.post(RUTA, {}, opciones)).rejects.toMatchObject({ response: { status: 403 } })
    dejarDeOir()

    expect(vistos).toEqual(esperados)
  })
})
