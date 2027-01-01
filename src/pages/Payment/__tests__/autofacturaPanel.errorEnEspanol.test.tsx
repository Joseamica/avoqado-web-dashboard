/** hz:dcc82294:D1: si la petición falla sin mensaje del servidor, el cliente lee el texto de la app, nunca el de axios («Network Error»). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

/** hz:dcc82294:D2: el botón va al final de un formulario con scroll; en un celular el motivo salía arriba, fuera de la vista. */
it.each([
  ['se cae la señal', { message: 'Network Error' }],
  ['el SAT rechaza los datos', { response: { status: 502, data: { message: 'El campo DomicilioFiscalReceptor no coincide.' } } }],
  ['el servidor pide corregir', { response: { status: 422, data: { reasons: ['El RFC no es válido.'] } } }],
])('el motivo queda junto al botón y a la vista cada vez que falla: %s', async (_, error) => {
  const llevadosALaVista: Element[] = []
  Element.prototype.scrollIntoView = function () {
    llevadosALaVista.push(this)
  }
  let falla = () => {}
  get.mockResolvedValue({ data: { cfdi: null, autofacturaAvailable: true } })
  post.mockImplementation(() => new Promise((_ok, rechaza) => (falla = () => rechaza(error))))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutofacturaPanel accessKey="key-abc" />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('autofactura.cta.button'))
  const boton = await screen.findByText('autofactura.dialog.submit')

  // Dos veces: el segundo intento falla igual y también se tiene que notar.
  for (const intento of [1, 2]) {
    await waitFor(() => expect(boton).toBeEnabled())
    fireEvent.click(boton)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(intento))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    falla()
    const motivo = await screen.findByRole('alert')
    expect(motivo.nextElementSibling).toBe(boton)
    expect(llevadosALaVista).toHaveLength(intento)
    expect(llevadosALaVista[intento - 1]).toBe(motivo)
  }
})

/** Encargos: le devolvieron un abono con el formulario ya abierto. El intento no sirve y corregir los datos tampoco: se cierra y dice por qué. */
it('el encargo dejó de estar pagado mientras lo llenaba: cierra el formulario y vuelve a consultar', async () => {
  get
    .mockReset()
    .mockResolvedValueOnce({ data: { cfdi: null, autofacturaAvailable: true } })
    .mockResolvedValueOnce({ data: { cfdi: null, autofacturaAvailable: true } }) // al abrir el formulario
    .mockResolvedValue({ data: { cfdi: null, autofacturaAvailable: false, autofacturaUnavailable: { kind: 'ENCARGO_SIN_PAGAR' } } })
  post
    .mockReset()
    .mockRejectedValue({ response: { status: 400, data: { code: 'ENCARGO_SIN_PAGAR', error: 'Todavía no se paga completo.' } } })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutofacturaPanel accessKey="key-abc" />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('autofactura.cta.button'))
  fireEvent.click(await screen.findByText('autofactura.dialog.submit'))
  expect(await screen.findByText('autofactura.orderNotPaid')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText('Todavía no se paga completo.')).not.toBeInTheDocument()
})
