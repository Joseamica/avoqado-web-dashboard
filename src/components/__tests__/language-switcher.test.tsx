import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import LanguageSwitcher from '@/components/language-switcher'
import { Toaster } from '@/components/ui/toaster'

beforeAll(async () => void (await i18n.changeLanguage('es')))
afterEach(() => localStorage.clear())

const elegirInglés = async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <LanguageSwitcher />
      <Toaster />
    </MemoryRouter>,
  )
  await user.click(screen.getByRole('button', { name: 'Español' }))
  await user.click(await screen.findByText('English'))
}

it('mientras bajan los textos el botón espera apagado (hz:18da2479:D1)', async () => {
  let llegaron = () => {}
  vi.spyOn(i18n, 'changeLanguage').mockReturnValue(new Promise(resolve => (llegaron = () => resolve(i18n.t))))
  await elegirInglés()
  const boton = screen.getByRole('button', { name: 'Español' })
  expect(boton).toBeDisabled()
  expect(boton).toHaveAttribute('aria-busy', 'true')
  llegaron()
  await waitFor(() => expect(boton).toBeEnabled())
})

it('si no bajan, lo dice y el botón vuelve a servir', async () => {
  vi.spyOn(i18n, 'changeLanguage').mockRejectedValue(new Error('sin red'))
  await elegirInglés()
  expect(await screen.findByText('No pudimos cambiar el idioma')).toBeInTheDocument()
  expect(localStorage.setItem).not.toHaveBeenCalledWith('lang', 'en')
  expect(screen.getByRole('button', { name: 'Español' })).toBeEnabled()
})
