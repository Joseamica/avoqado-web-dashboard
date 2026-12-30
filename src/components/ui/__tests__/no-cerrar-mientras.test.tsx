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

it('por más que tarde sigue sin cerrarse y no ofrece otra salida; en cuanto contesta, se cierra', () => {
  vi.useFakeTimers()
  try {
    render(<Pantalla cual="Dialog" />)
    const botones = screen.getAllByRole('button').length
    act(() => guardar(true))
    act(() => vi.advanceTimersByTime(10 * 60_000))
    // Soltarla dejaría que la respuesta toque lo siguiente; recargar cortaría a la mitad lo que manda varias peticiones.
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(botones)
    escape()
    expect(cerrar()).toBeDisabled()
    act(() => guardar(false))
    expect(cerrar()).toBeEnabled()
  } finally {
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

/** Lo que el navegador deja tocar: jsdom no aplica `inert`, sólo se puede leer. */
const quieto = (e: Element | null) => !!e?.closest('[inert]')

describe.each(Object.keys(VENTANAS))('%s: mientras guarda, nada de adentro se puede cambiar (hz:3558a552:D2)', cual => {
  it('el campo queda quieto al empezar y vuelve a responder si falla, con lo escrito', () => {
    render(<Pantalla cual={cual} />)
    fireEvent.change(campo()!, { target: { value: 'lo escrito' } })
    expect(quieto(campo())).toBe(false)
    act(() => guardar(true))
    expect(quieto(campo())).toBe(true)
    act(() => guardar(false))
    expect(quieto(campo())).toBe(false)
    expect(campo()).toHaveValue('lo escrito')
  })

  it('el foco no se escapa de la ventana, y si falla regresa al campo', async () => {
    render(<Pantalla cual={cual} />)
    act(() => campo()!.focus())
    act(() => guardar(true))
    expect(document.activeElement).toBe(screen.getByRole(cual === 'AlertDialog' ? 'alertdialog' : 'dialog'))
    await act(async () => guardar(false))
    expect(campo()).toHaveFocus()
  })
})

it('si el guardado espera la red, la ventana se puede cerrar pero lo escrito ya no cambia', async () => {
  function EnPausa() {
    const [abierta, setAbierta] = useState(true)
    const [guarda, setGuarda] = useState(false)
    guardar = setGuarda
    return (
      <FullScreenModal open={abierta} onClose={() => setAbierta(false)} title="v" actions={<button>Guardar</button>}>
        <NoCerrarMientras guarda={guarda} sePuedeSalir />
        <input aria-label="nombre" />
      </FullScreenModal>
    )
  }
  render(<EnPausa />)
  act(() => guardar(true))
  expect(quieto(campo())).toBe(true)
  expect(quieto(screen.getByRole('button', { name: 'Guardar' }))).toBe(true)
  expect(quieto(cerrar())).toBe(false)
  expect(cerrar()).toBeEnabled()
  fireEvent.click(cerrar())
  await waitFor(() => expect(campo()).toBeNull())
})

it('con dos guardados a la vez, la ventana responde hasta que terminan los dos; lo que ya venía quieto no se toca', () => {
  const Dos = ({ a, b }: { a: boolean; b: boolean }) => (
    <Dialog open>
      <DialogContent>
        <DialogTitle>v</DialogTitle>
        <NoCerrarMientras guarda={a} />
        <NoCerrarMientras guarda={b} />
        <input aria-label="nombre" />
        <div {...{ inert: '' }} data-testid="suyo" />
      </DialogContent>
    </Dialog>
  )
  const { rerender } = render(<Dos a={false} b={false} />)
  rerender(<Dos a b />)
  rerender(<Dos a={false} b />)
  expect(quieto(campo())).toBe(true)
  rerender(<Dos a={false} b={false} />)
  expect(quieto(campo())).toBe(false)
  expect(screen.getByTestId('suyo')).toHaveAttribute('inert')
})

it('lo que ya se estaba guardando al abrirla no deja quietos sus campos', () => {
  render(VENTANAS.Dialog({ abierta: true, cambiar: () => {}, guarda: true }))
  expect(quieto(campo())).toBe(false)
})

describe('lo que cambia adentro mientras guarda (Codex r1 de hz:3558a552:D2)', () => {
  const Ventana = ({
    guarda,
    vista = 'a',
    aviso = false,
    alAbrir,
  }: {
    guarda: boolean
    vista?: string
    aviso?: boolean
    alAbrir?: boolean
  }) => (
    <Dialog open>
      <DialogContent>
        <DialogTitle>v</DialogTitle>
        <NoCerrarMientras guarda={guarda} tambienAlAbrir={alAbrir} />
        <form>
          {aviso && (
            <p role="status">
              Sin conexión <button type="button">Reintentar</button>
            </p>
          )}
          <div key={vista}>
            <input aria-label="nombre" />
          </div>
          <button disabled={guarda}>Guardar</button>
        </form>
      </DialogContent>
    </Dialog>
  )

  it('al girar la tableta aparece otra vista: también queda quieta, y se suelta al terminar', async () => {
    const { rerender } = render(<Ventana guarda={false} aviso />)
    rerender(<Ventana guarda aviso />)
    rerender(<Ventana guarda aviso vista="b" />)
    await waitFor(() => expect(quieto(campo())).toBe(true))
    rerender(<Ventana guarda={false} aviso vista="b" />)
    expect(document.querySelector('[inert], [data-quieto]')).toBeNull()
  })

  it('el aviso que sale mientras guarda lo sigue leyendo un lector de pantalla; sus botones y los campos, quietos', async () => {
    const { rerender } = render(<Ventana guarda={false} />)
    rerender(<Ventana guarda />)
    rerender(<Ventana guarda aviso />)
    await waitFor(() => expect(quieto(screen.getByRole('status'))).toBe(false))
    expect(quieto(screen.getByText('Reintentar'))).toBe(true)
    expect(quieto(campo())).toBe(true)
  })

  it('con el foco en «Guardar», que se apaga solo, Tab no sale de la ventana; si falla, el foco regresa al botón', async () => {
    const { rerender } = render(<Ventana guarda={false} />)
    act(() => screen.getByText('Guardar').focus())
    rerender(<Ventana guarda />)
    act(() => (document.activeElement as HTMLElement).blur()) // el navegador lo suelta; jsdom no siempre
    expect(document.body).toHaveFocus()
    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(false)
    expect(screen.getByRole('dialog')).toHaveFocus()
    await act(async () => rerender(<Ventana guarda={false} />))
    expect(screen.getByText('Guardar')).toHaveFocus()
  })

  it('una lista que se recorre se abre: quieto cada renglón, no la lista', () => {
    const Lista = ({ guarda }: { guarda: boolean }) => (
      <Dialog open>
        <DialogContent>
          <DialogTitle>v</DialogTitle>
          <NoCerrarMientras guarda={guarda} />
          <div className="max-h-[50vh] overflow-y-auto" data-testid="lista">
            <button>Uno</button>
          </div>
        </DialogContent>
      </Dialog>
    )
    const { rerender } = render(<Lista guarda={false} />)
    rerender(<Lista guarda />)
    expect(quieto(screen.getByTestId('lista'))).toBe(false)
    expect(quieto(screen.getByText('Uno'))).toBe(true)
  })

  it('con el foco en la página de atrás (reabierta desde un menú), Tab lo regresa a la ventana', () => {
    render(
      <div aria-hidden="true">
        <button>Fila 2</button>
      </div>,
    )
    const { rerender } = render(<Ventana guarda={false} />)
    rerender(<Ventana guarda />)
    act(() => screen.getByText('Fila 2').focus())
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it('`tambienAlAbrir`: reabierta a medio guardar, sigue quieta', () => {
    render(<Ventana guarda alAbrir />)
    expect(quieto(campo())).toBe(true)
  })
})
