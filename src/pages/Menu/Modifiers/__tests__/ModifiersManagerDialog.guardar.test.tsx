// hz:5fad4f26:D10: «Guardar» del grupo manda sólo lo que se editó, y los productos que lo usan van DESPUÉS de que el SERVIDOR acepta
// el grupo. Antes iban a la vez (el grupo rechazado dejaba el vínculo guardado) y siempre reenviaba mínimo y máximo: un grupo heredado
// con mínimo 4 y máximo 2 no se podía ni renombrar, porque el esquema del SERVIDOR corta mínimo > máximo.
// Codex r1 de D10: bajar el máximo no baja el mínimo en silencio (#4), los vínculos se deciden al tocar «Guardar» aunque la pantalla se
// recargue en medio (#5), y se espera a todos los vínculos para decir cuáles quedaron, con un solo envío a la vez (#6).
import type { ReactNode } from 'react'

import i18n from '@/i18n'
import { Toaster } from '@/components/ui/toaster'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Grupo = Record<string, unknown>
// Funciones planas, no `vi.fn()`: la config de vitest tiene `mockReset: true`.
const server = vi.hoisted(() => ({
  grupo: {} as Grupo,
  pasos: [] as Array<{ que: string; args: unknown[] }>,
  rechazaElGrupo: null as string | null,
  /** Producto → motivo con el que el SERVIDOR rechaza ligarlo. */
  rechazaVincular: {} as Record<string, string>,
  /** Si está, la respuesta del grupo se queda pendiente hasta que la prueba la suelte. */
  grupoPendiente: null as null | { soltar?: () => void },
  /** Si está, la lista de productos se queda pendiente hasta que la prueba la suelte. */
  listaPendiente: null as null | Promise<void>,
}))

