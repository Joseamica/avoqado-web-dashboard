import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TpvMessagesList } from '../TpvMessagesList'

// `mockReset: true` borra los vi.fn() entre pruebas: el estado vive en variables y las fábricas son funciones planas.
let permisos = new Set<string>()

vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (permiso: string) => permisos.has(permiso),
    canAny: (lista: string[]) => lista.some(p => permisos.has(p)),
    canAll: (lista: string[]) => lista.every(p => permisos.has(p)),
  }),
}))

vi.mock('@/services/tpv-messages.service', () => ({
  getTpvMessages: async () => ({
    data: [
      {
        id: 'mensaje-1',
        type: 'ANNOUNCEMENT',
        title: 'Aviso',
        body: 'Texto',
        priority: 'NORMAL',
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
        createdByName: 'Persona Uno',
        deliveries: [{ id: 'entrega-1', terminalId: 'terminal-1', status: 'PENDING' }],
      },
    ],
  }),
  cancelTpvMessage: async () => undefined,
  getTpvMessageResponses: async () => ({ data: [] }),
}))

async function pintar(lista: string[]) {
  permisos = new Set(lista)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TpvMessagesList venueId="venue-1" />
    </QueryClientProvider>,
  )
  await screen.findByText('Aviso')
}

const botonCancelar = () => document.querySelector('.lucide-circle-x, .lucide-x-circle')?.closest('button') ?? null

/** Cancelar un mensaje pide la misma casilla que mandarlo (hz:1ec664cb:D5). */
describe('lista de mensajes a terminales', () => {
  it('con «tpv-messages:send» ofrece cancelar', async () => {
    await pintar(['tpv-messages:send'])

    expect(botonCancelar()).not.toBeNull()
  })

  it('🔴 sin «tpv-messages:send» no ofrece cancelar', async () => {
    await pintar([])

    expect(botonCancelar()).toBeNull()
  })

  it('🔴 quién lo mandó no se esconde en celular', async () => {
    await pintar([])

    expect(screen.getByText('Persona Uno')).not.toHaveClass('hidden')
  })
})
