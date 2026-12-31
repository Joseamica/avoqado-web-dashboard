import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Los mocks de módulo son funciones planas y NO `vi.fn()`: la config de vitest tiene
// `mockReset: true`, que borraría la implementación de un `vi.fn()` antes de cada test y
// dejaría el stub inservible. Lo que se captura vive en un arreglo que el test vacía a mano.
const { createCalls, responde } = vi.hoisted(() => ({
  createCalls: [] as unknown[][],
  responde: { con: (): Promise<unknown> => Promise.resolve({ id: 'mod-new' }) },
}))

vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => true }))
vi.mock('@/services/menu.service', () => ({
  createModifier: (...args: unknown[]) => {
    createCalls.push(args)
    return responde.con()
  },
}))

// CreateModifier sólo lista materias primas con el switch de inventario encendido; aquí está
// apagado, pero el servicio se mockea igual para que ninguna prueba toque la red.
vi.mock('@/services/inventory.service', () => ({
  rawMaterialsApi: { getAll: () => Promise.resolve({ data: { data: [] } }) },
}))

import CreateModifier from '../createModifier'
// Planes libres: sin v2 (como hoy); `usePlanQueTrae` pregunta por el plan del negocio, que pide el enrutador.
vi.mock('@/hooks/use-tier-feature-access', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-tier-feature-access')>()),
  useVenueTier: () => ({}),
}))

const VENUE_ID = 'venue-1'
const GROUP_ID = 'group-1'

function renderCreate() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const onSuccess = vi.fn()
  render(
    <QueryClientProvider client={queryClient}>
      <CreateModifier venueId={VENUE_ID} modifierGroupId={GROUP_ID} onBack={() => {}} onSuccess={onSuccess} />
    </QueryClientProvider>,
  )
  return { onSuccess }
}
const campoNombre = () => screen.getByPlaceholderText(i18n.t('menu:modifiers.create.namePlaceholder'))

describe('CreateModifier — SKU del extra (el código del OTRO POS, que sale impreso en el vale)', () => {
  // El público real es México: se fija el idioma para verificar el texto que el cliente
  // lee de verdad, no la detección de locale del entorno de pruebas.
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })

  beforeEach(() => {
    createCalls.length = 0
  })

  it('un SKU escrito con espacios llega recortado al servicio', async () => {
    const user = userEvent.setup()
    renderCreate()

    await user.type(campoNombre(), 'Shot de espresso')
    await user.type(screen.getByLabelText('SKU'), '  P000672 ')
    await user.click(screen.getByRole('button', { name: 'Crear Modificador' }))

    await waitFor(() => expect(createCalls).toHaveLength(1))
    const [venueId, groupId, payload] = createCalls[0]
    expect([venueId, groupId]).toEqual([VENUE_ID, GROUP_ID])
    expect(payload).toMatchObject({ name: 'Shot de espresso' })
    expect(payload).toHaveProperty('sku', 'P000672')
  })

  it('con el SKU vacío no manda la llave `sku` — al crear no hay nada que borrar', async () => {
    const user = userEvent.setup()
    renderCreate()

    await user.type(campoNombre(), 'Shot de espresso')
    await user.click(screen.getByRole('button', { name: 'Crear Modificador' }))

    await waitFor(() => expect(createCalls).toHaveLength(1))
    const [, , payload] = createCalls[0]
    expect(payload).toMatchObject({ name: 'Shot de espresso' })
    expect(payload).not.toHaveProperty('sku')
  })
})

// hz:1d0a395d:D1: con internet lento, el botón seguía prendido mientras el alta iba en camino y el segundo toque creaba otro extra igual.
describe('CreateModifier — mientras el alta va en camino', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })

  beforeEach(() => {
    createCalls.length = 0
  })
  afterEach(() => {
    responde.con = () => Promise.resolve({ id: 'mod-new' })
  })

  it('el segundo toque (o Enter) no manda otra: el botón se apaga y dice «Creando...»', async () => {
    let contesta = (_: unknown) => {}
    responde.con = () => new Promise(resolve => (contesta = resolve))
    const user = userEvent.setup()
    const { onSuccess } = renderCreate()
    await user.type(campoNombre(), 'Shot de espresso')
    const boton = screen.getByRole('button', { name: 'Crear Modificador' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(createCalls).toHaveLength(1))
    await new Promise(r => setTimeout(r, 50))
    expect(boton).toBeDisabled()
    expect(boton).toHaveTextContent('Creando...')
    await user.click(boton)
    await user.type(campoNombre(), '{Enter}')
    expect(createCalls).toHaveLength(1)
    contesta({ id: 'mod-new' })
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
  })

  it('si el SERVIDOR lo rechaza, el botón se prende otra vez con lo escrito y se puede reintentar', async () => {
    responde.con = () => Promise.reject(new Error('rechazado'))
    const user = userEvent.setup()
    const { onSuccess } = renderCreate()
    await user.type(campoNombre(), 'Shot de espresso')
    await user.click(screen.getByRole('button', { name: 'Crear Modificador' }))
    await waitFor(() => expect(createCalls).toHaveLength(1))
    const boton = await screen.findByRole('button', { name: 'Crear Modificador' })
    await waitFor(() => expect(boton).toBeEnabled())
    expect(campoNombre()).toHaveValue('Shot de espresso')
    responde.con = () => Promise.resolve({ id: 'mod-new' })
    await user.click(boton)
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
    expect(createCalls).toHaveLength(2)
  })
})
