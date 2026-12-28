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
  intenta: (_lugar: string, _desde: number) => undefined as void,
  entraOtra: () => undefined as void,
}))
vi.mock('@/api', () => ({
  guardados: {
    alFallar: (fn: typeof m.falla) => void (m.falla = fn),
    alIntentar: (fn: typeof m.intenta) => void (m.intenta = fn),
    alEntrarOtra: (fn: typeof m.entraOtra) => void (m.entraOtra = fn),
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
  avisarDeGuardados()
  render(
    <MemoryRouter>
      <Toaster />
    </MemoryRouter>,
  )
})
afterEach(async () => {
  for (const b of document.querySelectorAll('[toast-close]')) fireEvent.click(b)
  await pasan(1000)
  vi.useRealTimers()
})

const desde = new Date(2026, 11, 27, 15, 42).getTime()
const lugar = 'post /x'

const saberse = async (...ds: Array<Record<string, unknown>>) => {
  act(() => ds.forEach(d => m.sabe({ numero: String(d.lugar), desde, lugar, ...d } as Desenlace)))
  await pasan(0)
}

describe('lo que quedó de antes de recargar', () => {
  const DUDA = /^No pudimos confirmar si tu cambio se guardó \(0?3:42.*\)Te avisamos aquí en cuanto lo sepamos\.$/

  it('un solo aviso, que se queda mientras no se sepa; al saberse se cambia por lo que pasó', async () => {
    await saberse({ tipo: 'por-confirmar' })
    await pasan(10 * 60_000)
    expect(avisos()).toEqual([expect.stringMatching(DUDA)])
    await saberse({ tipo: 'hecho', bien: true })
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio sí llegó/)])
  })

  it('dos por confirmar y se sabe de uno: el otro sigue', async () => {
    await saberse({ tipo: 'por-confirmar', lugar: 'put /a' }, { tipo: 'por-confirmar', lugar: 'put /b', desde: desde + 60_000 })
    expect(avisos()).toEqual([expect.stringMatching(/^No pudimos confirmar si 2 cambios se guardaron/)])
    await saberse({ tipo: 'cerrado', lugar: 'put /a' })
    await pasan(1000)
    expect(avisos().sort()).toEqual([
      expect.stringMatching(/^No pudimos confirmar si tu cambio.*3:43/),
      expect.stringMatching(/^Tu cambio no llegó.*3:42/),
    ])
  })

  // Codex código r5 #2: dos del mismo lugar en el mismo milisegundo; al saberse de uno se quitaba la duda del otro.
  it('dos iguales del mismo instante: cada uno tiene su número', async () => {
    await saberse(
      { tipo: 'por-confirmar', numero: 'a' },
      { tipo: 'por-confirmar', numero: 'b' },
      { tipo: 'hecho', bien: true, numero: 'a' },
    )
    await pasan(1000)
    expect(avisos().sort()).toEqual([expect.stringMatching(DUDA), expect.stringMatching(/^Tu cambio sí llegó/)])
  })

  it('era de otra persona: se quita y no se dice en qué quedó', async () => {
    await saberse({ tipo: 'por-confirmar' }, { tipo: 'olvidado' })
    await pasan(1000)
    expect(avisos()).toEqual([])
  })

  // Codex código r4 #1 y r5 #5: se corregía o se callaba lo que decía la pantalla, y con eso se iba el rechazo de otro proveedor o «el producto sí quedó».
  it('🔴 lo que dicen otros avisos en ese instante no se toca', async () => {
    await saberse({ tipo: 'por-confirmar' })
    act(() => {
      toast({ title: 'No se guardó el precio de Lala', description: 'El precio ahora es $26', variant: 'destructive' })
      toast({
        title: 'No sabemos si se guardó el precio de Alpura',
        description: 'Ábrelo otra vez para ver cuál quedó',
        variant: 'destructive',
      })
    })
    await pasan(1000)
    expect(avisos().sort()).toEqual([
      expect.stringMatching(DUDA),
      'No sabemos si se guardó el precio de AlpuraÁbrelo otra vez para ver cuál quedó',
      'No se guardó el precio de LalaEl precio ahora es $26',
    ])
  })
})

