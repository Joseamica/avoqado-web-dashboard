// La dirección la puede escribir cualquiera: lo que no se entiende se ignora y nunca llega al SERVIDOR.
import { act, render } from '@testing-library/react'
import { createElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { loQueSeBusca, useFiltrosDesdeLaDireccion, useParametros } from './filtrosDesdeLaDireccion'

const ETAPAS = [{ id: 's1' }, { id: 's2' }]

function abrir(ruta: string) {
  const visto = {
    actual: null as unknown as ReturnType<typeof useFiltrosDesdeLaDireccion>,
    otros: null as unknown as ReturnType<typeof useParametros>,
  }
  function Sonda() {
    visto.actual = useFiltrosDesdeLaDireccion(ETAPAS)
    visto.otros = useParametros()
    return null
  }
  const router = createMemoryRouter([{ path: '/encargos', element: createElement(Sonda) }], {
    initialEntries: ['/antes', ruta],
    initialIndex: 1,
  })
  render(createElement(RouterProvider, { router }))
  return { router, visto, direccion: () => router.state.location.search + router.state.location.hash }
}

describe('filtros desde la dirección', () => {
  it('lee la vista, la etapa y la búsqueda', () => {
    const { visto } = abrir('/encargos?view=overdue&stage=s2&q=anillo%20azul#lista')
    expect(visto.actual[0]).toEqual({ view: 'overdue', stageId: 's2', q: 'anillo azul' })
  })

  it('«Por cobrar» también va en la dirección', () => {
    const { visto, direccion } = abrir('/encargos?view=owed')
    expect(visto.actual[0].view).toBe('owed')
    act(() => visto.actual[1]({ q: 'ana' }))
    expect(direccion()).toBe('?view=owed&q=ana')
  })

  it.each([
    ['sin nada', ''],
    ['una vista que no existe', '?view=entregados'],
    ['el nombre de algo que todo objeto trae', '?view=constructor&stage=constructor'],
    ['una etapa que ya no se usa', '?stage=archivada'],
    ['espacios en la búsqueda', '?q=%20%20'],
    ['un carácter que el SERVIDOR rechaza', '?q=%00'],
  ])('%s: lo de siempre', (_caso, search) => {
    expect(abrir(`/encargos${search}`).visto.actual[0]).toEqual({ view: 'active', stageId: undefined, q: undefined })
  })

  it('una búsqueda más larga de lo que acepta el SERVIDOR se corta, sin partir un emoji', () => {
    expect(loQueSeBusca('x'.repeat(300))).toHaveLength(100)
    expect(loQueSeBusca('x'.repeat(99) + '💍')).toBe('x'.repeat(99))
    expect(loQueSeBusca('  a  ')).toBe('a')
  })

  it('cambia sólo lo que se le pide: conserva lo demás y la pestaña, y «atrás» no deshace filtros', () => {
    const { visto, direccion, router } = abrir('/encargos?view=today&column=s1&otra=1#lista')
    act(() => visto.actual[1]({ q: 'mesa', stageId: 's1' }))
    expect(direccion()).toBe('?view=today&column=s1&otra=1&stage=s1&q=mesa#lista')
    act(() => void router.navigate(-1))
    expect(router.state.location.pathname).toBe('/antes')
  })

  it('lo de siempre no se escribe', () => {
    const { visto, direccion } = abrir('/encargos?view=today&stage=s1&q=mesa#tablero')
    act(() => visto.actual[1]({ view: 'active', stageId: undefined, q: undefined }))
    expect(direccion()).toBe('#tablero')
    act(() => visto.otros[1]({ column: 'ready' }))
    expect(direccion()).toBe('?column=ready#tablero')
  })
})
