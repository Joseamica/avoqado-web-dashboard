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
