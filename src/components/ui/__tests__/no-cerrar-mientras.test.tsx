import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle } from '../alert-dialog'
import { Dialog, DialogContent, DialogTitle } from '../dialog'
import { FullScreenModal } from '../full-screen-modal'
import { NoCerrarMientras } from '../no-cerrar-mientras'
import { Sheet, SheetContent, SheetTitle } from '../sheet'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => (k === 'common:close' ? 'Cerrar' : k) }) }))

/** La pantalla abre y cierra; el formulario (hijo de la ventana) guarda. */
function Formulario({ guarda }: { guarda: boolean }) {
  return (
    <>
      <NoCerrarMientras guarda={guarda} />
      <input aria-label="nombre" />
    </>
  )
}
type Props = { abierta: boolean; cambiar: (a: boolean) => void; guarda: boolean }
const VENTANAS: Record<string, (p: Props) => React.JSX.Element> = {
  Dialog: ({ abierta, cambiar, guarda }) => (
    <Dialog open={abierta} onOpenChange={cambiar}>
      <DialogContent>
        <DialogTitle>v</DialogTitle>
        <Formulario guarda={guarda} />
      </DialogContent>
    </Dialog>
  ),
  Sheet: ({ abierta, cambiar, guarda }) => (
    <Sheet open={abierta} onOpenChange={cambiar}>
      <SheetContent>
        <SheetTitle>v</SheetTitle>
        <Formulario guarda={guarda} />
      </SheetContent>
    </Sheet>
  ),
  FullScreenModal: ({ abierta, cambiar, guarda }) => (
    <FullScreenModal open={abierta} onClose={() => cambiar(false)} title="v">
      <Formulario guarda={guarda} />
    </FullScreenModal>
  ),
  AlertDialog: ({ abierta, cambiar, guarda }) => (
    <AlertDialog open={abierta} onOpenChange={cambiar}>
      <AlertDialogContent>
        <AlertDialogTitle>v</AlertDialogTitle>
        <Formulario guarda={guarda} />
        <AlertDialogCancel>Cerrar</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  ),
}

let guardar: (g: boolean) => void, cerrarDesdeLaPantalla: () => void
function Pantalla({ cual }: { cual: string }) {
  const [abierta, setAbierta] = useState(true)
  const [guarda, setGuarda] = useState(false)
  guardar = setGuarda
  cerrarDesdeLaPantalla = () => setAbierta(false)
  const Ventana = VENTANAS[cual]
  return <Ventana abierta={abierta} cambiar={setAbierta} guarda={guarda} />
}
const { act } = await import('react')
const campo = () => screen.queryByLabelText('nombre')
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
const cerrar = () => screen.getByRole('button', { name: 'Cerrar' })

describe.each(Object.keys(VENTANAS))('%s: mientras guarda, la persona no la cierra', cual => {
  it('ni con Escape, ni con su botón; lo escrito sigue ahí', () => {
    render(<Pantalla cual={cual} />)
    fireEvent.change(campo()!, { target: { value: 'lo escrito' } })
    act(() => guardar(true))
    escape()
    fireEvent.click(cerrar())
    expect(campo()).toHaveValue('lo escrito')
  })

  it('si el guardado falla, se puede volver a cerrar', async () => {
    render(<Pantalla cual={cual} />)
    act(() => guardar(true))
    escape()
    act(() => guardar(false))
    expect(cerrar()).toBeEnabled()
    escape()
    await waitFor(() => expect(campo()).toBeNull())
  })

  it('la pantalla sí la cierra al terminar, aunque siga guardando', async () => {
    render(<Pantalla cual={cual} />)
    act(() => guardar(true))
    act(() => cerrarDesdeLaPantalla())
    await waitFor(() => expect(campo()).toBeNull())
  })
})

it('la ✕ se ve apagada mientras guarda', () => {
  render(<Pantalla cual="Dialog" />)
  expect(cerrar()).toBeEnabled()
  act(() => guardar(true))
  expect(cerrar()).toBeDisabled()
})

it('un clic afuera tampoco la cierra', async () => {
  render(<Pantalla cual="Dialog" />)
  act(() => guardar(true))
  await new Promise(r => setTimeout(r, 0)) // Radix escucha el clic de afuera un turno después de abrir
  fireEvent.pointerDown(document.body)
  fireEvent.click(document.body)
  expect(campo()).not.toBeNull()
  act(() => guardar(false))
  fireEvent.pointerDown(document.body)
  fireEvent.click(document.body)
  await waitFor(() => expect(campo()).toBeNull())
})

it('una ventana encima no traba la de abajo, y fuera de una ventana no hace nada', async () => {
  const cambiar = vi.fn()
  render(
    <>
      <NoCerrarMientras guarda />
      <Dialog open onOpenChange={cambiar}>
        <DialogContent>
          <DialogTitle>abajo</DialogTitle>
          <Dialog open={false}>
            <DialogContent>
              <NoCerrarMientras guarda />
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>
    </>,
  )
  escape()
  expect(cambiar).toHaveBeenCalledWith(false)
})

it('nadie se queda encerrado: a los 20 s ofrece recargar la página, y sigue sin cerrarse', () => {
  vi.useFakeTimers()
  const reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  try {
    render(<Pantalla cual="Dialog" />)
    act(() => guardar(true))
    act(() => vi.advanceTimersByTime(19_900))
    expect(screen.queryByRole('status')).toBeNull()
    act(() => vi.advanceTimersByTime(200))
    expect(screen.getByRole('status')).toHaveTextContent('common:savingSlow')
    // Cerrarla dejaría que esa respuesta, cuando llegue, toque lo que la persona haga después.
    escape()
    expect(cerrar()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'common:reloadPage' }))
    expect(reload).toHaveBeenCalledTimes(1)
    // Si contesta, el aviso se va; el siguiente guardado empieza su cuenta desde cero.
    act(() => guardar(false))
    expect(screen.queryByRole('status')).toBeNull()
    expect(cerrar()).toBeEnabled()
    act(() => guardar(true))
    act(() => vi.advanceTimersByTime(19_900))
    expect(screen.queryByRole('status')).toBeNull()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('lo que ya se estaba guardando al abrirla es de otra cosa y no la encierra; lo suyo, sí', async () => {
  let guarda: (g: boolean) => void = () => {}
  function OtraCosa() {
    const [abierta, setAbierta] = useState(true)
    const [g, setG] = useState(true)
    guarda = setG
    return VENTANAS.Dialog({ abierta, cambiar: setAbierta, guarda: g })
  }
  render(<OtraCosa />)
  expect(cerrar()).toBeEnabled()
  act(() => guarda(false))
  act(() => guarda(true))
  expect(cerrar()).toBeDisabled()
  act(() => guarda(false))
  escape()
  await waitFor(() => expect(campo()).toBeNull())
})
