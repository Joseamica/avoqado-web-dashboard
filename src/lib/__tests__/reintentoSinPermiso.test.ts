import { describe, expect, it, vi } from 'vitest'
import { reintentarSalvoSinPermiso, leerConPlazoTotal } from '../reintentoSinPermiso'

describe('reintentarSalvoSinPermiso', () => {
  it('🔴 un 403 o un 401 no se reintenta nunca', () => {
    expect(reintentarSalvoSinPermiso(0, { response: { status: 403 } })).toBe(false)
    expect(reintentarSalvoSinPermiso(0, { response: { status: 401 } })).toBe(false)
  })
  it('cualquier otro fallo conserva los 3 reintentos de siempre', () => {
    expect(reintentarSalvoSinPermiso(0, { response: { status: 500 } })).toBe(true)
    expect(reintentarSalvoSinPermiso(2, new Error('red'))).toBe(true)
    expect(reintentarSalvoSinPermiso(3, new Error('red'))).toBe(false)
  })
})

describe('leerConPlazoTotal (Codex r17 #7: 30 s en total, no por intento)', () => {
  it('un 503 lento repetido termina dentro del plazo total, y cada intento sólo espera lo que queda', async () => {
    let reloj = 0
    const plazos: number[] = []
    const leer = vi.fn(async ({ timeout }: { timeout: number }) => {
      plazos.push(timeout)
      // El SERVIDOR tarda 12 s y contesta 503; si al intento le queda menos, axios lo corta al agotar su plazo.
      reloj += Math.min(12_000, timeout)
      throw timeout < 12_000 ? { code: 'ECONNABORTED' } : { response: { status: 503 } }
    })
    vi.useFakeTimers()
    try {
      const p = leerConPlazoTotal(leer, 30_000, () => reloj)().catch(e => e)
      await vi.runAllTimersAsync()
      expect(await p).toEqual({ code: 'ECONNABORTED' })
    } finally {
      vi.useRealTimers()
    }
    expect(plazos[0]).toBe(30_000)
    expect(plazos.every(t => t <= 30_000)).toBe(true)
    // Dos intentos de 12 s y un tercero con sólo lo que quedaba: nunca pasa de 30 s en total (antes: ~124 s).
    expect(reloj).toBeLessThanOrEqual(30_000)
    expect(plazos).toEqual([30_000, 18_000, 6_000])
  })

  it('no reintenta un «sin permiso» ni un plazo agotado; una lectura buena pasa a la primera', async () => {
    const sinPermiso = vi.fn(async () => {
      throw { response: { status: 403 } }
    })
    await expect(leerConPlazoTotal(sinPermiso)()).rejects.toEqual({ response: { status: 403 } })
    expect(sinPermiso).toHaveBeenCalledTimes(1)
    const agotado = vi.fn(async () => {
      throw { code: 'ECONNABORTED' }
    })
    await expect(leerConPlazoTotal(agotado)()).rejects.toEqual({ code: 'ECONNABORTED' })
    expect(agotado).toHaveBeenCalledTimes(1)
    await expect(leerConPlazoTotal(async () => 'ok')()).resolves.toBe('ok')
  })

  // hz:fefe1a4f:D4: un «el recibo cambió» (409) contesta lo mismo las veces que se pida; repetirlo sólo retrasa el aviso.
  it('🔴 no reintenta lo que el SERVIDOR ya contestó con un 4xx; un 408 o un 429 sí', async () => {
    for (const status of [400, 404, 409, 422]) {
      const leer = vi.fn(async () => {
        throw { response: { status } }
      })
      await expect(leerConPlazoTotal(leer)()).rejects.toEqual({ response: { status } })
      expect(leer).toHaveBeenCalledTimes(1)
    }
    for (const status of [408, 429]) {
      const leer = vi.fn().mockRejectedValueOnce({ response: { status } }).mockResolvedValue('ok')
      await expect(leerConPlazoTotal(leer)()).resolves.toBe('ok')
    }
  })

  it('🔴 cada intento apaga el reintento de red de api.ts (`_retry`): un corte a los 29 s no se repite con otros 30 s (Codex r18 #8)', async () => {
    let reloj = 0
    const configs: { timeout: number; _retry?: boolean }[] = []
    const leer = vi.fn(async (config: { timeout: number; _retry?: boolean }) => {
      configs.push(config)
      reloj += 29_000
      throw { code: 'ERR_NETWORK', message: 'Network Error' }
    })
    await expect(leerConPlazoTotal(leer, 30_000, () => reloj)()).rejects.toMatchObject({ code: 'ERR_NETWORK' })
    expect(configs.every(c => c._retry === true)).toBe(true)
    expect(leer).toHaveBeenCalledTimes(1)
    expect(reloj).toBeLessThanOrEqual(30_000)
  })
})

