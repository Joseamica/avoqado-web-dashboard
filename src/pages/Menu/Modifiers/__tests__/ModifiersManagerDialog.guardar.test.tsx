// hz:5fad4f26:D10: «Guardar» del grupo manda sólo lo que se editó, y los productos que lo usan van DESPUÉS de que el SERVIDOR acepta
// el grupo. Antes iban a la vez (el grupo rechazado dejaba el vínculo guardado) y siempre reenviaba mínimo y máximo: un grupo heredado
// con mínimo 4 y máximo 2 no se podía ni renombrar, porque el esquema del SERVIDOR corta mínimo > máximo.
import type { ReactNode } from 'react'

import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Funciones planas, no `vi.fn()`: la config de vitest tiene `mockReset: true`.
const server = vi.hoisted(() => ({
  pasos: [] as Array<{ que: string; args: unknown[] }>,
  rechazaElGrupo: null as string | null,
}))

vi.mock('@/services/menu.service', () => ({
  getModifierGroup: async () => ({
    id: 'group-1',
    name: 'Salsas',
    description: '',
    required: true,
    allowMultiple: true,
    allowRepeat: false,
    minSelections: 4,
    maxSelections: 2,
    modifiers: [],
  }),
  getProducts: async () => [{ id: 'prod-2', name: 'Tacos', modifierGroups: [] }],
  updateModifierGroup: async (...args: unknown[]) => {
    server.pasos.push({ que: 'grupo', args })
    if (server.rechazaElGrupo) throw Object.assign(new Error('400'), { response: { data: { message: server.rechazaElGrupo } } })
    return {}
  },
  archiveModifier: async () => {},
  assignModifierGroupToProduct: async (...args: unknown[]) => {
    server.pasos.push({ que: 'vincular', args })
    return {}
  },
  removeModifierGroupFromProduct: async () => {},
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
// El selector de productos real arrastra y suelta: aquí, un botón que agrega «Tacos».
vi.mock('@/components/draggable-multi-select', async () => {
  const React = await import('react')
  return {
    default: (p: { value: Array<{ label: string; value: string }>; onChange: (v: unknown) => void }) =>
      React.createElement(
        'button',
        { type: 'button', onClick: () => p.onChange([...p.value, { label: 'Tacos', value: 'prod-2' }]) },
        'Agregar Tacos',
      ),
  }
})
vi.mock('@/components/ui/full-screen-modal', async () => {
  const React = await import('react')
  return {
    FullScreenModal: (props: { open: boolean; actions?: ReactNode; children?: ReactNode }) =>
      props.open ? React.createElement('div', null, props.actions, props.children) : null,
  }
})

import { ModifiersManagerDialog } from '../components/ModifiersManagerDialog'

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ModifiersManagerDialog venueId="venue-1" modifierGroupId="group-1" onClose={() => {}} />
    </QueryClientProvider>,
  )
}

describe('ModifiersManagerDialog — Guardar el grupo', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    server.pasos.length = 0
    server.rechazaElGrupo = null
  })

  it('renombrar un grupo heredado (mínimo 4, máximo 2) manda sólo el nombre', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ name: 'Salsas picantes' })
  })

  it('subir el máximo manda el máximo y si deja elegir varias, sin reenviar el mínimo', async () => {
    const user = userEvent.setup()
    renderDialog()
    fireEvent.change(await screen.findByDisplayValue('2'), { target: { value: '4' } })
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ maxSelections: 4, allowMultiple: true })
  })

  it('si el SERVIDOR rechaza el grupo, el producto no se vincula', async () => {
    server.rechazaElGrupo = 'La caja no podría vender los productos con este grupo.'
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(server.pasos.map(p => p.que)).toContain('grupo'))
    await new Promise(r => setTimeout(r, 50))
    expect(server.pasos.map(p => p.que)).toEqual(['grupo'])
  })

  it('con el grupo aceptado, el producto se vincula después', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(server.pasos.map(p => p.que)).toEqual(['grupo', 'vincular']))
  })
})
