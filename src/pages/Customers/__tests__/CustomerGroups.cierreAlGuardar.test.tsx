import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CustomerGroups from '../CustomerGroups'

/**
 * hz:fefe1a4f:D4. Con internet lento se cerraba la ventana mientras guardaba y se abría otra; al llegar la respuesta de la primera se cerraba la
 * segunda, con lo que llevaba escrito.
 */
const { crear, editar, grupos, clientes } = vi.hoisted(() => ({ crear: vi.fn(), editar: vi.fn(), grupos: vi.fn(), clientes: vi.fn() }))
vi.mock('@/services/customer.service', () => ({
  default: {
    createCustomerGroup: crear,
    updateCustomerGroup: editar,
    getCustomerGroups: grupos,
    getCustomers: clientes,
    getCustomerGroup: async () => ({ customers: [] }),
  },
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init() {} },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

let contesta: (v: unknown) => void, falla: (e: unknown) => void
beforeEach(() => {
  const retenida = () =>
    new Promise((si, no) => {
      contesta = si
      falla = no
    })
  crear.mockImplementation(retenida)
  editar.mockImplementation(retenida)
  grupos.mockResolvedValue({
    data: [{ id: 'g1', name: 'Frecuentes', color: '#ef4444', active: true, customerCount: 0 }],
    meta: { totalCount: 1 },
  })
  clientes.mockResolvedValue({ data: [], meta: { totalCount: 0 } })
})

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CustomerGroups />
      </MemoryRouter>
    </QueryClientProvider>,
  )
const nombre = () => screen.queryByLabelText(/groups\.form\.fields\.name/)
const ventana = () => screen.getByRole('dialog')
const INTENTOS: [string, () => void][] = [
  ['Escape', () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
  ['la ✕', () => fireEvent.click(within(ventana()).getByRole('button', { name: 'common:close' }))],
  [
    'un clic afuera',
    () => {
      fireEvent.pointerDown(document.body)
      fireEvent.click(document.body)
    },
  ],
]
async function guardarUnoNuevo() {
  pintar()
  fireEvent.click(await screen.findByRole('button', { name: 'groups.form.createTitle' }))
  fireEvent.change(nombre()!, { target: { value: 'Vecinos' } })
  fireEvent.blur(nombre()!)
  const boton = within(ventana()).getByRole('button', { name: 'groups.form.buttons.create' })
  await waitFor(() => expect(boton).toBeEnabled())
  fireEvent.click(boton)
  await waitFor(() => expect(crear).toHaveBeenCalled())
}

it('🔴 «Crear Grupo» se prende al escribir el nombre, sin salir del campo (hz:2d85d6fc:D15)', async () => {
  pintar()
  fireEvent.click(await screen.findByRole('button', { name: 'groups.form.createTitle' }))
  fireEvent.change(nombre()!, { target: { value: 'Vecinos' } })
  await waitFor(() => expect(within(ventana()).getByRole('button', { name: 'groups.form.buttons.create' })).toBeEnabled())
})

describe('Grupos de clientes: guardando con internet lento', () => {
  it.each(INTENTOS)('%s no cierra la ventana hasta que llega la respuesta, y entonces se cierra sola', async (_como, cerrar) => {
    await guardarUnoNuevo()
    cerrar()
    expect(nombre()).toHaveValue('Vecinos')
    await act(async () => contesta({ id: 'g2', name: 'Vecinos' }))
    await waitFor(() => expect(nombre()).toBeNull())
  })

  it('si el guardado falla, lo escrito sigue ahí y la ventana se puede cerrar', async () => {
    await guardarUnoNuevo()
    INTENTOS[0][1]()
    await act(async () => falla(new Error('500')))
    expect(nombre()).toHaveValue('Vecinos')
    await waitFor(() => expect(within(ventana()).getByRole('button', { name: 'common:close' })).toBeEnabled())
    INTENTOS[1][1]()
    await waitFor(() => expect(nombre()).toBeNull())
  })

  it('al editar, tampoco se cierra mientras guarda', async () => {
    pintar()
    const fila = (await screen.findByText('Frecuentes')).closest('tr')!
    fireEvent.keyDown(within(fila).getByRole('button'), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit/i }))
    fireEvent.change(nombre()!, { target: { value: 'Muy frecuentes' } })
    fireEvent.blur(nombre()!)
    const boton = within(ventana()).getByRole('button', { name: 'groups.form.buttons.save' })
    await waitFor(() => expect(boton).toBeEnabled())
    fireEvent.click(boton)
    await waitFor(() => expect(editar).toHaveBeenCalled())
    INTENTOS[0][1]()
    expect(nombre()).toHaveValue('Muy frecuentes')
    await act(async () => contesta({}))
    await waitFor(() => expect(nombre()).toBeNull())
  })
})
