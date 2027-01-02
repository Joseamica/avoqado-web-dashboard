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
import { avisarDeGuardados, yaSeSupo } from '../avisosDeGuardado'
import type { Desenlace } from '../guardadoSeguro'

vi.unmock('react-i18next')
const m = vi.hoisted(() => ({
  tarda: false,
  cambia: () => undefined as void,
  falla: (_mensaje: string) => undefined as void,
  sabe: (_d: Desenlace) => undefined as void,
  entraOtra: () => undefined as void,
  guarda: (_que: string, _desde: number) => undefined as void,
}))
vi.mock('@/api', () => ({
  guardados: {
    alFallar: (fn: typeof m.falla) => void (m.falla = fn),
    alEntrarOtra: (fn: typeof m.entraOtra) => void (m.entraOtra = fn),
    alGuardarse: (fn: typeof m.guarda) => void (m.guarda = fn),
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

const saberse = async (...ds: Array<Record<string, unknown>>) => {
  act(() => ds.forEach(d => m.sabe({ numero: 'x', desde, ...d } as Desenlace)))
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
    await saberse({ tipo: 'por-confirmar', numero: 'a' }, { tipo: 'por-confirmar', numero: 'b', desde: desde + 60_000 })
    expect(avisos()).toEqual([expect.stringMatching(/^No pudimos confirmar si 2 cambios se guardaron/)])
    await saberse({ tipo: 'cerrado', numero: 'a' })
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

// Codex código r10 #6 y r11 #7: buscar el texto en la página callaba el motivo si otra cosa ya lo había dicho.
it('🔴 cambió la cuenta con la pantalla a la vista: se dice siempre, aunque ese texto ya esté por otra cosa', async () => {
  const MOTIVO = 'Cambió la cuenta en este navegador antes de confirmar el último cambio. No sabemos si se guardó.'
  act(() => void toast({ title: MOTIVO, duration: Infinity }))
  act(() => m.falla(MOTIVO))
  await pasan(1000)
  expect(avisos()).toEqual([MOTIVO, MOTIVO])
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
    'Seguimos guardando tu cambioEstá tardando más de lo normal. Si se cortó el internet, en cuanto vuelva te decimos si se guardó.',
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
    [{ tipo: 'cerrado' }, /^Tu cambio no llegó \(0?3:42.*\)No se guardó\. Vuelve a hacerlo\. Si ya lo hiciste, cierra este aviso\.$/],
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
    await saberse({ tipo: 'cerrado', numero: 'a' }, { tipo: 'hecho', bien: true, numero: 'b' }, { tipo: 'hecho', bien: true, numero: 'c' })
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

  it('dos que no llegaron: un solo aviso, que dice cuántos y a qué hora', async () => {
    await saberse({ tipo: 'cerrado', numero: 'a' }, { tipo: 'cerrado', numero: 'b', desde: desde + 60_000 })
    expect(avisos()).toEqual([
      expect.stringMatching(
        /^2 cambios no llegaron \(0?3:42.*, 0?3:43.*\)No se guardaron\. Revisa cuáles faltan y vuelve a hacerlos\. Si ya los hiciste, cierra este aviso\.$/,
      ),
    ])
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

// Codex código r8 #3, r9 #3 y r11 #7: el rechazo que llegaba con la persona ya en otra página, o a la vez que otro igual, no lo decía nadie.
describe('un rechazo que llegó cuando ya se le había dicho que tardaba', () => {
  const TARDE = { tipo: 'hecho', bien: false, mensaje: 'La tasa va de 0 a 100' }
  it('🔴 se dice, aunque ese mismo texto esté a la vista por otra cosa, y se queda', async () => {
    act(() => void toast({ title: 'La tasa va de 0 a 100', duration: Infinity }))
    await saberse(TARDE)
    await pasan(60_000)
    expect(avisos()).toEqual([
      'La tasa va de 0 a 100',
      expect.stringMatching(/^Hubo un problema con tu cambio \(0?3:42.*\)La tasa va de 0 a 100$/),
    ])
  })

  it('🔴 dos precios rechazados al volver la red: cuenta los dos, aunque digan lo mismo', async () => {
    await saberse(TARDE)
    await saberse({ ...TARDE, numero: 'y' })
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Hubo un problema con 2 cambios/)])
  })
})

// Codex código r9 #4: el aviso de una persona se quedaba a la vista de quien entraba después, y el que venía en camino salía con la otra ya adentro.
describe('entra otra persona', () => {
  it('🔴 lo que se le dijo a la anterior se quita', async () => {
    await saberse({ tipo: 'por-confirmar' }, { tipo: 'cerrado', numero: 'y' })
    expect(avisos()).toHaveLength(2)
    act(() => m.entraOtra())
    await pasan(1000)
    expect(avisos()).toEqual([])
  })
})

// Dirección 9 (tras Codex código r13 #4 a #7): una sola regla. Todo lo que hubo que averiguar dice cómo acabó, y sólo se cuenta en un lugar.
describe('una pantalla lo estaba esperando', () => {
  // «Sí llegó», no «se guardó»: el SERVIDOR puede contestar bien y no haber aplicado nada, y eso lo dice su pantalla (Shopify, pólizas).
  it('🔴 sí llegó: lo dice y se quita solo, porque su pantalla ya dijo cómo quedó', async () => {
    m.tarda = true
    m.cambia()
    await pasan(5000)
    m.tarda = false
    act(() => m.cambia())
    await saberse({ tipo: 'hecho', bien: true, enPantalla: true })
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio sí llegó \(0?3:42.*\)$/)])
    await pasan(12_000)
    expect(avisos()).toEqual([])
  })

  it('🔴 tres precios que no llegaron: sólo caben dos avisos de las pantallas; éste dice que fueron tres', async () => {
    for (const numero of ['a', 'b', 'c']) await saberse({ tipo: 'cerrado', enPantalla: true, numero })
    await pasan(20_000)
    expect(avisos()).toEqual([expect.stringMatching(/^3 cambios no llegaron/)])
  })

  it('🔴 cerró el aviso y luego otro no llegó: ya no cuenta los que cerró', async () => {
    for (const numero of ['a', 'b']) await saberse({ tipo: 'cerrado', enPantalla: true, numero })
    fireEvent.click(document.querySelector('[toast-close]')!)
    await pasan(1000)
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'c' })
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
  })

  it('🔴 entra otra persona: a ella no se le cuentan los de antes', async () => {
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'a' })
    act(() => m.entraOtra())
    await pasan(1000)
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'b' })
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
  })

  // Visto en el navegador (casos 6 y 14 de d9.mjs): salía «creado» junto a «Tu cambio no llegó».
  it('lo guardó otra vez, igual: ese «no llegó» se cambia por «sí llegó»; el de otro cambio sigue', async () => {
    await saberse(
      { tipo: 'cerrado', enPantalla: true, numero: 'a', que: 'post /x {"n":"A"}' },
      { tipo: 'cerrado', enPantalla: true, numero: 'b', que: 'post /x {"n":"B"}', desde: desde + 60_000 },
    )
    act(() => m.guarda('post /x {"n":"C"}', Date.now()))
    expect(avisos()).toEqual([expect.stringMatching(/^2 cambios no llegaron/)])
    act(() => m.guarda('post /x {"n":"A"}', Date.now()))
    await pasan(1000)
    expect(avisos().sort()).toEqual([expect.stringMatching(/^Tu cambio no llegó \(0?3:43/), expect.stringMatching(/^Tu cambio sí llegó/)])
    await pasan(12_000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó \(0?3:43/)])
  })

  it('🔴 dos +10 a propósito que no llegaron: guardar uno quita uno', async () => {
    const mas10 = { tipo: 'cerrado', enPantalla: true, que: 'post /puntos +10' }
    await saberse({ ...mas10, numero: 'a' }, { ...mas10, numero: 'b' })
    act(() => m.guarda('post /puntos +10', Date.now()))
    await pasan(12_000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
  })

  it('🔴 lo intentó otra vez, igual, y tampoco llegó: es un cambio, no dos', async () => {
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'a', que: 'put /a 1' }, { tipo: 'cerrado', numero: 'de antes de recargar' })
    await pasan(5000)
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'b', que: 'put /a 1', desde: Date.now() })
    expect(avisos()).toEqual([expect.stringMatching(/^2 cambios no llegaron/)])
    await saberse({ tipo: 'cerrado', numero: 'otro de antes de recargar', desde: Date.now() })
    expect(avisos()).toEqual([expect.stringMatching(/^3 cambios no llegaron/)])
  })

  it('🔴 el otro +10 ya lo había tocado antes de saber que éste no llegó: el aviso sigue', async () => {
    const toco = Date.now()
    await pasan(200)
    await saberse({ tipo: 'cerrado', enPantalla: true, que: 'post /puntos +10' })
    act(() => m.guarda('post /puntos +10', toco))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio no llegó/)])
  })
})

