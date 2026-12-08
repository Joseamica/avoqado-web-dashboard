import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Input } from '../input'

// hz:77bc0e80:D47. En un `<input type="number">` Chrome (en inglés y en español de México) se come la coma en silencio: teclear o
// pegar «1,5» deja 15 y «12,50» deja 1250. El campo sigue siendo el del navegador (valida y guarda como siempre); lo único nuevo
// es que avisa cuando la coma no entró y que lee lo pegado antes de que el navegador le quite la coma.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string, o?: { text?: string }) => (o?.text ? `${k}:${o.text}` : k) }) }))
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const montar = (props: React.ComponentProps<'input'> = {}) => {
  const alCambiar = vi.fn()
  render(<Input type="number" aria-label="campo" onChange={e => alCambiar(e.target.value)} {...props} />)
  const campo = screen.getByLabelText('campo') as HTMLInputElement
  const pegar = (texto: string) => fireEvent.paste(campo, { clipboardData: { getData: () => texto } })
  // Lo que hace Chrome al teclear: `beforeinput` siempre; `input` sólo si el carácter entró.
  const teclear = (dato: string, entro: boolean) =>
    act(() => {
      campo.dispatchEvent(new InputEvent('beforeinput', { data: dato, bubbles: true }))
      if (entro) campo.dispatchEvent(new InputEvent('input', { data: dato, bubbles: true }))
      vi.advanceTimersByTime(1)
    })
  return { campo, pegar, teclear, alCambiar }
}

it('🔴 la coma que Chrome no dejó entrar se avisa junto al campo, y el aviso se quita solo', () => {
  const { teclear } = montar()
  teclear('1', true)
  expect(screen.queryByRole('alert')).toBeNull()
  teclear(',', false)
  expect(screen.getByRole('alert')).toHaveTextContent('numberInput.commaNotTyped')
  teclear('5', true) // sigue a la vista: quien teclea mirando el teclado lo ve al levantar la vista
  expect(screen.getByRole('alert')).toBeInTheDocument()
  act(() => void vi.advanceTimersByTime(8000))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('si el navegador sí acepta la coma (Chrome en español de España), no hay aviso', () => {
  const { teclear } = montar()
  teclear(',', true)
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each([
  ['12,50', '12.50'],
  ['1,5', '1.5'],
  ['$1,250.50', '1250.50'],
  ['-2,5', '-2.5'],
])('🔴 pegar «%s» deja %s (antes Chrome le quitaba la coma)', (pegado, esperado) => {
  const { campo, pegar, alCambiar } = montar()
  expect(pegar(pegado)).toBe(false) // el pegado del navegador no corre
  expect(campo.value).toBe(esperado)
  expect(alCambiar).toHaveBeenLastCalledWith(esperado) // el formulario se entera, como si se hubiera tecleado
  expect(screen.queryByRole('alert')).toBeNull()
})

it.each(['1,500', '12.50\t2', '1.250,50', 'abc'])('🔴 pegar «%s» no pega nada y lo dice: no se adivina', pegado => {
  const { campo, pegar, alCambiar } = montar({ defaultValue: '7' })
  expect(pegar(pegado)).toBe(false)
  expect(campo.value).toBe('7')
  expect(alCambiar).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toBe(`numberInput.notPasted:${pegado.trim()}`)
})

it.each(['12.5', ' 1500\n', '-3', '1e3'])('un número llano («%s») lo pega el navegador, como siempre', pegado => {
  const { pegar } = montar()
  expect(pegar(pegado)).toBe(true)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('un campo de sólo lectura no recibe lo pegado, y el `onPaste` de quien usa el campo sigue mandando', () => {
  const { campo, pegar } = montar({ readOnly: true, defaultValue: '7' })
  pegar('12,50')
  expect(campo.value).toBe('7')
  cleanup()
  const propio = vi.fn((e: React.ClipboardEvent) => e.preventDefault())
  const otro = montar({ onPaste: propio })
  otro.pegar('12,50')
  expect(propio).toHaveBeenCalled()
  expect(otro.campo.value).toBe('')
})

it('los campos que no son de número no cambian', () => {
  render(<Input aria-label="texto" defaultValue="" />)
  const campo = screen.getByLabelText('texto')
  expect(fireEvent.paste(campo, { clipboardData: { getData: () => '1,500' } })).toBe(true)
  act(() => {
    campo.dispatchEvent(new InputEvent('beforeinput', { data: ',', bubbles: true }))
    vi.advanceTimersByTime(1)
  })
  expect(screen.queryByRole('alert')).toBeNull()
})
