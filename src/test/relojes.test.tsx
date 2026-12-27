import { cleanup, render } from '@testing-library/react'
import * as Toast from '@radix-ui/react-toast'
import { expect, it, vi } from 'vitest'
import { apagarRelojes } from './setup'

it('el aviso de Radix sigue contando después de desmontarse; al terminar el archivo se apaga', async () => {
  const suena = vi.spyOn(document, 'activeElement', 'get') // lo primero que lee al sonar: sin jsdom es «document is not defined»
  const pintarYQuitar = () => {
    render(
      <Toast.Provider duration={30}>
        <Toast.Root defaultOpen />
        <Toast.Viewport />
      </Toast.Provider>,
    )
    cleanup()
    suena.mockClear()
  }
  const espera = () => new Promise(listo => setTimeout(listo, 80))

  pintarYQuitar()
  await espera()
  expect(suena).toHaveBeenCalled() // si un día Radix lo apaga solo, esto falla y `apagarRelojes` sobra

  pintarYQuitar()
  apagarRelojes()
  await espera()
  expect(suena).not.toHaveBeenCalled()
})
