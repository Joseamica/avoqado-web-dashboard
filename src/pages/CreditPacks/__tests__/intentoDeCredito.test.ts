/**
 * hz:16b4e757:D3 · Con el axios de verdad (`src/api.ts` repite solo una vez) y un adaptador falso: qué llave sale en cada envío, y qué
 * recuerda el navegador cuando la página que lo mandó ya no está.
 */
import { AxiosError, CanceledError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import creditPackService from '@/services/creditPack.service'
import { enviarIntento, intentoEnDuda, olvidarIntentos, YaNoPendiente } from '../intentoDeCredito'

const adaptadorOriginal = api.defaults.adapter
beforeEach(() => {
  // El de `src/test/setup.ts` no guarda nada: aquí hace falta el del navegador (jsdom).
  Object.defineProperty(window, 'localStorage', { value: jsdom.window.localStorage, configurable: true })
  localStorage.clear()
  olvidarIntentos()
})
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const ID = 'redeem:v1:b1'
const CORTESIA = { quantity: 2, reason: 'Cortesía', visto: 5 }
const MERMA = { quantity: -1, reason: 'Merma', visto: 5 }
const CORRECCION = { quantity: -6, reason: 'Corrección', visto: 5 }
const sinRespuesta = () => Promise.reject(new AxiosError('Network Error', AxiosError.ERR_NETWORK))
const falla = (p: Promise<unknown>) => expect(p).rejects.toThrow()
/** Otra copia del módulo en el MISMO navegador: la página recargada, la que se abre al volver a entrar u otra pestaña. */
const otraPagina = async () => {
  vi.resetModules()
  return import('../intentoDeCredito')
}

const contesta = (config: InternalAxiosRequestConfig, status: number) => {
  const response = { status, statusText: '', headers: {}, config, data: { message: 'No' } }
  if (status < 400) return response
  throw new AxiosError('No', undefined, config, null, response)
}

/** Cada envío consume un desenlace: 'corte' = se perdió la respuesta; un número = lo que contestó el SERVIDOR. */
function guion(...desenlaces: ('corte' | number)[]) {
  const llaves: string[] = []
  api.defaults.adapter = async config => {
    llaves.push(String(config.headers.get('Idempotency-Key')))
    const d = desenlaces.shift()!
    if (d === 'corte') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
    return contesta(config, d)
  }
  return llaves
}
/** Como la ventana: si hay algo sin confirmar, eso es lo que se manda. */
const redimir = () =>
  enviarIntento(ID, intentoEnDuda(ID) ?? { quantity: 1, reason: '', visto: 5 }, i =>
    creditPackService.redeemItem('v1', 'b1', { quantity: i.quantity, expectedRemaining: i.visto }, i.clave),
  ).then(
    () => 'hecho',
    () => 'falló',
  )

it('la repetición SOLA de axios recibe un 403: no dice nada del envío que se perdió, y el siguiente toque lleva la misma llave', async () => {
  const llaves = guion('corte', 403, 200)
  expect(await redimir()).toBe('falló')
  expect(intentoEnDuda(ID)).toBeDefined()
  expect(await redimir()).toBe('hecho')
  expect(llaves).toHaveLength(3)
  expect(new Set(llaves).size).toBe(1)
})

it('un 403 sin ningún envío perdido sí es un «no»: el siguiente toque es otro', async () => {
  const llaves = guion(403, 200)
  expect(await redimir()).toBe('falló')
  expect(intentoEnDuda(ID)).toBeUndefined()
  await redimir()
  expect(new Set(llaves).size).toBe(2)
})

it('30 s para TODO, con la repetición incluida: al vencer queda en duda y no sale otra', async () => {
  const plazo = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(plazo.signal)
  let salidas = 0
  api.defaults.adapter = config => {
    salidas += 1
    if (salidas === 1) return Promise.reject(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config))
    // El SERVIDOR colgado: sólo termina cuando vence el plazo que ya venía corriendo.
    return new Promise((_ok, no) => {
      config.signal?.addEventListener?.('abort', () => no(Object.assign(new CanceledError(), { config })))
      setTimeout(() => plazo.abort(), 20)
    })
  }
  expect(await redimir()).toBe('falló')
  expect(timeout).toHaveBeenCalledExactlyOnceWith(30_000)
  expect(salidas).toBe(2)
  expect(intentoEnDuda(ID)).toBeDefined()
})

it('se guarda ANTES de mandarlo: si la página se va con el envío en camino, la siguiente lo sabe', async () => {
  const pestana = await otraPagina()
  let alSalir
  void enviarIntento(ID, CORTESIA, () => {
    alSalir = pestana.intentoEnDuda(ID)
    return new Promise(() => {})
  })
  expect(alSalir).toEqual({ ...CORTESIA, clave: expect.stringMatching(/^[0-9a-f-]{36}$/) })
})

it('se pierde la respuesta y vence la sesión: al volver a entrar, el siguiente toque lleva la misma llave', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}) // jsdom no sabe navegar a «Iniciar sesión»
  const llaves = guion('corte', 401)
  expect(await redimir()).toBe('falló')
  expect(llaves).toHaveLength(2)

  const { enviarIntento: enviar, intentoEnDuda: leer } = await otraPagina()
  let otraVez = ''
  await enviar(ID, leer(ID)!, async i => void (otraVez = i.clave))
  expect(otraVez).toBe(llaves[0])
  expect(leer(ID)).toBeUndefined()
})

