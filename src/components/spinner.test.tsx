import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LoadingScreen, LoadingScreenProvider, Spinner } from './spinner'

describe('Avoqado loading components', () => {
  it('renders the branded tail-first loader with its loading message', () => {
    const { container } = render(<LoadingScreen message="Cargando dashboard" />)

    expect(screen.getByRole('status')).toHaveTextContent('Cargando dashboard')
    expect(container.querySelector('svg.avoqado-loader')).toBeInTheDocument()
    expect(container.querySelector('.avoqado-loader__growth-path')).toHaveAttribute(
      'd',
      expect.stringContaining('M 595 641'),
    )
  })

  it('sólo una carga ofrece volver a cargar; mientras se guarda algo, no', () => {
    const { container, rerender } = render(<LoadingScreen message="Cargando" reloadable />)
    // El aviso vive en `index.html` y se enciende con este atributo.
    expect(readFileSync('index.html', 'utf8')).toContain('.loading-screen[data-reloadable]')
    expect(container.querySelector('.loading-screen[data-reloadable]')).toBeInTheDocument()
    rerender(<LoadingScreen message="Creando tu negocio" />)
    expect(container.querySelector('[data-reloadable]')).not.toBeInTheDocument()
  })

  it('generates a unique SVG mask for every loader instance', () => {
    const { container } = render(
      <>
        <Spinner>Uno</Spinner>
        <Spinner>Dos</Spinner>
      </>,
    )

    const maskIds = [...container.querySelectorAll('mask')].map((mask) => mask.id)

    expect(maskIds).toHaveLength(2)
    expect(new Set(maskIds).size).toBe(2)
  })

  it('renders one persistent screen loader when several loading states overlap', () => {
    const { container, rerender } = render(
      <LoadingScreenProvider>
        <LoadingScreen message="Verificando sesión" />
        <LoadingScreen message="Cargando sucursal" />
      </LoadingScreenProvider>,
    )

    expect(container.querySelectorAll('.loading-screen')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando sucursal')

    rerender(
      <LoadingScreenProvider>
        <LoadingScreen message="Verificando sesión" />
      </LoadingScreenProvider>,
    )

    expect(container.querySelectorAll('.loading-screen')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Verificando sesión')
  })
})
