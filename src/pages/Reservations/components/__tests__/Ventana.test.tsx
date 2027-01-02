// Al cerrar una ventana, el foco regresa a quien la abrió: con el teclado, el siguiente Tab sigue desde ahí y no desde el principio de la página.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { Ventana } from '../Ventana'

/** Como Chrome: lo que se apaga pierde el foco en cuanto algo mide la página, y Radix la mide al abrir. */
function SinFocoEnLoApagado() {
  useLayoutEffect(() => {
    if (!document.activeElement?.matches(':disabled')) return
    // jsdom no deja soltar el foco de algo apagado: se le pasa a otro, que se quita.
    const otro = document.body.appendChild(document.createElement('button'))
    otro.focus()
    otro.remove()
  })
  return null
}

type Como = 'esta' | 'apagado' | 'seFue'
let boton: (como: Como) => void
/** `alAceptar`: cómo queda la página al confirmar. Las ventanas de dinero se desmontan al cerrar, y una puede abrir la otra. */
function Pagina({ titulo = 'Folio', seccion = 'Dinero', alAceptar = 'esta' }: { titulo?: string; seccion?: string; alAceptar?: Como }) {
  const [cual, setCual] = useState<string | null>(null)
  const [como, setComo] = useState<Como>('esta')
  boton = setComo
  const ventana = (nombre: string, children?: ReactNode) => (
    <Ventana
      key={nombre}
      tour={nombre}
      abierta
      onCerrar={() => setCual(null)}
      titulo={nombre}
      descripcion="Qué pasa"
      boton="Aceptar"
      esperando="Guardando"
      ocupado={false}
      onAceptar={() => {
        setComo(alAceptar)
        setCual(null)
      }}
    >
      {children}
    </Ventana>
  )
  return (
    <>
      <button>Menú del panel</button>
      {titulo && <h1>{titulo}</h1>}
      <section>
        {seccion && <h2>{seccion}</h2>}
        {como !== 'seFue' && (
          <>
            {/* Al abrir se relee el encargo: se apaga en ese momento. */}
            <button disabled={como === 'apagado' || cual !== null} onClick={() => setCual('Abono')}>
              Anotar abono
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger disabled={como === 'apagado'}>Más</DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => setCual('Cancelar')}>Cancelar encargo</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </section>
      <SinFocoEnLoApagado />
      {cual === 'Abono' && ventana('Abono')}
      {cual === 'Cancelar' && ventana('Cancelar', <button onClick={() => setCual('Devolver')}>Devolver</button>)}
      {cual === 'Devolver' && ventana('Devolver', <button onClick={() => setCual('Cancelar')}>Volver a cancelar</button>)}
    </>
  )
}
const persona = userEvent.setup()
const abrir = async (nombre = 'Anotar abono') => {
  screen.getByRole('button', { name: nombre }).focus()
  await persona.keyboard('{Enter}')
}
const cerrada = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
const tieneElFoco = (quien: HTMLElement) => waitFor(() => expect(quien).toHaveFocus())

describe('Ventana · al cerrar, el foco regresa a quien la abrió', () => {
  it.each(['{Escape}', '{Tab}{Enter}'])('con %s, al botón', async teclas => {
    render(<Pagina />)
    await abrir()
    expect(screen.getByRole('alertdialog')).toContainElement(document.activeElement as HTMLElement)
    await persona.keyboard(teclas)
    await cerrada()
    await tieneElFoco(screen.getByRole('button', { name: 'Anotar abono' }))
  })

  it('desde un menú, a su botón: el renglón que se tocó ya no está', async () => {
    render(<Pagina />)
    await abrir('Más')
    await persona.keyboard('{Enter}')
    await persona.keyboard('{Escape}')
    await cerrada()
    await tieneElFoco(screen.getByRole('button', { name: 'Más' }))
  })

  it('si una abrió la otra, a quien abrió la primera', async () => {
    render(<Pagina />)
    await abrir('Más')
    await persona.keyboard('{Enter}')
    await abrir('Devolver')
    await screen.findByRole('alertdialog', { name: 'Devolver' })
    await abrir('Volver a cancelar')
    await screen.findByRole('alertdialog', { name: 'Cancelar' })
    await persona.keyboard('{Escape}')
    await cerrada()
    await tieneElFoco(screen.getByRole('button', { name: 'Más' }))
  })

  it('si el botón ya no está, al encabezado de su sección; sin él, al de la página', async () => {
    const { unmount } = render(<Pagina alAceptar="seFue" />)
    await abrir()
    await persona.keyboard('{Tab}{Enter}')
    await cerrada()
    await tieneElFoco(screen.getByRole('heading', { name: 'Dinero' }))
    unmount()

    render(<Pagina alAceptar="seFue" seccion="" />)
    await abrir()
    await persona.keyboard('{Tab}{Enter}')
    await cerrada()
    await tieneElFoco(screen.getByRole('heading', { name: 'Folio' }))
  })

  it('sin botón ni encabezado, se queda como siempre', async () => {
    render(<Pagina alAceptar="seFue" seccion="" titulo="" />)
    await abrir()
    await persona.keyboard('{Tab}{Enter}')
    await cerrada()
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(document.body).toHaveFocus()
  })

  it('si está apagado mientras se relee lo guardado, espera en el encabezado y vuelve cuando se prende', async () => {
    render(<Pagina alAceptar="apagado" />)
    await abrir()
    await persona.keyboard('{Tab}{Enter}')
    await cerrada()
    await tieneElFoco(screen.getByRole('heading', { name: 'Dinero' }))
    act(() => boton('esta'))
    await tieneElFoco(screen.getByRole('button', { name: 'Anotar abono' }))
  })

  it('si mientras tanto la persona se fue a otro lado, ya no la mueve', async () => {
    render(<Pagina alAceptar="apagado" />)
    await abrir()
    await persona.keyboard('{Tab}{Enter}')
    await cerrada()
    await tieneElFoco(screen.getByRole('heading', { name: 'Dinero' }))
    screen.getByRole('button', { name: 'Menú del panel' }).focus()
    act(() => boton('esta'))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(screen.getByRole('button', { name: 'Menú del panel' })).toHaveFocus()
  })
})
