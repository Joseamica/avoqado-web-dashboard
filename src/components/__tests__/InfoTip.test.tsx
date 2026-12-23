import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'

// hz:fb02e3e1:D3: en tableta o teléfono no hay cursor; tocar la «i» es la única forma de leer la explicación.
describe('la «i» junto al título', () => {
  it('se abre al tocarla y sigue abierta si se vuelve a tocar', async () => {
    render(<PageTitleWithInfo title="Resumen de ventas" tooltip="Lo que vendiste en el periodo" />)
    const info = screen.getByRole('button', { name: 'Lo que vendiste en el periodo' })
    expect(screen.queryByRole('tooltip')).toBeNull()

    fireEvent.click(info)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Lo que vendiste en el periodo')

    fireEvent.click(info)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })

  it('se cierra con Escape', async () => {
    render(<PageTitleWithInfo title="Clientes" tooltip="Quién te compra" />)
    fireEvent.click(screen.getByRole('button', { name: 'Quién te compra' }))
    await screen.findByRole('tooltip')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('no envía el formulario donde vive', () => {
    const enviar = vi.fn(e => e.preventDefault())
    render(
      <form onSubmit={enviar}>
        <PageTitleWithInfo title="Descuentos" tooltip="Ayuda" />
      </form>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Ayuda' }))
    expect(enviar).not.toHaveBeenCalled()
  })

  it('sin explicación no hay «i»', () => {
    render(<PageTitleWithInfo title="Clientes" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