describe('al no mandarse', () => {
  const MOTIVO = 'Cambió la cuenta en este navegador antes de confirmar el último cambio. No sabemos si se guardó.'
  it('🔴 la pantalla sólo dijo «Error» (o nada): el motivo lo dice el panel', async () => {
    m.falla(MOTIVO)
    await pasan(1000)
    expect(avisos()).toEqual([MOTIVO])
  })

  it('la pantalla ya enseña el motivo: no se repite', async () => {
    m.falla(MOTIVO)
    act(() => void toast({ title: 'Error', description: MOTIVO })) // la pantalla lo recibe después que el panel
    await pasan(1000)
    expect(avisos()).toEqual([`Error${MOTIVO}`])
  })

  // Codex código r10 #6
  it('🔴 lo que está a la vista es de antes: se dice', async () => {
    act(() => void toast({ title: MOTIVO, duration: Infinity }))
    m.falla(MOTIVO)
    await pasan(1000)
    expect(avisos()).toEqual([MOTIVO, MOTIVO])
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
  expect(avisos()).toEqual([
    'Seguimos guardando tu cambioEstá tardando más de lo normal. Si se cortó el internet, lo guardamos en cuanto vuelva, o te decimos si no se pudo.',
  ])
  m.tarda = false
  m.cambia()
  await pasan(1000)
  expect(avisos()).toEqual([])
})

describe('al saberse en qué quedó', () => {
  it.each([
    [
      { tipo: 'hecho', bien: true },
      /^Tu cambio sí llegó \(0?3:42.*\)Revisa que haya quedado completo antes de repetirlo\. Si no lo ves, termina lo que estés escribiendo y recarga\.$/,
    ],
    [{ tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe' }, /^Hubo un problema con tu cambio \(0?3:42.*\)Ese nombre ya existe$/],
    [{ tipo: 'hecho', bien: false }, /^Hubo un problema con tu cambio \(0?3:42.*\)Revisa cómo quedó antes de repetirlo\.$/],
    [{ tipo: 'cerrado' }, /^Tu cambio no llegó \(0?3:42.*\)No se guardó\. Vuelve a hacerlo\.$/],
    [
      { tipo: 'sin-saber' },
      /^No sabemos si tu cambio se guardó \(0?3:42.*\)Revísalo antes de repetirlo\. Si no lo ves, termina lo que estés escribiendo y recarga\.$/,
    ],
  ])('%o: lo dice, y se queda hasta que lo cierren', async (d, dice) => {
    await saberse(d)
    await pasan(10 * 60_000)
    expect(avisos()).toEqual([expect.stringMatching(dice)])
    fireEvent.click(document.querySelector('[toast-close]')!)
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
      expect.stringMatching(
        /^2 cambios sí llegaron \(0?3:42.*\)Revisa que hayan quedado completos antes de repetirlos\. Si no los ves, termina lo que estés escribiendo y recarga\.$/,
      ),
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
    act(() => m.intenta('put /otro', Date.now()))
    act(() => m.intenta('put /a', Date.now()))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó \(0?3:43/)])
    act(() => m.intenta('put /b', Date.now()))
    await pasan(1000)
    expect(avisos()).toEqual([])
  })

  // Codex código r8 #5: «Menú 1» no llegó; al guardar «Menú 2» se supo, y el mismo guardado quitaba ese aviso antes de que se viera.
  it('🔴 lo que se supo después de tocar «Guardar» no lo quita ese guardado', async () => {
    const toco = Date.now()
    await pasan(200)
    await saberse({ tipo: 'cerrado' })
    act(() => m.intenta(lugar, toco))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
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

// Codex código r7 #7 y #8: releer solo pisaba lo que la persona ya escribía, y cortar esa lectura dejaba vieja la lista de otra cosa.
describe('lo que está en pantalla', () => {
  it.each(['hecho', 'sin-saber', 'cerrado'] as const)('🔴 %s: no se relee solo ni se corta ninguna lectura', async tipo => {
    let leidas = 0
    const lista = new QueryObserver(qc, {
      queryKey: ['grupos'],
      queryFn: () => new Promise<number>(ok => setTimeout(() => ok(++leidas), 1000)),
    })
    lista.subscribe(() => undefined)
    await pasan(500)
    await saberse({ tipo, bien: true })
    fireEvent.input(document.body)
    await pasan(5000)
    expect(lista.getCurrentResult()).toMatchObject({ data: 1, fetchStatus: 'idle' })
  })

  // Codex código r8 #2: «Recargar» borraba lo que la persona estaba escribiendo en otra pantalla.
  it.each(['hecho', 'sin-saber', 'cerrado', 'por-confirmar'] as const)('%s: no ofrece un botón que recargue', async tipo => {
    await saberse({ tipo, bien: true })
    expect(screen.getAllByRole('button')).toHaveLength(1) // la ✕
  })
})

// Codex código r8 #3: el rechazo que llegaba con la persona ya en otra página no lo decía nadie.
describe('un rechazo que llega tarde y ya se le contestó a su pantalla', () => {
  const TARDE = { tipo: 'hecho', bien: false, enPantalla: true, mensaje: 'La tasa va de 0 a 100' }
  it('🔴 nadie lo dijo: lo dice el panel, y se queda', async () => {
    await saberse(TARDE)
    expect(avisos()).toEqual([])
    await pasan(60_000)
    expect(avisos()).toEqual([expect.stringMatching(/^Hubo un problema con tu cambio \(0?3:42.*\)La tasa va de 0 a 100$/)])
  })

  it('su pantalla ya dio el motivo: no se repite', async () => {
    await saberse(TARDE)
    act(() => void toast({ title: 'La tasa va de 0 a 100' }))
    await pasan(1000)
    expect(avisos()).toHaveLength(1)
  })

  // Codex código r10 #6: «La tasa va de 0 a 100» de otro producto seguía a la vista y callaba éste.
  it('🔴 el mismo texto ya estaba a la vista por otra cosa: se dice', async () => {
    act(() => void toast({ title: 'La tasa va de 0 a 100', duration: Infinity }))
    await saberse(TARDE)
    await pasan(1000)
    expect(avisos()).toEqual(['La tasa va de 0 a 100', expect.stringMatching(/^Hubo un problema con tu cambio/)])
  })

  // Codex código r9 #3: cualquier aviso rojo del mismo medio segundo, también el del panel, callaba el rechazo.
  it('🔴 dos precios rechazados al volver la red: cuenta los dos, aunque digan lo mismo', async () => {
    await saberse(TARDE)
    await pasan(100)
    await saberse({ ...TARDE, lugar: 'put /y' })
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Hubo un problema con 2 cambios/)])
  })

  it('🔴 en ese medio segundo sale el error de otra cosa: el rechazo se dice igual', async () => {
    await saberse(TARDE)
    act(() => void toast({ title: 'No se pudo cargar el menú', variant: 'destructive' }))
    await pasan(1000)
    expect(avisos()).toEqual(['No se pudo cargar el menú', expect.stringMatching(/^Hubo un problema con tu cambio/)])
  })

  it('un error de antes no cuenta como suyo', async () => {
    act(() => void toast({ title: 'Otra cosa falló', variant: 'destructive', duration: Infinity }))
    await saberse(TARDE)
    await pasan(1000)
    expect(avisos()).toHaveLength(2)
  })
})

// Codex código r9 #4: el aviso de una persona se quedaba a la vista de quien entraba después, y el que venía en camino salía con la otra ya adentro.
describe('entra otra persona', () => {
  it('🔴 lo que se le dijo a la anterior se quita, y lo que estaba por decirse ya no sale', async () => {
    await saberse({ tipo: 'por-confirmar' }, { tipo: 'cerrado', lugar: 'post /y' })
    expect(avisos()).toHaveLength(2)
    await saberse({ tipo: 'hecho', bien: false, enPantalla: true, mensaje: 'La tasa va de 0 a 100', lugar: 'put /z' })
    act(() => m.falla('Cambió la cuenta'))
    act(() => m.entraOtra())
    await pasan(1000)
    expect(avisos()).toEqual([])
  })
})
