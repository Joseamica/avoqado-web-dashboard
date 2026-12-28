// hz:dffff673:D9 · lo que se le dice a la persona cuando un guardado se perdió: al soltar su pantalla y al saberse en qué quedó.
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Desenlace } from '../guardadoSeguro'
import { avisarDeGuardados } from '../avisosDeGuardado'

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  quitar: vi.fn(),
  tarda: false,
  cambia: () => undefined as void,
  falla: (_mensaje: string) => undefined as void,
  sabe: (_d: Desenlace) => undefined as void,
  intenta: (_lugar: string) => undefined as void,
}))
vi.mock('i18next', () => ({
  default: { language: 'es', t: (clave: string, datos?: { hora: string }) => (datos ? `${clave} ${datos.hora}` : clave) },
}))
vi.mock('@/hooks/use-toast', () => ({ toast: m.toast }))
vi.mock('@/api', () => ({
  guardados: {
    alFallar: (fn: typeof m.falla) => void (m.falla = fn),
    alIntentar: (fn: typeof m.intenta) => void (m.intenta = fn),
    subscribe: (fn: typeof m.cambia) => void (m.cambia = fn),
    estado: () => ({ tarda: m.tarda, pendiente: false }),
    alSaberse: (fn: typeof m.sabe) => void (m.sabe = fn),
  },
}))

const qc = new QueryClient()
beforeEach(() => {
  vi.useFakeTimers()
  m.toast.mockReset().mockReturnValue({ dismiss: m.quitar })
  m.quitar.mockReset()
  m.tarda = false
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

describe('mientras tarda', () => {
  // Como aviso y no como franja: la franja queda detrás de las ventanas, que es donde casi siempre se está guardando.
  it('lo dice una vez y lo quita al terminar', () => {
    m.cambia()
    expect(m.toast).not.toHaveBeenCalled()
    m.tarda = true
    m.cambia()
    m.cambia()
    expect(m.toast).toHaveBeenCalledExactlyOnceWith({ title: 'guardado.tarda', duration: Infinity })
    expect(m.quitar).not.toHaveBeenCalled()
    m.tarda = false
    m.cambia()
    m.cambia()
    expect(m.quitar).toHaveBeenCalledTimes(1)
  })
})

describe('al saberse en qué quedó', () => {
  const desde = new Date(2026, 11, 27, 15, 42).getTime()
  const lugar = 'post /x'

  it('al guardar otra vez ahí mismo, el «vuelve a hacerlo» de antes se quita', () => {
    m.sabe({ desde, lugar, tipo: 'cerrado' })
    m.intenta('post /otro')
    expect(m.quitar).not.toHaveBeenCalled()
    m.intenta(lugar)
    m.intenta(lugar)
    expect(m.quitar).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ desde, lugar, tipo: 'hecho', bien: true }, 'llego', true, undefined],
    [{ desde, lugar, tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe' }, 'conProblema', true, 'destructive'],
    [{ desde, lugar, tipo: 'cerrado' }, 'noLlego', false, 'destructive'],
    [{ desde, lugar, tipo: 'sin-saber' }, 'noSabemos', true, 'destructive'],
  ] as const)('%o: dice cuál, hasta que lo cierren, y refresca si pudo cambiar algo', (desenlace, texto, refresca, variant) => {
    const refrescar = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
    m.sabe(desenlace)
    const description = 'mensaje' in desenlace ? 'Ese nombre ya existe' : `guardado.${texto}Descripcion`
    expect(m.toast).toHaveBeenCalledExactlyOnceWith({
      title: expect.stringMatching(new RegExp(`^guardado\\.${texto} 0?3:42`)),
      description,
      variant,
      duration: Infinity,
    })
    expect(refrescar).toHaveBeenCalledTimes(refresca ? 1 : 0)
  })
})
