import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api', () => ({ default: h }))

import { getAuthStatus, login, verifyEmailCode } from '../auth.service'

const reposa = () => new Promise(r => setTimeout(r, 10))

// Una revisión de la sesión que se cruza con entrar contesta con la de antes, y su respuesta puede borrar la cookie nueva.
describe.each([
  ['la contraseña', () => login({ email: 'a@b.co', password: 'x' })],
  ['el código', () => verifyEmailCode({ email: 'a@b.co', challengeId: 'c', code: '123456' })],
])('entrar con %s y revisar la sesión nunca van a la vez (hz:18da2479:D4)', (_, entra) => {
  beforeEach(() => {
    h.get.mockReset().mockResolvedValue({ data: { authenticated: false, user: null } })
    h.post.mockReset()
  })

  it('la revisión que iba en camino se corta antes de mandar', async () => {
    void getAuthStatus({ timeout: 20_000 })
    await reposa()
    const { signal, timeout } = h.get.mock.lastCall![1]
    expect([signal.aborted, timeout]).toEqual([false, 20_000])
    h.post.mockImplementation(async () => {
      expect(signal.aborted).toBe(true)
      return { data: {} }
    })
    await entra()
    expect(h.post).toHaveBeenCalledTimes(1)
  })

  it.each(['pasa', 'falla'])('la que se pide mientras tanto espera a que termine (%s), y sale sin cortar', async como => {
    let termina!: () => void
    h.post.mockReturnValue(new Promise((si, no) => (termina = () => (como === 'pasa' ? si({ data: {} }) : no(new Error('mala'))))))
    const entrada = entra().catch(() => {})
    const estado = getAuthStatus()
    await reposa()
    expect(h.get).not.toHaveBeenCalled()
    termina()
    await entrada
    expect(await estado).toMatchObject({ authenticated: false })
    expect(h.get.mock.lastCall![1].signal.aborted).toBe(false)
  })
})
