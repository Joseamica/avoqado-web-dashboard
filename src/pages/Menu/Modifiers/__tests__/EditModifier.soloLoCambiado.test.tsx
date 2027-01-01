/**
 * hz:8095744c:D15 · «Editar modificador» manda sólo lo que esa persona cambió. Antes mandaba siempre nombre, precio, SKU, duración y si
 * está activo: corregir el nombre regresaba el precio que otra persona acababa de cambiar.
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ guardados: [] as unknown[], error: null as unknown }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => true }))
vi.mock('@/services/menu.service', () => ({
  updateModifier: (_v: string, _g: string, _m: string, cuerpo: unknown) => {
    state.guardados.push(cuerpo)
    return state.error ? Promise.reject(state.error) : Promise.resolve({ id: 'mod-1' })
  },
}))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: () => Promise.resolve({ data: { data: [] } }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-tier-feature-access')>()),
  useVenueTier: () => ({}),
}))

import EditModifier from '../EditModifier'

const EXTRA = { name: 'Shot de espresso', price: 15, active: true, sku: 'P000672', durationMin: 5 }
const abrir = () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <EditModifier venueId="v1" modifierId="mod-1" modifierGroupId="g1" onBack={() => {}} onSuccess={() => {}} initialValues={EXTRA} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}
const boton = () => screen.getByRole('button', { name: 'Guardar Cambios' })
const guardar = async (user: ReturnType<typeof userEvent.setup>, n = 1) => {
  await waitFor(() => expect(boton()).toBeEnabled())
  await user.click(boton())
  await waitFor(() => expect(state.guardados).toHaveLength(n))
  return state.guardados[n - 1]
}
const poner = async (user: ReturnType<typeof userEvent.setup>, campo: HTMLElement, texto: string) => {
  await user.clear(campo)
  if (texto) await user.type(campo, texto)
}
const nombre = () => screen.getByDisplayValue(/espresso/)

describe('EditModifier manda sólo lo que esa persona cambió (hz:8095744c:D15)', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    state.guardados.length = 0
    state.error = null
  })

  it('🔴 el nombre no lleva el precio', async () => {
    const user = abrir()
    await user.type(nombre(), ' doble')
    expect(await guardar(user)).toEqual({ name: 'Shot de espresso doble' })
  })

  it('🔴 el precio no lleva nada más', async () => {
    const user = abrir()
    await poner(user, screen.getByLabelText('Precio'), '20')
    expect(await guardar(user)).toEqual({ price: 20 })
  })

  it('🔴 quitar el SKU manda sólo `sku: null`', async () => {
    const user = abrir()
    await poner(user, screen.getByLabelText('SKU'), '')
    expect(await guardar(user)).toEqual({ sku: null })
  })

  it('🔴 vaciar la duración manda sólo la duración', async () => {
    const user = abrir()
    await poner(user, screen.getByPlaceholderText('0'), '')
    expect(await guardar(user)).toEqual({ durationMin: null })
  })

  it('unos espacios en el SKU no son un cambio: no lleva ningún dato', async () => {
    const user = abrir()
    await user.type(screen.getByLabelText('SKU'), '  ')
    expect(await guardar(user)).toEqual({})
  })

  it('🔴 si no se supo si entró y regresa el precio, sí viaja; y sigue sin mandar lo demás', async () => {
    const user = abrir()
    state.error = new Error('Network Error')
    await poner(user, screen.getByLabelText('Precio'), '20')
    await guardar(user)
    state.error = null
    await waitFor(() => expect(boton()).toBeEnabled())
    await poner(user, screen.getByLabelText('Precio'), '15')
    expect(await guardar(user, 2)).toEqual({ price: 15 })
  })

  it('si el SERVIDOR lo rechazó, no entró: al regresarlo no hay nada que mandar', async () => {
    const user = abrir()
    state.error = Object.assign(new Error('400'), { response: { status: 400, data: { message: 'No' } } })
    await poner(user, screen.getByLabelText('Precio'), '20')
    await guardar(user)
    state.error = null
    await waitFor(() => expect(boton()).toBeEnabled())
    await poner(user, screen.getByLabelText('Precio'), '15')
    expect(await guardar(user, 2)).toEqual({})
  })
})
