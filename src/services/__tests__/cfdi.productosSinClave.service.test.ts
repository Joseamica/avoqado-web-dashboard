// hz:0f68e878:D1 · Codex r7 #4: el conteo del aviso es una lectura ACCESORIA. Si sólo ella falla (red, sesión vencida), la DUEÑA no
// debe ver «Servidor no disponible» ni salir mandada a iniciar sesión: el aviso simplemente no aparece.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: m.get } }))

import cfdiService from '@/services/cfdi.service'

describe('cfdiService.getProductosSinClaveSat', () => {
  beforeEach(() => m.get.mockReset())

  it('es una lectura de fondo (`deFondo`) y lleva la señal para cancelarla', async () => {
    m.get.mockResolvedValueOnce({ data: { data: { total: 3 } } })
    const senal = new AbortController().signal

    await expect(cfdiService.getProductosSinClaveSat('v1', senal)).resolves.toMatchObject({ total: 3 })

    expect(m.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/cfdi/productos-sin-clave', { signal: senal, deFondo: true })
  })
})
