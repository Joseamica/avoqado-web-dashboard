// hz:dffff673:D9 · con un guardado del que no se sabe, la página se queda en pausa: nada de lo de abajo se entera de un clic, una tecla ni del foco.
import * as Dialogo from '@radix-ui/react-dialog'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PausaAlGuardar } from '../PausaAlGuardar'

const m = vi.hoisted(() => ({ pausa: false, avisa: new Set<() => void>() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/api', () => ({
  getConnectionStatus: () => ({ pausa: m.pausa }),
  subscribeToConnection: (fn: () => void) => (m.avisa.add(fn), () => m.avisa.delete(fn)),
}))
const poner = (pausa: boolean) =>
  act(() => {
    m.pausa = pausa
    m.avisa.forEach(fn => fn())
  })
const pausa = () => document.querySelector('dialog')

// jsdom no trae `showModal`: lo que importa aquí es que mueve el foco, como el navegador.
let antes: Element | null
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  m.pausa = false
  HTMLDialogElement.prototype.showModal = function () {
    antes = document.activeElement
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    ;(antes as HTMLElement | null)?.focus()
  }
})
afterEach(() => vi.useRealTimers())

const alSalir = vi.fn()
const alEntrar = vi.fn()
const alCerrar = vi.fn()
const atajo = vi.fn()
const Pantalla = () => (
  <>
    <PausaAlGuardar />
    <Dialogo.Root open onOpenChange={alCerrar}>
      <Dialogo.Portal>
        <Dialogo.Content>
          <Dialogo.Title>Editar precio</Dialogo.Title>
          <input aria-label="precio" onBlur={alSalir} onFocus={alEntrar} />
        </Dialogo.Content>
      </Dialogo.Portal>
    </Dialogo.Root>
  </>
)

describe('la página en pausa', () => {
  it('sin nada por averiguar no hay nada', () => {
    render(<Pantalla />)
    expect(pausa()).toBeNull()
  })

  it('🔴 a media captura: el campo no se entera de que perdió el foco (hay precios que se guardan al salir) y lo recupera igual', async () => {
    render(<Pantalla />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const campo = screen.getByLabelText<HTMLInputElement>('precio')
    await user.type(campo, '1')
    vi.clearAllMocks()
    poner(true)
    expect(document.activeElement).toBe(pausa())
    poner(false)
    expect([pausa(), document.activeElement]).toEqual([null, campo])
    expect([alSalir.mock.calls.length, alEntrar.mock.calls.length]).toEqual([0, 0])
    await user.keyboard('5')
    expect(campo).toHaveValue('15')
  })

  it('🔴 ni un clic ni Escape cierran la ventana de abajo, ni entran los atajos del panel', () => {
    document.addEventListener('keydown', atajo)
    render(<Pantalla />)
    act(() => void vi.advanceTimersByTime(10)) // Radix empieza a oír los clics de fuera un instante después de abrir
    poner(true)
    vi.clearAllMocks()
    fireEvent.pointerDown(pausa()!)
    fireEvent.mouseDown(pausa()!)
    fireEvent.click(pausa()!)
    expect(fireEvent.keyDown(pausa()!, { key: 'Escape' })).toBe(false) // el navegador tampoco la cierra
    fireEvent.keyDown(pausa()!, { key: 'k', metaKey: true })
    expect([alCerrar.mock.calls.length, atajo.mock.calls.length]).toEqual([0, 0])
    document.removeEventListener('keydown', atajo)
  })

  it('🔴 un navegador sin `showModal` (Safari de antes de 2022): sigue como hoy, sin tronar ni quedarse sordo', () => {
    delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal
    document.addEventListener('keydown', atajo)
    render(<Pantalla />)
    poner(true)
    atajo.mockClear()
    fireEvent.keyDown(screen.getByLabelText('precio'), { key: 'k', metaKey: true })
    expect(atajo).toHaveBeenCalledTimes(1)
    poner(false)
    document.removeEventListener('keydown', atajo)
  })

  it('si se resuelve en un momento no se ve nada; a los 2 s dice qué pasa, y no invita a recargar', () => {
    render(<Pantalla />)
    poner(true)
    act(() => void vi.advanceTimersByTime(1900))
    expect(screen.queryByText('guardado.pausa')).toBeNull()
    act(() => void vi.advanceTimersByTime(200))
    for (const texto of ['pausa', 'pausaPorque']) expect(screen.getByText(`guardado.${texto}`)).toBeVisible()
    // Recargar cortaría a la mitad lo que manda varias peticiones y borraría lo escrito en las demás ventanas.
    expect(pausa()!.querySelector('button')).toBeNull()
    expect(document.activeElement).toBe(pausa())
    poner(false)
    poner(true)
    expect(screen.queryByText('guardado.pausa')).toBeNull()
  })
})
