import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { TimePicker } from '@/components/ui/time-picker'

// El diálogo de Radix cancela (`preventDefault`) el dedo y la rueda de lo que se dibuja fuera de él: la lista no se deslizaba.
describe('TimePicker dentro de un diálogo', () => {
  it.each([false, true])('deja deslizar la lista con el dedo y con la rueda (allowManualInput=%s)', allowManualInput => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Cita</DialogTitle>
          <DialogDescription>Cita</DialogDescription>
          <TimePicker id="hora" value="09:00" allowManualInput={allowManualInput} />
        </DialogContent>
      </Dialog>,
    )
    const campo = document.getElementById('hora')!
    if (allowManualInput) fireEvent.keyDown(campo, { key: 'ArrowDown' })
    else fireEvent.click(campo)

    const opcion = screen.getByRole('button', { name: '10:30' })
    fireEvent.touchStart(opcion, { changedTouches: [{ clientX: 50, clientY: 200 }] })
    // `fireEvent` devuelve false si alguien canceló el evento.
    expect(fireEvent.touchMove(opcion, { changedTouches: [{ clientX: 50, clientY: 100 }] })).toBe(true)
    expect(fireEvent.wheel(opcion, { deltaY: 100 })).toBe(true)
  })
})
