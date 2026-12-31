/**
 * hz:dffff673:D9, lo vio la prueba completa a 375 px: «Tu cambio no llegó» se queda hasta que la persona lo cierra, y en el celular salía encima de la ✕
 * y del «Guardar» de la ventana. Su propia ✕ sólo se veía al pasar el ratón: con el dedo no había cómo quitarlo.
 */
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'

import { toast } from '@/hooks/use-toast'
import { Toaster } from '../toaster'

const pintar = () => render(<Toaster />, { wrapper: MemoryRouter })
const zona = () => screen.getByRole('region').querySelector('ol')!
const cerrar = () => document.querySelector('[toast-close]')!
let aviso: ReturnType<typeof toast>
afterEach(() => act(() => aviso.dismiss()))

it('un aviso que se queda enseña su ✕ y en el celular sale debajo del encabezado', () => {
  pintar()
  act(() => void (aviso = toast({ title: 'Tu cambio no llegó', duration: Infinity, fijo: true })))
  expect(cerrar()).toHaveClass('opacity-100')
  expect(cerrar()).not.toHaveClass('opacity-0')
  expect(zona()).toHaveClass('max-sm:top-16')
  act(() => aviso.dismiss())
  expect(zona()).not.toHaveClass('max-sm:top-16')
})

it('los demás avisos siguen igual', () => {
  pintar()
  act(() => void (aviso = toast({ title: 'Guardado' })))
  expect(cerrar()).toHaveClass('opacity-0')
  expect(zona()).not.toHaveClass('max-sm:top-16')
})

// En la computadora salían encima de «Guardar y mandar» (hz:57ef22f9). El lugar lo decide el CSS: aquí sólo se ve que la regla está puesta.
it.each([true, false])('con un pie pegado con botones, cualquier aviso sale arriba, debajo del encabezado (fijo: %s)', fijo => {
  pintar()
  act(() => void (aviso = toast({ title: 'Cotización guardada', fijo })))
  expect(zona()).toHaveClass('[body:has([data-pie-pegado])_&]:top-16', '[body:has([data-pie-pegado])_&]:bottom-auto')
})
