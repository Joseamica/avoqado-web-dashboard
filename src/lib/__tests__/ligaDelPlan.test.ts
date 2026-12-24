import { beforeEach, describe, expect, it } from 'vitest'

import { capturarLigaDelPlan, leerLigaDelPlan, olvidarLigaDelPlan } from '../ligaDelPlan'

// El `localStorage` del setup es un simulacro vacío: aquí se usa uno de verdad.
const almacen = new Map<string, string>()
let trueña = false
beforeEach(() => {
  almacen.clear()
  trueña = false
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (trueña) throw new Error('QuotaExceededError')
        almacen.set(k, v)
      },
      removeItem: (k: string) => void almacen.delete(k),
    },
  })
})

const ahora = 1_000_000_000_000
const SIETE_DIAS = 7 * 86_400_000
const en = (pathname: string, search: string) => ({ pathname, search })

describe('la liga de un plan oculto (planes libres D2, spec §3.6)', () => {
  it('🔴 Codex D2 plan r2 #5: la reclama la primera alta que la lee; otra organización no la ve, y una liga nueva se puede reclamar', () => {
    capturarLigaDelPlan(en('/setup', '?plan=deA'), ahora)
    expect(leerLigaDelPlan('org_A', ahora)).toBe('deA')
    expect(leerLigaDelPlan('org_A', ahora + 1000)).toBe('deA')
    expect(leerLigaDelPlan('org_B', ahora + 1000)).toBeNull()
    capturarLigaDelPlan(en('/setup', '?plan=deB'), ahora + 2000)
    expect(leerLigaDelPlan('org_B', ahora + 3000)).toBe('deB')
    expect(leerLigaDelPlan('org_A', ahora + 3000)).toBeNull()
  })

  it('🔴 al crear la cuenta se lee sin organización: no la reclama, y la que ya reclamó otra cuenta de este navegador no se ve', () => {
    capturarLigaDelPlan(en('/signup', '?plan=deA'), ahora)
    expect(leerLigaDelPlan(undefined, ahora)).toBe('deA')
    expect(leerLigaDelPlan('org_A', ahora)).toBe('deA')
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
  })

  it('se guarda al llegar a /setup o /signup con ?plan= y se lee 7 días', () => {
    capturarLigaDelPlan(en('/setup', '?plan=Ab_-9'), ahora)
    expect(leerLigaDelPlan(undefined, ahora + 1000)).toBe('Ab_-9')
    capturarLigaDelPlan(en('/signup', '?utm_source=x&plan=tok22caracteresBASE64u'), ahora)
    expect(leerLigaDelPlan(undefined, ahora + SIETE_DIAS - 1)).toBe('tok22caracteresBASE64u')
    expect(leerLigaDelPlan(undefined, ahora + SIETE_DIAS)).toBeNull()
  })

  it('fuera de /setup y /signup, o con una liga que no es válida, no se guarda ni borra la anterior', () => {
    capturarLigaDelPlan(en('/setup', '?plan=buena'), ahora)
    for (const [pathname, search] of [
      ['/login', '?plan=otra'],
      ['/setup', ''],
      ['/setup', '?plan='],
      ['/setup', '?plan=a%20b'],
      ['/setup', `?plan=${'x'.repeat(65)}`],
      ['/venues/x/settings', '?plan=otra'],
    ]) {
      capturarLigaDelPlan(en(pathname, search), ahora)
    }
    expect(leerLigaDelPlan(undefined, ahora)).toBe('buena')
  })

  it('lo guardado que no cuadra (fecha del futuro, sin fecha, otra forma) no cuenta', () => {
    almacen.set('avq_liga_del_plan_v1', JSON.stringify({ liga: 'x', savedAt: ahora + 5000 }))
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
    almacen.set('avq_liga_del_plan_v1', JSON.stringify({ liga: 'x' }))
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
    almacen.set('avq_liga_del_plan_v1', JSON.stringify({ liga: 'a b', savedAt: ahora }))
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
    almacen.set('avq_liga_del_plan_v1', 'no es json')
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
  })

  it('un almacenamiento que truena nunca frena el alta, y olvidar la borra', () => {
    trueña = true
    expect(() => capturarLigaDelPlan(en('/setup', '?plan=tok'), ahora)).not.toThrow()
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
    trueña = false
    capturarLigaDelPlan(en('/setup', '?plan=tok'), ahora)
    olvidarLigaDelPlan()
    expect(leerLigaDelPlan(undefined, ahora)).toBeNull()
  })
})