it('se olvida a las 24 h del último envío, y no deja el motivo guardado', async () => {
  const HORA = 3_600_000
  const inicio = Date.now()
  vi.useFakeTimers({ toFake: ['Date'], now: inicio })
  await falla(enviarIntento(ID, CORTESIA, sinRespuesta))
  vi.setSystemTime(inicio + 23 * HORA)
  await falla(enviarIntento(ID, intentoEnDuda(ID)!, sinRespuesta))
  vi.setSystemTime(inicio + 46 * HORA)
  expect(intentoEnDuda(ID)).toMatchObject(CORTESIA)
  const loQueEnseno = intentoEnDuda(ID)!
  vi.setSystemTime(inicio + 47 * HORA + 1)
  expect(intentoEnDuda(ID)).toBeUndefined()
  expect(localStorage).toHaveLength(0)
  // La ventana que se quedó abierta desde ayer tampoco lo revive.
  const enviar = vi.fn().mockResolvedValue(undefined)
  await falla(enviarIntento(ID, loQueEnseno, enviar))
  expect(enviar).not.toHaveBeenCalled()
})

it('una respuesta tardía sólo cierra lo suyo: no borra lo que otra pestaña dejó sin confirmar', async () => {
  const pestana = await otraPagina()
  let contestar!: () => void
  const primero = enviarIntento(ID, CORTESIA, () => new Promise<void>(r => (contestar = r)))
  await pestana.enviarIntento(ID, pestana.intentoEnDuda(ID)!, async () => {})
  await falla(pestana.enviarIntento(ID, MERMA, sinRespuesta))
  const segundo = pestana.intentoEnDuda(ID)
  contestar()
  await primero
  expect(intentoEnDuda(ID)).toEqual(segundo)
})

it('lo que esta ventana enseña ya lo rechazó el SERVIDOR en otra pestaña: no se vuelve a mandar', async () => {
  const pestana = await otraPagina()
  await falla(enviarIntento(ID, CORRECCION, sinRespuesta))
  const loQueEnseno = intentoEnDuda(ID)!
  await falla(pestana.enviarIntento(ID, loQueEnseno, () => Promise.reject(Object.assign(new Error('No'), { response: { status: 400 } }))))
  await pestana.enviarIntento(ID, CORTESIA, async () => {})
  const enviar = vi.fn().mockResolvedValue(undefined)
  await expect(enviarIntento(ID, loQueEnseno, enviar)).rejects.toBeInstanceOf(YaNoPendiente)
  expect(enviar).not.toHaveBeenCalled()
  expect(intentoEnDuda(ID)).toBeUndefined()
})

describe('con el navegador casi lleno, lo que sólo cupo en esta página no toca lo que otra pestaña sí guardó', () => {
  const LARGO = { quantity: -2, reason: 'x'.repeat(400), visto: 5 }
  const casiLleno = () => {
    const guardar = Storage.prototype.setItem
    return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (v.length > 400) throw new DOMException('lleno', 'QuotaExceededError')
      guardar.call(this, k, v)
    })
  }

  it('al contestarle a ésta', async () => {
    casiLleno()
    const pestana = await otraPagina()
    let contestar!: () => void
    const largo = enviarIntento(ID, LARGO, () => new Promise<void>(r => (contestar = r)))
    await falla(pestana.enviarIntento(ID, MERMA, sinRespuesta))
    contestar()
    await largo
    expect(pestana.intentoEnDuda(ID)).toMatchObject(MERMA)
  })

  it('al repetir ésta cuando ya hay espacio: primero se termina el de la otra, y luego el suyo', async () => {
    const lleno = casiLleno()
    const pestana = await otraPagina()
    let perder!: () => void
    const largo = enviarIntento(ID, LARGO, () => new Promise<void>((_ok, no) => (perder = () => no(new AxiosError('Network Error')))))
    await falla(pestana.enviarIntento(ID, MERMA, sinRespuesta))
    perder()
    await falla(largo)
    lleno.mockRestore()

    const mandados: string[] = []
    const mandar = async (i: { reason: string }) => void mandados.push(i.reason)
    await enviarIntento(ID, intentoEnDuda(ID)!, mandar)
    await enviarIntento(ID, intentoEnDuda(ID)!, mandar)
    expect(mandados).toEqual([MERMA.reason, LARGO.reason])
    expect(intentoEnDuda(ID)).toBeUndefined()
  })
})

it('si hay algo sin confirmar que la persona no está viendo, no manda ni lo uno ni lo otro', async () => {
  const pestana = await otraPagina()
  await falla(pestana.enviarIntento(ID, CORTESIA, sinRespuesta))
  const enviar = vi.fn().mockResolvedValue(undefined)
  await falla(enviarIntento(ID, MERMA, enviar))
  expect(enviar).not.toHaveBeenCalled()
  expect(intentoEnDuda(ID)).toMatchObject(CORTESIA)
})

it('si el navegador no deja guardar, lo recuerda la página: repetir lleva la misma llave', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('lleno', 'QuotaExceededError')
  })
  const llaves = guion('corte', 'corte', 200)
  expect(await redimir()).toBe('falló')
  expect(await redimir()).toBe('hecho')
  expect(new Set(llaves).size).toBe(1)
  expect(intentoEnDuda(ID)).toBeUndefined()
})

const guardado = { clave: 'k', quantity: 2, reason: 'x', visto: 5, enviadoEn: 9e15 }
it.each(['{roto', '{}', JSON.stringify({ ...guardado, quantity: '2' }), JSON.stringify({ ...guardado, visto: undefined })])(
  'lo guardado que no se entiende no estorba: %s',
  async basura => {
    await falla(enviarIntento(ID, CORTESIA, sinRespuesta))
    localStorage.setItem(localStorage.key(0)!, basura)
    expect(intentoEnDuda(ID)).toBeUndefined()
  },
)
