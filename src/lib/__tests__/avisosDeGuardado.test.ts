// hz:dffff673:D9 · lo que se le dice a la persona cuando un guardado se perdió: al soltar su pantalla y al saberse en qué quedó.
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Desenlace } from '../guardadoSeguro'
import { avisarDeGuardados } from '../avisosDeGuardado'

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  falla: (_mensaje: string) => undefined as void,
  sabe: (_d: Desenlace) => undefined as void,
}))
vi.mock('i18next', () => ({ default: { t: (clave: string) => clave } }))
vi.mock('@/hooks/use-toast', () => ({ toast: m.toast }))
vi.mock('@/api', () => ({
  guardados: {
    alFallar: (fn: typeof m.falla) => void (m.falla = fn),
    alSaberse: (fn: typeof m.sabe) => void (m.sabe = fn),
  },
}))

const qc = new QueryClient()
beforeEach(() => {
  vi.useFakeTimers()
  m.toast.mockReset()
  avisarDeGuardados(qc)
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('al soltar la pantalla', () => {
  it('🔴 la pantalla sólo dijo «Error» (o nada): el motivo lo dice el panel', () => {
    document.body.innerHTML = '<p>No se pudo guardar</p>'
    m.falla('No pudimos confirmar si se guardó.')
    vi.advanceTimersByTime(1000)
    expect(m.toast).toHaveBeenCalledExactlyOnceWith({ title: 'No pudimos confirmar si se guardó.', variant: 'destructive' })
  })

  it('la pantalla ya enseña el motivo: no se repite', () => {
    m.falla('No pudimos confirmar si se guardó.')
    document.body.innerHTML = '<p>Error: No pudimos confirmar si se guardó.</p>'
    vi.advanceTimersByTime(1000)
    expect(m.toast).not.toHaveBeenCalled()
  })
})

describe('al saberse en qué quedó', () => {
  it.each([
    [{ tipo: 'hecho', status: 201 }, 'llego', true, undefined],
    [{ tipo: 'hecho', status: 400, mensaje: 'Ese nombre ya existe' }, 'conProblema', false, 'destructive'],
    [{ tipo: 'cerrado' }, 'noLlego', false, 'destructive'],
    [{ tipo: 'sin-saber' }, 'noSabemos', true, 'destructive'],
  ] as const)('%o: lo dice hasta que lo cierren, y refresca sólo si pudo cambiar algo', (desenlace, texto, refresca, variant) => {
    const refrescar = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
    m.sabe(desenlace)
    const description = 'mensaje' in desenlace ? 'Ese nombre ya existe' : `guardado.${texto}Descripcion`
    expect(m.toast).toHaveBeenCalledExactlyOnceWith({ title: `guardado.${texto}`, description, variant, duration: Infinity })
    expect(refrescar).toHaveBeenCalledTimes(refresca ? 1 : 0)
  })
})
