/** hz:16b4e757:D3 · Con el axios de verdad (`src/api.ts` repite solo una vez) y un adaptador falso: qué llave sale en cada envío. */
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, expect, it } from 'vitest'
import api from '@/api'
import creditPackService from '@/services/creditPack.service'
import { enviarIntento, intentoEnDuda, olvidarIntentos } from '../intentoDeCredito'

const adaptadorOriginal = api.defaults.adapter
beforeEach(() => olvidarIntentos())
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
})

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
const redimir = () =>
  enviarIntento('redeem:v1:b1', { quantity: 1, reason: '' }, i =>
    creditPackService.redeemItem('v1', 'b1', { quantity: i.quantity }, i.clave),
  ).then(
    () => 'hecho',
    () => 'falló',
  )

it('la repetición SOLA de axios recibe un 403: no dice nada del envío que se perdió, y el siguiente toque lleva la misma llave', async () => {
  const llaves = guion('corte', 403, 200)
  expect(await redimir()).toBe('falló')
  expect(intentoEnDuda('redeem:v1:b1')).toBeDefined()
  expect(await redimir()).toBe('hecho')
  expect(llaves).toHaveLength(3)
  expect(new Set(llaves).size).toBe(1)
})

it('un 403 sin ningún envío perdido sí es un «no»: el siguiente toque es otro', async () => {
  const llaves = guion(403, 200)
  expect(await redimir()).toBe('falló')
  expect(intentoEnDuda('redeem:v1:b1')).toBeUndefined()
  await redimir()
  expect(new Set(llaves).size).toBe(2)
})
