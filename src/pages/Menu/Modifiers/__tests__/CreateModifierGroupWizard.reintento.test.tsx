// hz:5fad4f26:D10: al crear un grupo y ligarlo a dos productos, si uno no se pudo ligar el grupo ya existe. Codex r1 #6: el aviso dice
// cuál faltó y no se crea otro grupo con el mismo nombre. Codex r2 #4: tampoco se queda el asistente para «reintentar» (ignoraba lo que
// se cambiara antes del reintento y decía «creado»): se abre el grupo ya creado en su editor, que guarda los cambios y los vínculos.
import i18n from '@/i18n'
import { Toaster } from '@/components/ui/toaster'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Funciones planas, no `vi.fn()`: la config de vitest tiene `mockReset: true`.
const server = vi.hoisted(() => ({
  altas: 0,
  abiertos: [] as string[],
  vinculos: [] as string[],
  /** Producto → motivo con el que el SERVIDOR rechaza ligarlo (se consume: el reintento sí entra). */
  rechazaUnaVez: {} as Record<string, string>,
}))

vi.mock('@/services/menu.service', () => ({
  getProducts: async () => [
    { id: 'prod-2', name: 'Tacos', modifierGroups: [] },
    { id: 'prod-3', name: 'Tortas', modifierGroups: [] },
  ],
  createModifierGroup: async () => {
    server.altas++
    return { id: 'group-nuevo' }
  },
  assignModifierGroupToProduct: async (_venueId: string, productId: string) => {
    server.vinculos.push(productId)
    const motivo = server.rechazaUnaVez[productId]
    if (motivo) {
      delete server.rechazaUnaVez[productId]
      throw Object.assign(new Error('409'), { response: { status: 409, data: { message: motivo } } })
    }
    return {}
  },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: '/venues/demo' }) }))
// El buscador real abre un menú flotante: aquí, un botón por producto.
vi.mock('@/components/search-combobox', async () => {
  const React = await import('react')
  return {
    SearchCombobox: (p: { items: Array<{ id: string; label: string }>; onSelect: (i: unknown) => void }) =>
      React.createElement(
        'div',
        null,
        p.items.map(i => React.createElement('button', { key: i.id, type: 'button', onClick: () => p.onSelect(i) }, `Elegir ${i.label}`)),
      ),
  }
})

import { CreateModifierGroupWizard } from '../components/CreateModifierGroupWizard'

function renderWizard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CreateModifierGroupWizard onCancel={() => {}} onSuccess={() => {}} onAltaAMedias={id => server.abiertos.push(id)} />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CreateModifierGroupWizard — un vínculo que falla', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    server.altas = 0
    server.abiertos.length = 0
    server.vinculos.length = 0
    server.rechazaUnaVez = {}
  })

  it('🔴 r2 #4 · «Tortas» falla: el aviso lo dice y se abre el grupo ya creado en su editor, sin otro grupo', async () => {
    server.rechazaUnaVez = { 'prod-3': 'Ese producto ya es una variante.' }
    const user = userEvent.setup()
    renderWizard()

    await user.type(screen.getByPlaceholderText('Ej: Tipo de pan, Ingredientes extra...'), 'Salsas')
    await user.click(screen.getByRole('button', { name: /Siguiente/ }))
    await user.click(await screen.findByRole('button', { name: /Siguiente/ }))
    await user.type(await screen.findByPlaceholderText('Nombre del modificador'), 'Verde')
    await user.click(screen.getByRole('button', { name: /Siguiente/ }))
    await user.click(await screen.findByRole('button', { name: 'Elegir Tacos' }))
    await user.click(await screen.findByRole('button', { name: 'Elegir Tortas' }))
    await user.click(screen.getByRole('button', { name: /Siguiente/ }))
    await user.click(await screen.findByRole('button', { name: /Crear Grupo Modificador/ }))

    expect(await screen.findByText(/«Tortas»: Ese producto ya es una variante\./)).toBeInTheDocument()
    await waitFor(() => expect(server.abiertos).toEqual(['group-nuevo']))
    expect(server.altas).toBe(1)
    expect(server.vinculos).toEqual(['prod-2', 'prod-3'])
    expect(screen.queryByText('Grupo modificador creado')).not.toBeInTheDocument()
  })
})
