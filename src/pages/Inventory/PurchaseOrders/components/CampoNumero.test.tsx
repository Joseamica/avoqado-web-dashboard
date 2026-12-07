import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CampoNumero } from './CampoNumero'

// D43 (hz:77bc0e80:D43): el campo de Compras lee «12,50» como 12.5 y no recorta lo que no puede leer.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
afterEach(cleanup)

function campo(valor?: number) {
  const onChange = vi.fn()
  render(<CampoNumero aria-label="precio" value={valor} onChange={onChange} />)
  return { input: screen.getByLabelText('precio') as HTMLInputElement, onChange }
}

it('🔴 pegar «12,50» guarda 12.5 (antes 12) y «1,5» guarda 1.5 (antes 1)', () => {
  const { input, onChange } = campo()
  fireEvent.change(input, { target: { value: '12,50' } })
  expect(onChange).toHaveBeenLastCalledWith(12.5)
  fireEvent.change(input, { target: { value: '1,5' } })
  expect(onChange).toHaveBeenLastCalledWith(1.5)
  fireEvent.change(input, { target: { value: '$1,250.50' } })
  expect(onChange).toHaveBeenLastCalledWith(1250.5)
})

it('🔴 lo que no se puede leer sin adivinar («1,500») llega como NaN y el campo lo dice al salir', () => {
  const { input, onChange } = campo()
  fireEvent.change(input, { target: { value: '1,500' } })
  expect(Number.isNaN(onChange.mock.lastCall![0])).toBe(true)
  expect(screen.queryByText('validation.unreadableNumber')).toBeNull() // no grita mientras escribe
  fireEvent.blur(input)
  expect(screen.getByText('validation.unreadableNumber')).toBeTruthy()
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(input.value).toBe('1,500') // lo escrito se queda para corregirlo
})

it('vacío es 0, y un valor de afuera (16) se pinta', () => {
  const { input, onChange } = campo(16)
  expect(input.value).toBe('16')
  fireEvent.change(input, { target: { value: '' } })
  expect(onChange).toHaveBeenLastCalledWith(0)
})

it('🔴 en el «Tope de gasto diario» vacío es «Sin tope» (null), no 0', () => {
  const onChange = vi.fn()
  render(<CampoNumero aria-label="tope" vacioEsNulo value={1500} onChange={onChange} />)
  const input = screen.getByLabelText('tope') as HTMLInputElement
  fireEvent.change(input, { target: { value: '' } })
  expect(onChange).toHaveBeenLastCalledWith(null)
  fireEvent.change(input, { target: { value: '1,500.00' } })
  expect(onChange).toHaveBeenLastCalledWith(1500)
})