// Encargos 1a-3b, tarea 3: la ventana de un abono decía «Intenta otra vez: no se anota dos veces», y este aviso, encima, «Revísalo antes de repetirlo».
// Y seguía en rojo después de repetirlo y quedar.
describe('no sabemos, y repetirlo no lo hace dos veces', () => {
  const ABONO = 'post /abonos {"moneyKey":"llave-1","amount":300}'
  const duda = (que?: string, numero = 'a') => ({ tipo: 'sin-saber', enPantalla: true, numero, que })
  const SE_REPITE =
    /^No sabemos si tu cambio se guardó \(0?3:42.*\)Si todavía lo tienes en pantalla, intenta otra vez ahí: no se hace dos veces\. Si ya no, revisa primero si quedó\.$/
  const DE_SIEMPRE =
    /^No sabemos si tu cambio se guardó \(.*\)Revísalo antes de repetirlo\. Si no lo ves, termina lo que estés escribiendo y recarga\.$/
  const repetirlo = (que = ABONO) => act(() => m.guarda(que, Date.now()))

  it.each([
    ['con su llave', ABONO],
    ['con su versión', 'put /antes {"expectedVersion":7,"amount":300}'],
    ['dice cómo queda', 'put /accounts/o1/invoiced-outside {"outside":true}'],
  ])('🔴 %s: dice que se intente otra vez ahí; al llegar lo mismo ya no queda nada en rojo', async (_, que) => {
    await saberse(duda(que))
    await pasan(10 * 60_000)
    expect(avisos()).toEqual([expect.stringMatching(SE_REPITE)])
    repetirlo(que)
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^Tu cambio sí llegó/)])
    await pasan(12_000)
    expect(avisos()).toEqual([])
  })

  it.each([
    ['sin llave', 'post /puntos {"points":10}'],
    ['sólo lo escribió en una nota', String.raw`post /puntos {"points":10,"note":"\"moneyKey\":1"}`],
  ])('🔴 %s: el texto de siempre, y aunque llegue otro igual se queda, que pueden ser dos cosas', async (_, que) => {
    await saberse(duda(que))
    repetirlo(que)
    await pasan(12_000)
    expect(avisos()).toEqual([expect.stringMatching(DE_SIEMPRE)])
  })

  it('de antes de recargar no se sabe qué era: el texto de siempre', async () => {
    await saberse(duda())
    repetirlo()
    await pasan(12_000)
    expect(avisos()).toEqual([expect.stringMatching(DE_SIEMPRE)])
  })

  it('dos que se pueden repetir: lo dice de los dos', async () => {
    await saberse(duda(ABONO), duda('post /abonos {"moneyKey":"llave-2","amount":300}', 'b'))
    expect(avisos()).toEqual([
      expect.stringMatching(
        /^No sabemos si 2 cambios se guardaron \(.*\)Si todavía los tienes en pantalla, intenta otra vez ahí: no se hacen dos veces\. Si ya no, revisa primero si quedaron\.$/,
      ),
    ])
  })

  it('🔴 uno se puede repetir y otro no: el texto de siempre; al llegar el primero, queda el otro', async () => {
    await saberse(duda(ABONO), duda('post /puntos {"points":10}', 'b'))
    expect(avisos()).toEqual([
      expect.stringMatching(
        /^No sabemos si 2 cambios se guardaron \(.*\)Revísalos antes de repetirlos\. Si no los ves, termina lo que estés escribiendo y recarga\.$/,
      ),
    ])
    repetirlo()
    await pasan(12_000)
    expect(avisos()).toEqual([expect.stringMatching(DE_SIEMPRE)])
  })

  it('🔴 lo repitió y tampoco se supo: es un cambio, no dos; a la tercera llegó y no queda nada', async () => {
    await saberse(duda(ABONO))
    await pasan(5000)
    await saberse({ ...duda(ABONO, 'b'), desde: Date.now() })
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^No sabemos si tu cambio se guardó/)])
    repetirlo()
    await pasan(12_000)
    expect(avisos()).toEqual([])
  })

  it('🔴 lo repitió y ése no llegó: del primero sigue sin saberse; al llegar se van los dos', async () => {
    await saberse(duda(ABONO))
    await pasan(5000)
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'b', que: ABONO, desde: Date.now() })
    expect(avisos()).toContainEqual(expect.stringMatching(SE_REPITE))
    repetirlo()
    await pasan(12_000)
    expect(avisos()).toEqual([])
  })

  it('🔴 su pantalla ya sabe en qué quedó: se quita ése y ningún otro, aunque se parezcan', async () => {
    const OTRO = 'post /abonos {"moneyKey":"llave-2","amount":300}'
    await saberse(duda(ABONO), duda(OTRO, 'b'), duda(undefined, 'c'))
    act(() => yaSeSupo(ABONO))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^No sabemos si 2 cambios se guardaron/)])
    act(() => yaSeSupo(ABONO))
    act(() => yaSeSupo(undefined))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(/^No sabemos si 2 cambios se guardaron/)])
    act(() => yaSeSupo(OTRO))
    await pasan(1000)
    expect(avisos()).toEqual([expect.stringMatching(DE_SIEMPRE)])
  })

  it('🔴 lo repitió y ése no llegó: al saberlo su pantalla se van los dos', async () => {
    await saberse(duda(ABONO))
    await saberse({ tipo: 'cerrado', enPantalla: true, numero: 'b', que: ABONO, desde: Date.now() })
    act(() => yaSeSupo(ABONO))
    await pasan(1000)
    expect(avisos()).toEqual([])
  })

  it('lo repitió, tardó y sí llegó: se va', async () => {
    await saberse(duda(ABONO))
    await pasan(5000)
    await saberse({ tipo: 'hecho', bien: true, enPantalla: true, numero: 'b', que: ABONO, desde: Date.now() })
    await pasan(12_000)
    expect(avisos()).toEqual([])
  })
})
