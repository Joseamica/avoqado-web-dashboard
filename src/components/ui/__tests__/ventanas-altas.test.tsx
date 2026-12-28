import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '../alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../sheet'

// hz:fefe1a4f:D6 — en un teléfono chico, una ventana más alta que la pantalla dejaba el botón de guardar fuera y no se podía bajar.
const dialogo = (className?: string) => {
  render(
    <Dialog open>
      <DialogContent className={className}>
        <DialogTitle>Nuevo cliente</DialogTitle>
        <DialogDescription>Datos</DialogDescription>
      </DialogContent>
    </Dialog>,
  )
  return screen.getByRole('dialog')
}

describe('ventanas más altas que la pantalla', () => {
  it('Dialog: nunca pasa del alto de la pantalla y se recorre adentro', () => {
    expect(dialogo()).toHaveClass('max-h-[calc(100dvh-2rem)]', 'overflow-y-auto')
  })

  it('AlertDialog: igual', () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Eliminar</AlertDialogTitle>
          <AlertDialogDescription>¿Seguro?</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>,
    )
    expect(screen.getByRole('alertdialog')).toHaveClass('max-h-[calc(100dvh-2rem)]', 'overflow-y-auto')
  })

  it.each(['right', 'left', 'top', 'bottom'] as const)('Sheet (%s): se recorre', side => {
    render(
      <Sheet open>
        <SheetContent side={side}>
          <SheetTitle>Detalle</SheetTitle>
          <SheetDescription>Datos</SheetDescription>
        </SheetContent>
      </Sheet>,
    )
    expect(screen.getByRole('dialog')).toHaveClass('overflow-y-auto')
  })

  it('la ventana que trae su propio alto lo conserva', () => {
    const ventana = dialogo('max-h-[85vh]')
    expect(ventana).toHaveClass('max-h-[85vh]', 'overflow-y-auto')
    expect(ventana).not.toHaveClass('max-h-[calc(100dvh-2rem)]')
  })

  it('con overflow-x-hidden (p-0) se sigue recorriendo hacia abajo', () => {
    expect(dialogo('p-0 overflow-x-hidden')).toHaveClass('overflow-y-auto', 'overflow-x-hidden')
  })
})
