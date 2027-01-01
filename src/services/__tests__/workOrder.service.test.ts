import { AxiosError, CanceledError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import api from '@/api'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { uploadWorkOrderPhoto } from '../workOrder.service'

const deFabrica = api.defaults.adapter
let reloj: AbortController
beforeEach(() => {
  reloj = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => reloj.signal)
})
afterEach(() => {
  api.defaults.adapter = deFabrica
  vi.restoreAllMocks()
})

// Codex r1, C8: sin plazo, un SERVIDOR que recibe la conexión y nunca contesta dejaba «Subiendo foto 1 de 1…» sin poder guardar ni salir.
it('subir una foto espera 60 s en total, con su repetición incluida, y al vencer no se sabe si entró', async () => {
  const salio: InternalAxiosRequestConfig[] = []
  api.defaults.adapter = config => {
    salio.push(config)
    if (salio.length === 1) return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config))
    return new Promise((_, no) => {
      config.signal!.addEventListener!('abort', () => no(new CanceledError()))
      reloj.abort()
    })
  }
  const error = await uploadWorkOrderPhoto('v', 'e', 'i', new File(['x'], 'foto.jpg'), 'llave').catch(e => e)
  expect(salio.map(c => c.signal)).toEqual([reloj.signal, reloj.signal])
  expect(vi.mocked(AbortSignal.timeout).mock.calls).toEqual([[60_000]])
  expect(sinRespuestaClara(error)).toBe(true)
})
