/**
 * hz:0adff0ce:D3: FullScreenModal cubre toda la pantalla. Un toque «afuera» sólo puede venir de un recuadro de adentro que se está
 * cerrando (o de un aviso encima): cerrarla ahí borraba lo escrito. La X y Escape la siguen cerrando.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { FullScreenModal } from '../full-screen-modal'

it('un toque fuera de su contenido no la cierra; Escape y la X sí', async () => {
  const onClose = vi.fn()
  render(
    <FullScreenModal open onClose={onClose} title="Crear cita">
      <p>contenido</p>
    </FullScreenModal>,
  )
  await act(() => new Promise(r => setTimeout(r, 10))) // Radix escucha «afuera» un instante después de abrir
  fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 })
  fireEvent.pointerDown(document.body, { pointerType: 'touch', button: 0 })
  fireEvent.click(document.body)
  expect(onClose).not.toHaveBeenCalled()
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(onClose).toHaveBeenCalledTimes(2)
})
