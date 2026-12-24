/** hz:dcc82294:D1: si la petición falla sin mensaje del servidor, el cliente lee el texto de la app, nunca el de axios («Network Error»). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('axios', () => ({ default: { get, post, isAxiosError: () => true } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
// El formulario ya lleno: aquí sólo importa qué se lee al fallar.
vi.mock('@/pages/Cfdi/components/receptor-fields', () => ({ ReceptorFields: () => null }))
vi.mock('@/pages/Cfdi/components/receptor-catalog', async original => ({
  ...(await original<object>()),
  EMPTY_AUTOFACTURA_RECEPTOR: {
    rfc: 'EKU9003173C9',
    razonSocial: 'ESCUELA KEMPER URGATE',
    regimenFiscal: '601',
    codigoPostal: '42501',
    usoCfdi: 'G03',
    email: 'cliente@example.com',
  },
}))

import { AutofacturaPanel } from '../AutofacturaPanel'

it.each([
  ['se cae la señal', { message: 'Network Error' }, 'autofactura.errors.generic'],
  [
    'demasiados intentos, sin mensaje propio',
    { message: 'Request failed with status code 429', response: { status: 429, data: 'Too many requests' } },
    'autofactura.errors.generic',
  ],
  [
    'control: el servidor sí dice qué pasó',
    { message: 'Request failed with status code 500', response: { status: 500, data: { error: 'Intenta más tarde.' } } },
    'Intenta más tarde.',
  ],
])('%s', async (_, error, texto) => {
  get.mockResolvedValue({ data: { cfdi: null, autofacturaAvailable: true } })
  post.mockRejectedValue(error)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutofacturaPanel accessKey="key-abc" />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('autofactura.cta.button'))
  fireEvent.click(await screen.findByText('autofactura.dialog.submit'))
  expect(await screen.findByText(texto)).toBeInTheDocument()
  expect(screen.queryByText(error.message)).not.toBeInTheDocument()
})
