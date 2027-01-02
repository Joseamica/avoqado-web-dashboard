import { fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { useState } from 'react'
import { initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import workOrders from '@/locales/es/workOrders.json'
import { DiaDePago } from './DiaDePago'

beforeEach(async () => {
  await i18next.use(initReactI18next).init({ lng: 'es', resources: { es: { workOrders } }, interpolation: { escapeValue: false } })
})

const campo = () => screen.getByLabelText<HTMLInputElement>('¿Qué día te lo paga?')
const poner = (value: string) => fireEvent.change(campo(), { target: { value } })
const dice = () => screen.queryByRole('alert')?.textContent ?? null
function montar(inicial = '', error?: string) {
  const alCambiar = vi.fn()
  function Con() {
    const [dia, setDia] = useState(inicial)
    return <DiaDePago valor={dia} onCambio={d => (alCambiar(d), setDia(d))} error={error} minimo="2027-01-10" />
  }
  render(<Con />)
  return alCambiar
}

it('sólo el día, de hoy en adelante; recién abierto no regaña', () => {
  const alCambiar = montar()
  expect(campo()).toHaveAttribute('type', 'date')
  expect(campo()).toHaveAttribute('min', '2027-01-10')
  expect(campo()).toBeValid()
  expect(dice()).toBeNull()
  poner('2027-01-10')
  expect(alCambiar).toHaveBeenLastCalledWith('2027-01-10')
  expect(dice()).toBeNull()
})

it('un día que ya pasó: lo dice junto al campo', () => {
  montar()
  poner('2027-01-09')
  expect(dice()).toBe('Ese día ya pasó. Escoge hoy o uno después.')
  expect(campo()).toBeInvalid()
  expect(campo()).toHaveAccessibleDescription('Ese día ya pasó. Escoge hoy o uno después.')
})

it('el año a medias (0202) no es «ya pasó»: falta terminar de escribirlo', () => {
  montar()
  poner('0202-01-12')
  expect(dice()).toBe('Escribe un día completo.')
  poner('2027-01-12')
  expect(dice()).toBeNull()
})

/** jsdom no lo arma: a medias o con un 31/02, el navegador da '' y sólo lo distingue de vacío en `validity`, a veces sin avisar con ningún cambio. */
const quedaAMedias = (badInput: boolean) =>
  Object.defineProperty(campo(), 'validity', { configurable: true, value: { badInput, rangeUnderflow: false } })
it.each([
  ['tras una tecla', () => fireEvent.keyUp(campo(), { key: '5' })],
  ['al salir del campo', () => fireEvent.blur(campo())],
])('a medias, %s: dice que está incompleto y no que falta', (_, pasa) => {
  montar('', 'Escoge qué día te lo paga.')
  expect(dice()).toBe('Escoge qué día te lo paga.')
  quedaAMedias(true)
  pasa()
  expect(dice()).toBe('Escribe un día completo.')
  quedaAMedias(false)
  poner('2027-01-12')
  expect(dice()).toBe('Escoge qué día te lo paga.') // eso ya lo quita su ventana
})
