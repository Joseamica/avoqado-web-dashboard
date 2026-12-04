// hz:6ce9b604:D1: el aviso en vivo de un turno no trae importes; las cifras sólo salen de volver a leerle al SERVIDOR lo que
// está en pantalla. Y la lectura que cuenta es la que sale DESPUÉS del aviso (Codex r4).
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { recargarTrasAviso } from './recargarTrasAviso'

const LLAVE = ['shifts', 'v1', 0, 20]
const DE_LA_LISTA = { predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] === 'shifts' && q.queryKey[1] === 'v1' }

/** Una pantalla con la lista abierta: una consulta activa cuyas lecturas contesta `leer` (una por llamada). */
function conLaListaAbierta(leer: (vez: number) => Promise<unknown>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let lecturas = 0
  const quitar = new QueryObserver(queryClient, { queryKey: LLAVE, queryFn: () => leer(++lecturas) }).subscribe(() => {})
  return { queryClient, quitar, lecturas: () => lecturas }
}

describe('recargarTrasAviso', () => {
  it('vuelve a leerle al SERVIDOR lo que está en pantalla', async () => {
    const p = conLaListaAbierta(async vez => `lectura ${vez}`)
    await expect.poll(() => p.queryClient.getQueryData(LLAVE)).toBeDefined()

    await recargarTrasAviso(p.queryClient, DE_LA_LISTA)

    expect(p.lecturas()).toBe(2)
    expect(p.queryClient.getQueryData(LLAVE)).toBe('lectura 2')
    p.quitar()
  })

  it('🔴 una lectura que salió ANTES del aviso no cuenta: se lee otra vez y gana la nueva', async () => {
    let soltarLaVieja: (v: string) => void = () => {}
    const p = conLaListaAbierta(vez =>
      vez === 1 ? new Promise<string>(resolve => (soltarLaVieja = resolve)) : Promise.resolve('turno CERRADO'),
    )
    await expect.poll(() => p.lecturas()).toBe(1) // la primera lectura va en camino (ya leyó el turno abierto)

    await recargarTrasAviso(p.queryClient, DE_LA_LISTA)

    expect(p.lecturas()).toBe(2)
    soltarLaVieja('turno ABIERTO') // la respuesta vieja llega tarde y no pisa a la nueva
    await Promise.resolve()
    expect(p.queryClient.getQueryData(LLAVE)).toBe('turno CERRADO')
    p.quitar()
  })
})