vi.mock('@/services/menu.service', () => ({
  getModifierGroup: async () => ({ ...server.grupo }),
  getProducts: async () => {
    await server.listaPendiente
    return [
      { id: 'prod-2', name: 'Tacos', modifierGroups: [] },
      { id: 'prod-3', name: 'Tortas', modifierGroups: [] },
    ]
  },
  updateModifierGroup: async (...args: unknown[]) => {
    server.pasos.push({ que: 'grupo', args })
    if (server.grupoPendiente) await new Promise<void>(r => (server.grupoPendiente!.soltar = r))
    if (server.rechazaElGrupo) throw Object.assign(new Error('400'), { response: { data: { message: server.rechazaElGrupo } } })
    server.grupo = { ...server.grupo, ...(args[2] as Grupo) }
    return {}
  },
  archiveModifier: async () => {},
  assignModifierGroupToProduct: async (...args: unknown[]) => {
    server.pasos.push({ que: 'vincular', args })
    const motivo = server.rechazaVincular[args[1] as string]
    if (motivo) throw Object.assign(new Error('409'), { response: { data: { message: motivo } } })
    return {}
  },
  removeModifierGroupFromProduct: async () => {},
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
// El selector de productos real arrastra y suelta: aquí, un botón por producto que lo agrega.
vi.mock('@/components/draggable-multi-select', async () => {
  const React = await import('react')
  return {
    default: (p: {
      options: Array<{ label: string; value: string }>
      value: Array<{ label: string; value: string }>
      onChange: (v: unknown) => void
    }) =>
      React.createElement(
        'div',
        null,
        p.options.map(o =>
          React.createElement(
            'button',
            { key: o.value, type: 'button', onClick: () => p.onChange([...p.value, { label: o.label, value: o.value }]) },
            `Agregar ${o.label}`,
          ),
        ),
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

const salsas = (r: Grupo = {}): Grupo => ({
  id: 'group-1',
  name: 'Salsas',
  description: '',
  required: true,
  allowMultiple: true,
  allowRepeat: false,
  minSelections: 4,
  maxSelections: 2,
  modifiers: [],
  ...r,
})

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ModifiersManagerDialog venueId="venue-1" modifierGroupId="group-1" onClose={() => {}} />
      <MemoryRouter>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return queryClient
}
const que = () => server.pasos.map(p => p.que)
const guardar = () => screen.getByRole('button', { name: 'Guardar' })

describe('ModifiersManagerDialog — Guardar el grupo', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    server.grupo = salsas()
    server.pasos.length = 0
    server.rechazaElGrupo = null
    server.rechazaVincular = {}
    server.grupoPendiente = null
    server.listaPendiente = null
  })

  it('renombrar un grupo heredado (mínimo 4, máximo 2) manda sólo el nombre', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(guardar())

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ name: 'Salsas picantes' })
  })

  it('subir el máximo manda el máximo, «varias» y el mínimo que se ve', async () => {
    const user = userEvent.setup()
    renderDialog()
    fireEvent.change(await screen.findByDisplayValue('2'), { target: { value: '4' } })
    await user.click(guardar())

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ maxSelections: 4, allowMultiple: true, minSelections: 4 })
  })

  it('🔴 #4 · bajar el máximo de 3 a 1 en un grupo que pide 2: no guarda y dice por qué', async () => {
    server.grupo = salsas({ minSelections: 2, maxSelections: 3 })
    const user = userEvent.setup()
    renderDialog()
    fireEvent.change(await screen.findByDisplayValue('3'), { target: { value: '1' } })
    await user.click(guardar())

    expect(
      await screen.findByText('El mínimo (2) no puede ser mayor que el máximo (1). Baja el mínimo o sube el máximo.'),
    ).toBeInTheDocument()
    expect(server.pasos).toHaveLength(0)
  })

  it('🔴 #4 · pasar a selección única manda el mínimo y apaga «repetir»', async () => {
    server.grupo = salsas({ minSelections: 1, maxSelections: 3, allowRepeat: true })
    const user = userEvent.setup()
    renderDialog()
    fireEvent.change(await screen.findByDisplayValue('3'), { target: { value: '1' } })
    await user.click(guardar())

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ maxSelections: 1, allowMultiple: false, minSelections: 1, allowRepeat: false })
  })

  // Codex r2 #3: un grupo que quedó «sin máximo» desde ANDROID (allowMultiple, maxSelections null).
  it('🔴 r2 #3 · un grupo sin máximo lo muestra así y deja subir el mínimo de 2 a 3', async () => {
    server.grupo = salsas({ minSelections: 2, maxSelections: null })
    const user = userEvent.setup()
    renderDialog()
    const minimo = await screen.findByDisplayValue('2')
    await waitFor(() => expect(screen.getByPlaceholderText('Sin máximo')).toHaveValue(null))
    fireEvent.change(minimo, { target: { value: '3' } })
    await user.click(guardar())

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ minSelections: 3 })
  })

  it('🔴 r2 #3 · vaciar el máximo lo guarda como «Sin máximo», no como 1', async () => {
    server.grupo = salsas({ minSelections: 1, maxSelections: 3 })
    const user = userEvent.setup()
    renderDialog()
    fireEvent.change(await screen.findByDisplayValue('3'), { target: { value: '' } })
    await user.click(guardar())

    await waitFor(() => expect(server.pasos).toHaveLength(1))
    expect(server.pasos[0].args[2]).toEqual({ maxSelections: null, allowMultiple: true, minSelections: 1 })
  })

  it('un grupo de una sola selección sin máximo guardado muestra 1 (es lo que deja elegir la caja)', async () => {
    server.grupo = salsas({ allowMultiple: false, minSelections: 1, maxSelections: null })
    renderDialog()

    expect(await screen.findByDisplayValue('1', { exact: true }, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.getAllByDisplayValue('1')).toHaveLength(2)
  })

  it('si el SERVIDOR rechaza el grupo, el producto no se vincula', async () => {
    server.rechazaElGrupo = 'La caja no podría vender los productos con este grupo.'
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(guardar())

    await waitFor(() => expect(que()).toContain('grupo'))
    await new Promise(r => setTimeout(r, 50))
    expect(que()).toEqual(['grupo'])
  })

  it('con el grupo aceptado, el producto se vincula después', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(guardar())

    await waitFor(() => expect(que()).toEqual(['grupo', 'vincular']))
  })

  it('🔴 #5 · una recarga mientras el grupo está «Guardando...» no se salta el vínculo', async () => {
    server.grupoPendiente = {}
    const user = userEvent.setup()
    const queryClient = renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(guardar())
    await waitFor(() => expect(server.grupoPendiente?.soltar).toBeDefined())

    // La persona cambia de pestaña y vuelve: la recarga ya trae el nombre nuevo y reinicia el formulario.
    server.grupo = salsas({ name: 'Salsas picantes' })
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await screen.findByDisplayValue('Salsas picantes')
    await act(async () => server.grupoPendiente!.soltar!())

    await waitFor(() => expect(que()).toEqual(['grupo', 'vincular']))
  })

  it('🔴 #6 · espera todos los vínculos y dice cuál quedó y cuál no', async () => {
    server.rechazaVincular = { 'prod-3': 'Ese producto ya es una variante.' }
    const user = userEvent.setup()
    renderDialog()
    await screen.findByDisplayValue('Salsas')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    await user.click(screen.getByRole('button', { name: 'Agregar Tortas' }))
    await user.click(guardar())

    // Las dos frases se miran en el mismo aviso: Radix copia su texto 1 s en un <span> oculto para lectores de pantalla, y buscar la
    // segunda en toda la pantalla encontraba dos a veces (hz:21f7a41b:D3).
    const aviso = await screen.findByText(/«Tortas»: Ese producto ya es una variante\./)
    expect(aviso).toHaveTextContent(/Sí quedaron: «Tacos»/)
    expect(que().filter(q => q === 'vincular')).toHaveLength(2)
  })

  it('🔴 #6 · dos clics seguidos en «Guardar» mandan el grupo una sola vez', async () => {
    server.grupoPendiente = {}
    const user = userEvent.setup()
    renderDialog()
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    fireEvent.click(guardar())
    fireEvent.click(guardar())

    await waitFor(() => expect(server.grupoPendiente?.soltar).toBeDefined())
    await act(async () => server.grupoPendiente!.soltar!())
    await new Promise(r => setTimeout(r, 50))
    expect(que()).toEqual(['grupo'])
  })

  it.each(['bien', 'a medias'])('guardado %s: sigue «Guardando» hasta releer el grupo y los productos (hz:3558a552:D2)', async como => {
    if (como === 'a medias') server.rechazaVincular = { 'prod-2': 'No se pudo.' }
    const user = userEvent.setup()
    renderDialog()
    await screen.findByDisplayValue('Salsas')
    await user.click(screen.getByRole('button', { name: 'Agregar Tacos' }))
    let soltar = () => {}
    server.listaPendiente = new Promise(r => (soltar = r))
    await user.click(guardar())
    await waitFor(() => expect(que()).toContain('vincular'))
    await new Promise(r => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
    await act(async () => soltar())
    await screen.findByRole('button', { name: 'Guardar' })
  })

  it('mientras se guarda un grupo, otro que se abre también espera: la lista de productos repone los dos (hz:3558a552:D2)', async () => {
    server.grupoPendiente = {}
    const user = userEvent.setup()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const pantalla = (id: string | null) => (
      <QueryClientProvider client={client}>
        <ModifiersManagerDialog venueId="venue-1" modifierGroupId={id} onClose={() => {}} />
      </QueryClientProvider>
    )
    const { rerender } = render(pantalla('group-1'))
    await user.type(await screen.findByDisplayValue('Salsas'), ' picantes')
    await user.click(guardar())
    await waitFor(() => expect(server.grupoPendiente?.soltar).toBeDefined())
    rerender(pantalla(null))
    server.grupo = salsas({ id: 'group-2', name: 'Extras' })
    rerender(pantalla('group-2'))
    await screen.findByDisplayValue('Extras')
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
    await act(async () => server.grupoPendiente!.soltar!())
    await screen.findByRole('button', { name: 'Guardar' })
  })
})
