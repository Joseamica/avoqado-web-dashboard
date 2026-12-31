import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Ventana } from '@/pages/Reservations/components/Ventana'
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

describe('una ventana con campos y el teclado del teléfono abierto', () => {
  const pantalla = (height: number, offsetTop = 0, scale = 1) => Object.assign(new EventTarget(), { height, offsetTop, scale })
  const pintar = (conCampos: boolean) => {
    render(
      <Ventana
        tour="x"
        abierta
        conCampos={conCampos}
        onCerrar={() => undefined}
        titulo="Anotar"
        descripcion="Importe"
        boton="Guardar"
        esperando="…"
        ocupado={false}
        aviso={<p>Aviso</p>}
        onAceptar={() => undefined}
      >
        <input aria-label="Importe" />
      </Ventana>,
    )
    return screen.getByRole('alertdialog')
  }
  afterEach(() => vi.unstubAllGlobals())

  it('se centra en lo que se ve y no pasa de ahí; al cerrar el teclado, vuelve', () => {
    const seVe = pantalla(400, 60)
    vi.stubGlobal('visualViewport', seVe)
    const ventana = pintar(true)
    expect(ventana).toHaveStyle({ top: '260px', maxHeight: '384px' })
    act(() => void Object.assign(seVe, { height: 667, offsetTop: 0 }).dispatchEvent(new Event('resize')))
    expect(ventana).toHaveStyle({ top: '333.5px', maxHeight: '651px' })
  })
  it('lo que se recorre es el campo: el aviso y los botones quedan fuera', () => {
    pintar(true)
    const cuerpo = screen.getByLabelText('Importe').parentElement!
    expect(cuerpo).toHaveClass('overflow-y-auto')
    expect(cuerpo).not.toContainElement(screen.getByText('Aviso'))
    expect(cuerpo).not.toContainElement(screen.getByRole('button', { name: 'Guardar' }))
  })
  it.each([
    ['con la pantalla ampliada con los dedos no se encoge', pantalla(200, 0, 2), true],
    ['las demás ventanas no se tocan', pantalla(400), false],
  ])('%s', (_, seVe, conCampos) => {
    vi.stubGlobal('visualViewport', seVe)
    expect(pintar(conCampos)).not.toHaveAttribute('style', expect.stringContaining('max-height'))
  })
})
