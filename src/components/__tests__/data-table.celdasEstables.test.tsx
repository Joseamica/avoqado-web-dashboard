/**
 * `DataTable` no vuelve a montar sus celdas cuando la pantalla rearma las columnas (un aviso que aparece o se va la repinta): el menú ⋯
 * abierto se cerraba solo (hz:c222f6db:D5). Y lo abierto sigue a SU registro si la lista cambia de orden, aunque no haya `getRowId`.
 */
import type { ColumnDef } from '@tanstack/react-table'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => {
  const t = (k: string) => k
  return { i18n: { t, i18n: { language: 'es' } } }
})
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import DataTable from '../data-table'

type Fila = { id: string; name: string }

const a = { id: 'a', name: 'Aceite' }
const b = { id: 'b', name: 'Botella' }
const c = { id: 'c', name: 'Cera' }

function Nota({ de }: { de: string }) {
  const [texto, setTexto] = useState('')
  return <input aria-label={`nota de ${de}`} value={texto} onChange={e => setTexto(e.target.value)} />
}

/** Como las pantallas que no memorizan sus columnas: funciones nuevas en cada pintado. */
const columnasNuevas = (borrar: (id: string) => void = () => {}): ColumnDef<Fila, unknown>[] => [
  { id: 'name', header: () => <Nota de="encabezado" />, cell: ({ row }) => <span>{row.original.name}</span> },
  { id: 'nota', header: 'Nota', cell: ({ row }) => <Nota de={row.original.name} /> },
  {
    id: 'acciones',
    header: '',
    cell: ({ row }) => (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger>{`menú de ${row.original.name}`}</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => borrar(row.original.id)}>{`Borrar ${row.original.name}`}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]
const tabla = (data: Fila[], borrar?: (id: string) => void) => (
  <DataTable query={null} data={data} rowCount={data.length} columns={columnasNuevas(borrar)} />
)

describe('DataTable — celdas estables', () => {
  it('🔴 el menú abierto sigue abierto cuando la pantalla se repinta con columnas nuevas', async () => {
    const datos = [a, b]
    const { rerender } = render(tabla(datos))
    await userEvent.click(screen.getByText('menú de Botella'))
    expect(screen.getByText('Borrar Botella')).toBeInTheDocument()
    rerender(tabla(datos))
    expect(screen.getByText('Borrar Botella')).toBeInTheDocument()
  })

  it('🔴 si la lista cambia de orden, el menú abierto sigue siendo del mismo registro', async () => {
    const borrar = vi.fn()
    const { rerender } = render(tabla([a, b, c], borrar))
    await userEvent.click(screen.getByText('menú de Botella'))
    rerender(tabla([c, a, b], borrar))
    await userEvent.click(screen.getByText('Borrar Botella'))
    expect(borrar).toHaveBeenCalledExactlyOnceWith('b')
  })

  it('🔴 si el registro del menú abierto desaparece, el menú se cierra y no pasa al renglón que quedó en su lugar', async () => {
    const { rerender } = render(tabla([a, b, c]))
    await userEvent.click(screen.getByText('menú de Botella'))
    rerender(tabla([a, c]))
    expect(screen.queryByText(/^Borrar /)).not.toBeInTheDocument()
  })

  it('lo tecleado en una celda o en un encabezado no se borra al repintar', () => {
    const { rerender } = render(tabla([a, b]))
    fireEvent.change(screen.getByLabelText('nota de Botella'), { target: { value: 'cuidado' } })
    fireEvent.change(screen.getByLabelText('nota de encabezado'), { target: { value: 'bo' } })
    rerender(tabla([a, b]))
    expect(screen.getByLabelText('nota de Botella')).toHaveValue('cuidado')
    expect(screen.getByLabelText('nota de encabezado')).toHaveValue('bo')
  })

  it('dos renglones con el mismo id se pintan los dos, sin llaves repetidas', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(tabla([a, { ...a, name: 'Aceite otra vez' }]))
    expect(screen.getByText('Aceite')).toBeInTheDocument()
    expect(screen.getByText('Aceite otra vez')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })
})
