import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { TapTooltip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

// hz:fb02e3e1:D3: en tableta o teléfono no hay cursor; tocar la «i» es la única forma de leer la explicación.
describe('la «i» junto al título', () => {
  it('se abre al tocarla', async () => {
    render(<PageTitleWithInfo title="Resumen de ventas" tooltip="Lo que vendiste en el periodo" />)
    const info = screen.getByRole('button', { name: 'Lo que vendiste en el periodo' })
    expect(screen.queryByRole('tooltip')).toBeNull()

    fireEvent.click(info)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Lo que vendiste en el periodo')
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

  it('también abre si es sólo el dibujo de la «i», y corre lo que ya hacía al tocarla', async () => {
    const alTocar = vi.fn()
    render(
      <TooltipProvider>
        <TapTooltip>
          <TooltipTrigger asChild>
            <svg data-testid="i" onClick={alTocar} />
          </TooltipTrigger>
          <TooltipContent>Se puede sumar con otros descuentos</TooltipContent>
        </TapTooltip>
      </TooltipProvider>,
    )
    fireEvent.click(screen.getByTestId('i'))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Se puede sumar con otros descuentos')
    expect(alTocar).toHaveBeenCalledTimes(1)
  })

  it('un botón que hace algo no cambia: su acción corre y la explicación no se abre', () => {
    const enviar = vi.fn(e => e.preventDefault())
    render(
      <TooltipProvider>
        <form onSubmit={enviar}>
          <Tooltip>
            <TooltipTrigger type="submit">Guardar</TooltipTrigger>
            <TooltipContent>Guarda los cambios</TooltipContent>
          </Tooltip>
        </form>
      </TooltipProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
