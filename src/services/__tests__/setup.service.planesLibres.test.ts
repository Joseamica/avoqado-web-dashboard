import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { get, post } }))

import { setupService } from '../setup.service'

describe('alta con planes libres (D2-2)', () => {
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
  })

  it('el progreso se pide con la liga sólo si la hay', async () => {
    get.mockResolvedValue({ data: {} })
    await setupService.getProgress('o1', 'tok_abc')
    expect(get).toHaveBeenLastCalledWith('/api/v1/onboarding/organizations/o1/progress', { params: { liga: 'tok_abc' } })
    await setupService.getProgress('o1')
    expect(get).toHaveBeenLastCalledWith('/api/v1/onboarding/organizations/o1/progress')
    await setupService.getProgress('o1', null)
    expect(get).toHaveBeenLastCalledWith('/api/v1/onboarding/organizations/o1/progress')
  })

  it('empezar la prueba local manda el cuerpo tal cual y devuelve la prueba', async () => {
    const prueba = { id: 'c1', planId: 'BASICO_2', startsAt: '2026-12-20T06:00:00.000Z', endsAt: '2027-01-19T06:00:00.000Z' }
    post.mockResolvedValue({ data: { success: true, data: { yaExistia: false, prueba } } })
    await expect(setupService.startLocalTrial('o1', { planId: 'BASICO_2', clientKey: 'llave-12345' })).resolves.toEqual({
      yaExistia: false,
      prueba,
    })
    expect(post).toHaveBeenLastCalledWith('/api/v1/onboarding/organizations/o1/v2/start-local-trial', {
      planId: 'BASICO_2',
      clientKey: 'llave-12345',
    })
    await setupService.startLocalTrial('o1', { planId: 'OCULTO_3', clientKey: 'llave-12345', ligaToken: 'tok' })
    expect(post).toHaveBeenLastCalledWith('/api/v1/onboarding/organizations/o1/v2/start-local-trial', {
      planId: 'OCULTO_3',
      clientKey: 'llave-12345',
      ligaToken: 'tok',
    })
  })
})
