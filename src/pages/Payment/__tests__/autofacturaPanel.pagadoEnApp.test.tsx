/**
 * hz:9509ef76:D2 (Codex código r1 #4): el recibo público avisa con qué forma sale la factura de un pedido pagado en una app. El cliente
 * puede enseñar su comprobante con la página ya abierta y el dueño cambiar la forma (31 → 28): al abrir el formulario se vuelve a
 * preguntar, para que el aviso diga la forma con la que de verdad va a salir.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({ default: { get, post: vi.fn() } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { AutofacturaPanel } from '../AutofacturaPanel'

const estado = (clave: string) => ({ data: { cfdi: null, autofacturaAvailable: true, pagadoEnApp: { app: 'Rappi', clave } } })

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  return render(
    <QueryClientProvider client={qc}>
      <AutofacturaPanel accessKey="key-abc" />
    </QueryClientProvider>,
  )
}

describe('AutofacturaPanel — forma de pago de un pedido de app', () => {
  beforeEach(() => {
    get.mockReset()
  })

  it('🔴 si el dueño la cambió con la página abierta, al abrir el formulario ya dice la nueva', async () => {
    get.mockResolvedValueOnce(estado('31')).mockResolvedValue(estado('28'))
    mount()
    fireEvent.click(await screen.findByText('autofactura.cta.button'))
    expect(await screen.findByText('autofactura.pagadoEnApp.tarjeta')).toBeInTheDocument()
    expect(screen.queryByText('autofactura.pagadoEnApp.intermediario')).not.toBeInTheDocument()
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('control — sin cambio sigue diciendo la 31', async () => {
    get.mockResolvedValue(estado('31'))
    mount()
    fireEvent.click(await screen.findByText('autofactura.cta.button'))
    expect(await screen.findByText('autofactura.pagadoEnApp.intermediario')).toBeInTheDocument()
  })
})
