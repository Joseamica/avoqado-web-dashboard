// hz:f12ba928:D1 · sin respuesta, axios dice «Network Error»; quien usa el panel lo lee en su idioma.
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { toast } from '@/hooks/use-toast'
import i18n from '@/i18n'
import { Toaster } from '../toaster'

it('🔴 el aviso de «sin respuesta» sale en español y los demás no cambian', async () => {
  await i18n.changeLanguage('es')
  render(<Toaster />, { wrapper: MemoryRouter })
  act(() => void toast({ title: 'Error al guardar', description: 'Network Error' }))
  expect(screen.getByText('Por favor revisa tu conexión e intenta de nuevo.')).toBeInTheDocument()
  act(() => void toast({ title: 'Error al guardar', description: 'Ese nombre ya existe' }))
  expect(screen.getByText('Ese nombre ya existe')).toBeInTheDocument()
})

it('🔴 el mensaje de axios con un código tampoco sale en inglés, ni en la descripción ni en el título (hz:9934d7f6:D1)', async () => {
  await i18n.changeLanguage('es')
  render(<Toaster />, { wrapper: MemoryRouter })
  const enIngles = 'Request failed with status code 500'
  const generico = 'Algo inesperado sucedió. Por favor intenta de nuevo más tarde.'
  act(() => void toast({ title: 'No se pudo borrar', description: enIngles }))
  expect(screen.getByText('No se pudo borrar').nextSibling).toHaveTextContent(generico)
  act(() => void toast({ title: 'No se pudo borrar', description: `Motivo: ${enIngles}` })) // metido en una frase
  expect(screen.getByText(`Motivo: ${generico}`)).toBeInTheDocument()
  act(() => void toast({ title: enIngles }))
  expect(screen.getByText(generico)).toBeInTheDocument()
  expect(screen.queryByText(enIngles)).not.toBeInTheDocument()
})
