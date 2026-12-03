// hz:6ce9b604:D1 (Codex r4): quién ve el recuadro de un turno no lo decide el permiso guardado en el panel, lo decide el
// SERVIDOR al entregar (o negar) los turnos. Y la lectura que cuenta es la que sale DESPUÉS del aviso.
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

const cargada = (queryClient: QueryClient) => expect.poll(() => queryClient.getQueryData(LLAVE)).toBeDefined()

describe('recargarTrasAviso', () => {
  it('el SERVIDOR entrega los turnos: vuelve a leer y dice que sí', async () => {
    const p = conLaListaAbierta(async vez => `lectura ${vez}`)
    await cargada(p.queryClient)

    expect(await recargarTrasAviso(p.queryClient, DE_LA_LISTA)).toBe(true)
    expect(p.lecturas()).toBe(2)
    expect(p.queryClient.getQueryData(LLAVE)).toBe('lectura 2')
    p.quitar()
  })

  it('🔴 el SERVIDOR ya no los entrega (le quitaron «Ver turnos»): dice que no', async () => {
    const p = conLaListaAbierta(async vez => {
      if (vez > 1) throw Object.assign(new Error('Forbidden'), { response: { status: 403 } })
      return 'lectura 1'
    })
    await cargada(p.queryClient)

    expect(await recargarTrasAviso(p.queryClient, DE_LA_LISTA)).toBe(false)
    p.quitar()
  })

  it('🔴 una lectura que salió ANTES del aviso no cuenta: se lee otra vez y gana la nueva', async () => {
    let soltarLaVieja: (v: string) => void = () => {}
    const p = conLaListaAbierta(vez =>
      vez === 1 ? new Promise<string>(resolve => (soltarLaVieja = resolve)) : Promise.resolve('turno CERRADO'),
    )
    await expect.poll(() => p.lecturas()).toBe(1) // la primera lectura va en camino (ya leyó el turno abierto)

    expect(await recargarTrasAviso(p.queryClient, DE_LA_LISTA)).toBe(true)
    expect(p.lecturas()).toBe(2)
    soltarLaVieja('turno ABIERTO') // la respuesta vieja llega tarde y no pisa a la nueva
    await Promise.resolve()
    expect(p.queryClient.getQueryData(LLAVE)).toBe('turno CERRADO')
    p.quitar()
  })

  it('si la pantalla ya no está abierta, dice que no', async () => {
    const p = conLaListaAbierta(async () => 'lectura')
    await cargada(p.queryClient)
    p.quitar()

    expect(await recargarTrasAviso(p.queryClient, DE_LA_LISTA)).toBe(false)
  })
})
