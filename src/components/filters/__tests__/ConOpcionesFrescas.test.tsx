import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConOpcionesFrescas } from '../ConOpcionesFrescas'

describe('ConOpcionesFrescas (filtro «Aparato» de Pagos)', () => {
  it('no deja aplicar hasta que llegan las opciones frescas, y le pasa al hijo lo que inyecta la píldora', async () => {
    let terminar!: () => void
    const refrescar = vi.fn(() => new Promise<void>(resolve => (terminar = resolve)))
    const onClose = vi.fn()
    render(
      <ConOpcionesFrescas refrescar={refrescar} onClose={onClose}>
        <Hijo />
      </ConOpcionesFrescas>,
    )
    expect(refrescar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull()
    await act(async () => terminar())
    screen.getByRole('button', { name: 'Aplicar' }).click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('si la lectura falla, enseña el selector con lo que ya había', async () => {
    render(
      <ConOpcionesFrescas refrescar={() => Promise.reject(new Error('sin red'))}>
        <Hijo />
      </ConOpcionesFrescas>,
    )
    expect(await screen.findByRole('button', { name: 'Aplicar' })).toBeTruthy()
  })
})

function Hijo({ onClose }: { onClose?: () => void }) {
  return (
    <button type="button" onClick={onClose}>
      Aplicar
    </button>
  )
}
