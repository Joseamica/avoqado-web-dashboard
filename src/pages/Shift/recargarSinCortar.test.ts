// Caso 1 de hz:1d10e3f9:D3. El DUEÑO entra a «Turnos»; la lista viaja y la CAJERA cobra mientras tanto. El aviso de pago
// sólo invalidaba: en la primera carga (sin datos) TanStack reutiliza la lectura en camino, que el SERVIDOR leyó ANTES del
// cobro, y la pantalla se quedaba con el «Subtotal» viejo hasta recargar.
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { recargarSinCortar } from './recargarSinCortar'

/** Una lectura que contesta cuando la prueba dice, con lo que el SERVIDOR tenía al recibirla. */
function servidorLento() {
  let version = 0
  const pendientes: Array<() => void> = []
  let pedidas = 0
  const queryFn = () => {
    pedidas++
    const vista = version // lo que el SERVIDOR leyó al recibir la petición
    return new Promise<number>(resolve => pendientes.push(() => resolve(vista)))
  }
  return {
    queryFn,
    cobrar: () => version++,
    contestarTodo: async () => {
      while (pendientes.length) pendientes.shift()!()
      await new Promise(r => setTimeout(r, 0))
    },
    get pedidas() {
      return pedidas
    },
  }
}

function lista(qc: QueryClient, queryFn: () => Promise<number>) {
  const obs = new QueryObserver(qc, { queryKey: ['shifts', 'v1', 0, 20], queryFn })
  const quitar = obs.subscribe(() => {})
  return { obs, quitar }
}

const filtro = { predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] === 'shifts' && q.queryKey[1] === 'v1' }

describe('recargarSinCortar (aviso de pago en «Turnos»)', () => {
  it('🔴 primera carga: el cobro que llega mientras viaja la lista termina pintado (ya no se queda en el dato viejo)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const s = servidorLento()
    const { obs, quitar } = lista(qc, s.queryFn)
    expect(s.pedidas).toBe(1) // la lista salió; el SERVIDOR la leyó sin el cobro

    s.cobrar()
    const recarga = recargarSinCortar(qc, filtro)
    await s.contestarTodo() // contesta la primera (sin el cobro) …
    await s.contestarTodo() // … y la que salió después del aviso
    await recarga

    expect(obs.getCurrentResult().data).toBe(1)
    quitar()
  })

  it('🔴 con red lenta y muchos cobros seguidos, la lista sí termina de cargar: no se corta la lectura en camino y los avisos se juntan en una sola', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const s = servidorLento()
    const { obs, quitar } = lista(qc, s.queryFn)

    const recargas: Promise<void>[] = []
    for (let i = 0; i < 5; i++) {
      s.cobrar()
      recargas.push(recargarSinCortar(qc, filtro))
    }
    expect(s.pedidas).toBe(1) // ninguna lectura se cortó ni se volvió a pedir mientras viajaba la primera

    await s.contestarTodo()
    expect(obs.getCurrentResult().data).toBe(0) // la primera llegó y se pintó: la pantalla no se queda en «Cargando»
    await s.contestarTodo()
    await Promise.all(recargas)

    expect(s.pedidas).toBe(2) // cinco avisos → una sola lectura de más
    expect(obs.getCurrentResult().data).toBe(5)
    quitar()
  })

  it('sin lectura en camino, el aviso pide una sola vez', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const s = servidorLento()
    const { obs, quitar } = lista(qc, s.queryFn)
    await s.contestarTodo()
    expect(s.pedidas).toBe(1)

    s.cobrar()
    const recarga = recargarSinCortar(qc, filtro)
    await s.contestarTodo()
    await recarga

    expect(s.pedidas).toBe(2)
    expect(obs.getCurrentResult().data).toBe(1)
    quitar()
  })
})
