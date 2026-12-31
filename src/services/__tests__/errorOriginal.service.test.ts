import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AxiosError } from 'axios'

// hz:9934d7f6:D1: estos servicios envolvían el error de axios en `new Error(...)` y el aviso lo tomaba por un texto propio.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }))
vi.mock('@/api', () => ({ default: api }))

import { sendChatMessage } from '../chatService'
import { generateReviewResponse, submitReviewResponse } from '../reviewResponse.service'

const caida = new AxiosError('Network Error', 'ERR_NETWORK')

describe('el error de red llega a la pantalla como error de axios', () => {
  beforeEach(() => {
    api.post.mockRejectedValue(caida) // con llaves: un `beforeEach` que devuelve el mock lo corre como limpieza
  })

  it.each([
    ['asistente', () => sendChatMessage('hola', { venueSlug: 'v', userId: 'u' })],
    ['reseña: generar', () => generateReviewResponse('r')],
    ['reseña: enviar', () => submitReviewResponse('r', 'gracias')],
  ])('%s', async (_, llamar) => {
    await expect(llamar()).rejects.toBe(caida)
  })
})
