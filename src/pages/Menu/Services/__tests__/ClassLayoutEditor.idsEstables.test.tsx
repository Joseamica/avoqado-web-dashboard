/**
 * hz:nube0000:na7eb164: redibujar el mapa no le cambia la casilla a una reserva. Las reservas guardan el `id`
 * de la casilla; el número a la vista se puede recorrer, el `id` no.
 */
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ClassLayoutEditor, type LayoutConfig, type LayoutSpot } from '../ClassLayoutEditor'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

// Un mapa 3 × 3 recién dibujado: ids y números del 1 al 9, como lo genera el editor.
const dado = (): LayoutConfig => ({
  iconType: 'mat',
  rows: 3,
  cols: 3,
  spots: Array.from({ length: 9 }, (_, i) => ({ id: String(i + 1), row: Math.floor(i / 3), col: i % 3, label: String(i + 1), enabled: true })),
})
const en = (spots: LayoutSpot[], row: number, col: number) => spots.find(s => s.row === row && s.col === col)!

function editar(layout: LayoutConfig) {
  const onChange = vi.fn()
  const utils = render(<ClassLayoutEditor value={layout} onChange={onChange} />)
  const casilla = (row: number, col: number) => {
    // Cada casilla es un botón en orden de fila; el índice es fila × columnas + columna.
    const botones = utils.container.querySelectorAll('[data-spot-cell]')
    return botones[row * layout.cols + col] as HTMLElement
  }
  return { onChange, casilla, ...utils }
}

describe('Mapa de lugares: ids estables', () => {
  it('apagar una casilla anterior NO mueve la casilla de quien reservó el lugar 5', () => {
    const { onChange, casilla } = editar(dado())
    fireEvent.click(casilla(0, 1)) // apaga la de en medio de la orilla de arriba
    const spots: LayoutSpot[] = onChange.mock.calls[0][0].spots
    // La casilla (1,1) era el id «5»: sigue siendo «5» y su número a la vista ahora es «4».
    expect(en(spots, 1, 1)).toMatchObject({ id: '5', label: '4', enabled: true })
    // Y ninguna otra casilla tomó el id «5».
    expect(spots.filter(s => s.id === '5')).toHaveLength(1)
    // La apagada guarda su id por si se vuelve a prender, sin número.
    expect(en(spots, 0, 1)).toMatchObject({ id: '2', label: '', enabled: false })
  })

  it('los ids nunca se repiten, aunque se prenda una casilla de un mapa viejo («disabled-…»)', () => {
    const viejo = dado()
    viejo.spots[1] = { ...viejo.spots[1], id: 'disabled-0-1', label: '', enabled: false }
    const { onChange, casilla } = editar(viejo)
    fireEvent.click(casilla(0, 1))
    const spots: LayoutSpot[] = onChange.mock.calls[0][0].spots
    expect(en(spots, 0, 1)).toMatchObject({ id: 'r0c1', enabled: true })
    expect(new Set(spots.map(s => s.id)).size).toBe(spots.length)
  })
})

// hz:3558a552:D4: lo que la ventana quita y vuelve a poner es el mismo lugar, no uno nuevo.
describe('Mapa de lugares: lo que se quita y vuelve', () => {
  let mapa: LayoutConfig | null
  function Ventana({ inicial }: { inicial: LayoutConfig | null }) {
    const [value, setValue] = useState(inicial)
    mapa = value
    return <ClassLayoutEditor value={value} onChange={setValue} />
  }
  const abrir = (inicial: LayoutConfig | null) => render(<Ventana inicial={inicial} />).container
  // − filas, + filas, − columnas, + columnas: los cuatro botones del tamaño, en ese orden.
  const tamaño = (c: HTMLElement, cual: 0 | 1 | 2 | 3) => fireEvent.click(c.querySelectorAll('.tabular-nums')[0].parentElement!.querySelectorAll('button')[cual])
  const prenderOApagar = () => fireEvent.click(screen.getAllByRole('switch')[0])
  const casilla = (c: HTMLElement, i: number) => fireEvent.click(c.querySelectorAll('[data-spot-cell]')[i])

  it.each([
    ['una fila', 0, 1],
    ['una columna', 2, 3],
  ] as const)('🔴 quitar %s y volver a ponerla deja el mapa como estaba', (_, menos, mas) => {
    const c = abrir(dado())
    casilla(c, 8) // la esquina de abajo, apagada: también vuelve apagada
    const antes = structuredClone(mapa)
    tamaño(c, menos)
    tamaño(c, menos)
    expect(mapa!.spots).toHaveLength(3)
    tamaño(c, mas)
    tamaño(c, mas)
    expect(mapa).toEqual(antes)
  })

  it('🔴 apagar el mapa y volver a prenderlo regresa el del salón, no uno de 4 × 6 donde el «5» es otro tapete', () => {
    const c = abrir(dado())
    casilla(c, 1)
    const antes = structuredClone(mapa)
    prenderOApagar()
    expect(mapa).toBeNull()
    prenderOApagar()
    expect(mapa).toEqual(antes)
  })

  it('🔴 un mapa viejo con lugares apagados («disabled-…») también queda idéntico: si no, viajaba entero y pisaba el de otra persona (Codex r1 #1)', () => {
    const viejo = dado()
    viejo.spots[8] = { ...viejo.spots[8], id: 'disabled-2-2', label: '', enabled: false }
    const c = abrir(viejo)
    tamaño(c, 0)
    tamaño(c, 1)
    expect(mapa).toEqual(viejo)
  })

  it('una clase que no tenía mapa empieza con el de 4 × 6', () => {
    abrir(null)
    prenderOApagar()
    expect(mapa).toMatchObject({ rows: 4, cols: 6 })
    expect(mapa!.spots.map(s => s.id)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)))
  })

  it('🔴 haga lo que haga con la ventana abierta, una casilla nunca cambia de id y ningún id se repite', () => {
    let semilla = 7
    const azar = (n: number) => (semilla = (semilla * 48271) % 2147483647) % n
    const c = abrir(dado())
    const visto = new Map(mapa!.spots.map(s => [`${s.row},${s.col}`, s.id]))
    for (let i = 0; i < 120; i++) {
      const que = azar(8)
      if (!mapa || que === 0) prenderOApagar()
      else if (que < 6) tamaño(c, (que % 4) as 0 | 1 | 2 | 3)
      else casilla(c, azar(mapa.spots.length))
      for (const s of mapa?.spots ?? []) {
        const llave = `${s.row},${s.col}`
        if (!visto.has(llave)) visto.set(llave, s.id)
        expect(`${llave}: ${s.id}`).toBe(`${llave}: ${visto.get(llave)}`)
      }
    }
    expect(visto.size).toBeGreaterThan(9)
    expect(new Set(visto.values()).size).toBe(visto.size)
  })
})
