// hz:dffff673:D9 · lo que se le dice a la persona cuando un guardado se perdió: al soltar su pantalla y al saberse en qué quedó. Con los avisos, los
// textos y las consultas de verdad (Codex código r1 #2 y #3: con un simulador de avisos no se vio que el tercero borraba al primero).
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { toast } from '@/hooks/use-toast'
import es from '@/locales/es/common.json'
import { avisarDeGuardados } from '../avisosDeGuardado'
import type { Desenlace } from '../guardadoSeguro'

vi.unmock('react-i18next')
const m = vi.hoisted(() => ({
  tarda: false,
  cambia: () => undefined as void,
  falla: (_mensaje: string) => undefined as void,
  sabe: (_d: Desenlace) => undefined as void,
  intenta: (_lugar: string) => undefined as void,
}))
vi.mock('@/api', () => ({
  guardados: {
    alFallar: (fn: typeof m.falla) => void (m.falla = fn),
    alIntentar: (fn: typeof m.intenta) => void (m.intenta = fn),
    subscribe: (fn: typeof m.cambia) => void (m.cambia = fn),
    estado: () => ({ tarda: m.tarda, pendiente: false }),
    alSaberse: (fn: typeof m.sabe) => void (m.sabe = fn),
  },
}))

let qc: QueryClient
const pasan = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Los avisos que se ven, cada uno en un renglón. */
const avisos = () => [...document.querySelectorAll('li[data-state=open]')].map(a => a.textContent)

beforeAll(async () => {
  await i18n
    .use(initReactI18next)
    .init({ lng: 'es', resources: { es: { common: es } }, defaultNS: 'common', interpolation: { escapeValue: false } })
})
beforeEach(() => {
  vi.useFakeTimers()
  m.tarda = false
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  avisarDeGuardados(qc)
  render(
    <MemoryRouter>
      <Toaster />
    </MemoryRouter>,
  )
})
afterEach(async () => {
  for (const b of screen.queryAllByRole('button')) fireEvent.click(b)
  await pasan(1000)
  vi.useRealTimers()
})

const desde = new Date(2026, 11, 27, 15, 42).getTime()
const lugar = 'post /x'

describe('al soltar la pantalla', () => {
  const MOTIVO = 'No pudimos confirmar si se guardó. En cuanto vuelva la conexión te avisamos.'
  it('🔴 la pantalla sólo dijo «Error» (o nada): el motivo lo dice el panel', async () => {
    m.falla(MOTIVO)
    await pasan(1000)
    expect(avisos()).toEqual([MOTIVO])
  })

  // Codex código r3 #3A: «No se guardó el cambio» arriba y «No pudimos confirmar si se guardó» abajo. Ninguna pantalla tiene que saberlo.
  it.each([
    ['lee el motivo y le pone su título', { title: 'No se guardó el cambio', description: MOTIVO, variant: 'destructive' as const }],
    ['no lee el motivo', { title: 'Error', description: 'No se pudo guardar. Intenta de nuevo.', variant: 'destructive' as const }],
    ['ya lo dice sola', { title: MOTIVO, variant: 'destructive' as const }],
  ])('la pantalla %s: se ve una sola cosa, y es la verdad', async (_como, aviso) => {
    m.falla(MOTIVO)
    act(() => void toast(aviso))
    await pasan(1000)
    expect(avisos()).toEqual([MOTIVO])
  })

  it('un aviso que dice algo más que el motivo se queda como está', async () => {
    m.falla(MOTIVO)
    act(() => void toast({ title: 'Se guardaron 3 de 5', description: `Café: ${MOTIVO}`, variant: 'destructive' }))
    await pasan(1000)
    expect(avisos()).toEqual([`Se guardaron 3 de 5Café: ${MOTIVO}`])
  })

  it('los avisos de otra cosa no cambian: ni lo que salió bien, ni un error de después', async () => {
    m.falla(MOTIVO)
    act(() => void toast({ title: 'Producto creado' }))
    await pasan(1000)
    act(() => void toast({ title: 'No se pudo borrar', description: 'Tiene ventas', variant: 'destructive' }))
    await pasan(0)
    expect(avisos().sort()).toEqual([MOTIVO, 'No se pudo borrarTiene ventas'])
  })
})

it('mientras tarda lo dice una vez, y lo quita al terminar', async () => {
  m.cambia()
  await pasan(0)
  expect(avisos()).toEqual([])
  m.tarda = true
  m.cambia()
  m.cambia()
  await pasan(60_000)
  expect(avisos()).toEqual(['Está tardando más de lo normal. Seguimos en eso.'])
  m.tarda = false
  m.cambia()
  await pasan(1000)
  expect(avisos()).toEqual([])
})