// Codex código r13 #3: con 0, 0.5 y 1.5 s se rendía ante una caída de 2 s que el panel siempre había superado solo.
it('🔴 insiste hasta pasados los 3 s, como antes: a los 0, 0.5, 1.5 y 3.5 s', async () => {
  vi.useFakeTimers()
  try {
    const t0 = Date.now()
    const cuando: number[] = []
    const p = leerConPlazoTotal(async () => {
      cuando.push(Date.now() - t0)
      throw { response: { status: 503 } }
    })().catch(e => e)
    await vi.runAllTimersAsync()
    expect(await p).toEqual({ response: { status: 503 } })
    expect(cuando).toEqual([0, 500, 1_500, 3_500])
  } finally {
    vi.useRealTimers()
  }
})

// Codex código r14 #5, r15 #4, r16 #4 y r17 #3: con esperas más largas, un error que contestaba casi al final ya no alcanzaba su reintento, o le quedaba 1 s para contestar.
it.each([
  ['un 503 a los 28 s', [28_000], 1_200],
  ['dos errores de 13.4 s', [13_400, 13_400], 1_200],
  ['un 503 a los 27 s', [27_000], 2_400],
  ['un 503 a los 24 s', [24_000], 5_250],
  ['dos errores de 10 s', [10_000, 10_000], 8_000],
])('🔴 %s: el reintento sale y le da tiempo de contestar, sin pasar de 30 s', async (_que, tardan, contesta) => {
  vi.useFakeTimers()
  try {
    const t0 = Date.now()
    const dormir = (ms: number) => new Promise(r => setTimeout(r, ms))
    const leer = async ({ timeout }: { timeout: number }) => {
      const falla = tardan.shift()
      await dormir(Math.min(falla ?? contesta, timeout))
      if (falla) throw { response: { status: 503 } }
      if (timeout < contesta) throw { code: 'ECONNABORTED' }
      return 'ok'
    }
    const p = leerConPlazoTotal(leer)().catch(e => e)
    await vi.runAllTimersAsync()
    expect(await p).toBe('ok')
    expect(Date.now() - t0).toBeLessThanOrEqual(30_000)
  } finally {
    vi.useRealTimers()
  }
})

it('🔴 si el navegador despierta tarde (pestaña dormida), no empieza otra petición con el plazo ya vencido (Codex código r16 #5)', async () => {
  vi.useFakeTimers()
  try {
    let reloj = 0
    const falla = { response: { status: 503 } }
    const leer = vi.fn(async () => {
      reloj = reloj ? reloj : 28_000
      throw falla
    })
    const p = leerConPlazoTotal(leer, 30_000, () => reloj)().catch(e => e)
    await vi.advanceTimersByTimeAsync(0)
    reloj = 31_500
    await vi.runAllTimersAsync()
    expect(await p).toBe(falla)
    expect(leer).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

describe('leerConPlazoTotal en D25 (hz:a3cf9914:D25, dirección A)', () => {
  it('un 503 pasajero se reintenta DENTRO del plazo total y la lectura buena llega; el peor caso no pasa de 30 s', async () => {
    let reloj = 0
    const plazos: number[] = []
    const leer = vi.fn(async ({ timeout }: { timeout: number }) => {
      plazos.push(timeout)
      reloj += 200
      if (leer.mock.calls.length === 1) throw { response: { status: 503 } }
      return 'conjuntos'
    })
    vi.useFakeTimers()
    try {
      const p = leerConPlazoTotal(leer, 30_000, () => reloj)()
      await vi.runAllTimersAsync()
      expect(await p).toBe('conjuntos')
    } finally {
      vi.useRealTimers()
    }
    expect(leer).toHaveBeenCalledTimes(2)
    expect(plazos.every(t => t <= 30_000)).toBe(true)
    expect(reloj).toBeLessThanOrEqual(30_000)
  })

  it('pasa el `signal` de TanStack a cada intento', async () => {
    const controlador = new AbortController()
    const leer = vi.fn(async (config: { signal?: AbortSignal }) => config.signal)
    expect(await leerConPlazoTotal(leer)({ signal: controlador.signal })).toBe(controlador.signal)
  })
  it('una lectura cancelada por TanStack no se reintenta', async () => {
    const controlador = new AbortController()
    const leer = vi.fn(async () => {
      controlador.abort()
      throw { code: 'ERR_CANCELED', message: 'canceled' }
    })
    await expect(leerConPlazoTotal(leer)({ signal: controlador.signal })).rejects.toMatchObject({ code: 'ERR_CANCELED' })
    expect(leer).toHaveBeenCalledTimes(1)
  })
})
