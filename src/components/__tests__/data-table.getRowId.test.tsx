/**
 * `DataTable` con `getRowId` (Tarea 15, ronda 1): las filas se identifican por id. Sin él la llave es la POSICIÓN y React le pasa el
 * estado de una celda (un popover, un menú, lo tecleado) a la fila que quede en ese lugar tras un refetch.
 */
import type { ColumnDef } from '@tanstack/react-table'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => {
  const t = (k: string) => k
  return { i18n: { t, i18n: { language: 'es' } } }
})
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))

import DataTable from '../data-table'

type Fila = { id: string; name: string }

function Nota({ fila }: { fila: Fila }) {
  const [texto, setTexto] = useState('')
  return <input aria-label={`nota de ${fila.name}`} value={texto} onChange={e => setTexto(e.target.value)} />
}

const columnas: ColumnDef<Fila, unknown>[] = [
  { id: 'name', header: 'Nombre', cell: ({ row }) => <span>{row.original.name}</span> },
  { id: 'nota', header: 'Nota', cell: ({ row }) => <Nota fila={row.original} /> },
]
const porId = (f: Fila) => f.id
const a = { id: 'a', name: 'Aceite' }
const b = { id: 'b', name: 'Botella' }
const c = { id: 'c', name: 'Cera' }

describe('DataTable — getRowId', () => {
  it('🔴 lo que vive en una celda se queda con SU fila aunque un refetch quite la de arriba', () => {
    const { rerender } = render(<DataTable query={null} data={[a, b, c]} rowCount={3} columns={columnas} getRowId={porId} />)
    fireEvent.change(screen.getByLabelText('nota de Botella'), { target: { value: 'cuidado' } })
    rerender(<DataTable query={null} data={[b, c]} rowCount={2} columns={columnas} getRowId={porId} />)
    expect(screen.getByLabelText('nota de Botella')).toHaveValue('cuidado')
    expect(screen.getByLabelText('nota de Cera')).toHaveValue('')
  })

  it('arrastrar sobre las casillas elige las filas por su id', () => {
    const elegidas = vi.fn()
    render(<DataTable query={null} data={[a, b, c]} rowCount={3} columns={columnas} getRowId={porId} enableRowSelection onRowSelectionChange={elegidas} />)
    const casillas = screen.getAllByRole('checkbox', { name: 'Select row' })
    fireEvent.mouseDown(casillas[0].parentElement!)
    fireEvent.mouseEnter(screen.getByText('Cera').closest('tr')!)
    fireEvent.mouseUp(window)
    expect(elegidas).toHaveBeenLastCalledWith([a, b, c])
  })

  it('hz:15ec4b14:D3 — al releer, lo marcado sigue en SU fila (con su dato nuevo) y se suelta lo que ya no está', () => {
    const elegidas = vi.fn()
    const tabla = (data: Fila[]) => (
      <DataTable query={null} data={data} rowCount={data.length} columns={columnas} enableRowSelection onRowSelectionChange={elegidas} />
    )
    const { rerender } = render(tabla([a, b, c]))
    const marcar = (i: number) => {
      fireEvent.mouseDown(screen.getAllByRole('checkbox', { name: 'Select row' })[i].parentElement!)
      fireEvent.mouseUp(window)
    }
    marcar(1)
    marcar(2)
    expect(elegidas).toHaveBeenLastCalledWith([b, c])
    const bNueva = { ...b, name: 'Botella grande' }
    rerender(tabla([{ id: 'n', name: 'Nueva' }, a, bNueva]))
    expect(elegidas).toHaveBeenLastCalledWith([bNueva])
  })

  it('sin una llave propia por fila (ids repetidos) lo marcado se limpia, como siempre: la posición ya es otra fila', () => {
    const elegidas = vi.fn()
    const tabla = (data: Fila[]) => (
      <DataTable query={null} data={data} rowCount={data.length} columns={columnas} enableRowSelection onRowSelectionChange={elegidas} />
    )
    const { rerender } = render(tabla([a, { ...b, id: 'a' }]))
    fireEvent.mouseDown(screen.getAllByRole('checkbox', { name: 'Select row' })[1].parentElement!)
    fireEvent.mouseUp(window)
    rerender(tabla([c, a, { ...b, id: 'a' }]))
    expect(elegidas).toHaveBeenLastCalledWith([])
  })

  it.each([
    ['entra una fila arriba', [{ id: 'n', name: 'Nueva' }, a, b, c]],
    ['se va la última', [b, c]],
  ])('a medio arrastre %s: no marca filas de más ni truena', (_caso, despues) => {
    const elegidas = vi.fn()
    const tabla = (data: Fila[]) => (
      <DataTable query={null} data={data} rowCount={data.length} columns={columnas} enableRowSelection onRowSelectionChange={elegidas} />
    )
    const { rerender } = render(tabla([a, b, c]))
    fireEvent.mouseDown(screen.getAllByRole('checkbox', { name: 'Select row' })[2].parentElement!)
    rerender(tabla(despues))
    fireEvent.mouseEnter(screen.getByText('Botella').closest('tr')!)
    fireEvent.mouseUp(window)
    expect(elegidas).toHaveBeenLastCalledWith([c])
  })
})