describe('al saberse en qué quedó', () => {
  const saberse = async (...ds: Array<Record<string, unknown>>) => {
    act(() => ds.forEach(d => m.sabe({ desde, lugar, ...d } as Desenlace)))
    await pasan(0)
  }

  it.each([
    [{ tipo: 'hecho', bien: true }, /^Tu cambio sí llegó \(0?3:42.*\)Revisa que haya quedado completo antes de repetirlo\.$/],
    [{ tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe' }, /^Hubo un problema con tu cambio \(0?3:42.*\)Ese nombre ya existe$/],
    [{ tipo: 'hecho', bien: false }, /^Hubo un problema con tu cambio \(0?3:42.*\)Revisa cómo quedó antes de repetirlo\.$/],
    [{ tipo: 'cerrado' }, /^Tu cambio no llegó \(0?3:42.*\)No se guardó\. Vuelve a hacerlo\.$/],
    [{ tipo: 'sin-saber' }, /^No sabemos si tu cambio se guardó \(0?3:42.*\)Revísalo antes de repetirlo\.$/],
  ])('%o: lo dice, y se queda hasta que lo cierren', async (d, dice) => {
    await saberse(d)
    await pasan(10 * 60_000)
    expect(avisos()).toEqual([expect.stringMatching(dice)])
    fireEvent.click(screen.getByRole('button'))
    await pasan(1000)
    expect(avisos()).toEqual([])
  })

  it('🔴 tres a la vez y luego dos avisos de otras pantallas: el que no llegó sigue a la vista', async () => {
    await saberse(
      { tipo: 'cerrado', lugar: 'put /a' },
      { tipo: 'hecho', bien: true, lugar: 'put /b' },
      { tipo: 'hecho', bien: true, lugar: 'put /c' },
    )
    act(() => {
      toast({ title: 'Producto creado' })
      toast({ title: 'Categoría creada' })
      toast({ title: 'Menú creado' })
    })
    await pasan(0)
    expect(avisos()).toEqual([
      expect.stringMatching(/^2 cambios sí llegaron \(0?3:42.*\)Revisa que hayan quedado completos antes de repetirlos\.$/),
      expect.stringMatching(/^Tu cambio no llegó/),
      'Menú creado',
      'Categoría creada',
    ])
  })

  it('al guardar otra vez ahí mismo, el «vuelve a hacerlo» de ése se quita; el de los otros, no', async () => {
    await saberse({ tipo: 'cerrado', lugar: 'put /a' }, { tipo: 'cerrado', lugar: 'put /b', desde: desde + 60_000 })
    expect(avisos()).toEqual([
      expect.stringMatching(/^2 cambios no llegaron \(0?3:42.*, 0?3:43.*\)No se guardaron\. Revisa cuáles faltan y vuelve a hacerlos\.$/),
    ])
    act(() => m.intenta('put /otro'))
    act(() => m.intenta('put /a'))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó \(0?3:43/)])
    act(() => m.intenta('put /b'))
    await pasan(1000)
    expect(avisos()).toEqual([])
  })

  // Codex código r2 #7: los avisos fijos de otras pantallas (p. ej. «Guardaste otra zona horaria. Recarga») siguen con el tope de siempre.
  it('un aviso fijo de otra pantalla, cinco veces: no se amontona', async () => {
    act(() => {
      for (let i = 0; i < 5; i++) toast({ title: 'Guardaste otra zona horaria', duration: Infinity })
    })
    await saberse({ tipo: 'cerrado' })
    expect(avisos()).toHaveLength(3)
  })

  it('lo que la persona ya cerró no se vuelve a contar', async () => {
    await saberse({ tipo: 'cerrado' })
    fireEvent.click(screen.getByRole('button'))
    await pasan(1000)
    await saberse({ tipo: 'cerrado' })
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
  })
})

describe('lo que está en pantalla se pone al día', () => {
  let leidas: number
  let guardado: string[]
  /** Una lista en pantalla; cada lectura tarda 1 s y trae lo que había al pedirla. */
  const lista = () => {
    leidas = 0
    guardado = []
    const o = new QueryObserver(qc, {
      queryKey: ['grupos'],
      queryFn: () => {
        leidas++
        const foto = [...guardado]
        return new Promise<string[]>(ok => setTimeout(() => ok(foto), 1000))
      },
    })
    o.subscribe(() => undefined)
    return o
  }
  const sabe = (tipo: 'hecho' | 'cerrado' | 'sin-saber') => m.sabe({ desde, lugar, tipo, bien: true } as Desenlace)

  it('🔴 la lista se estaba cargando cuando se guardó: no se queda con la foto de antes', async () => {
    const o = lista()
    guardado.push('Nuevo')
    sabe('hecho')
    await pasan(5000)
    expect(o.getCurrentResult().data).toEqual(['Nuevo'])
  })

  // Codex código r2 #3: la lectura sigue sin nadie mirando, y su foto vieja se daba por buena al regresar.
  it('🔴 salió de la lista mientras se cargaba: al regresar ve lo guardado', async () => {
    const o = lista()
    guardado.push('Nuevo')
    sabe('hecho')
    await pasan(100)
    o.destroy()
    await pasan(5000)
    const otraVez = new QueryObserver(qc, { ...o.options, staleTime: 30_000 })
    otraVez.subscribe(() => undefined)
    await pasan(2000)
    expect(otraVez.getCurrentResult().data).toEqual(['Nuevo'])
  })

  it.each(['hecho', 'sin-saber'] as const)('%s: tres que llegan juntos, una sola lectura', async tipo => {
    lista()
    await pasan(2000)
    sabe(tipo)
    sabe(tipo)
    sabe(tipo)
    await pasan(5000)
    expect(leidas).toBe(2)
  })

  it('si no llegó, no hay nada que releer', async () => {
    lista()
    await pasan(2000)
    sabe('cerrado')
    await pasan(5000)
    expect(leidas).toBe(1)
  })
})
