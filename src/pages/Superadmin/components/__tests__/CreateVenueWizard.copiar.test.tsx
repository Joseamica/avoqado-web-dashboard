/**
 * hz:19df0a5a:D6 · «Copiar de otro venue» decía «Configuración copiada», dejaba seguir y el alta terminaba sin cuenta de cobro. Y al
 * cambiar de la sucursal A a la B, lo que B no traía se quedaba con lo de A, bajo el letrero «Copiado de: B».
 * El asistente es de verdad; se fingen los servicios, la dirección y el buscador.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  avisos: [] as Array<{ title?: string; description?: string }>,
  altas: [] as any[],
  configs: {} as Record<string, any>,
  costos: {} as Record<string, any[]>,
  tarifas: {} as Record<string, any[]>,
  plazos: {} as Record<string, any[]>,
  alta: {} as any,
  espera: undefined as Promise<void> | undefined,
}))
const VENUES = ['A', 'B', 'C', 'D'].map(id => ({ id, name: `Sucursal ${id}` }))

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => red.avisos.push(t) }) }))
vi.mock('@/services/superadmin-organizations.service', () => ({
  getOrganizationsList: async () => [{ id: 'org-1', name: 'Org Uno', venueCount: 1 }],
}))
vi.mock('@/services/superadmin.service', () => ({
  getAllFeatures: async () => [],
  superadminAPI: {
    getAllVenues: async () => VENUES,
    bulkCreateVenues: async () => {
      await red.espera
      return { summary: { venuesCreated: 1 }, venues: [{ venueId: 'nuevo' }] }
    },
  },
}))
vi.mock('@/services/settlementConfiguration.service', async original => ({
  ...(await original<object>()),
  getSettlementConfigurations: async ({ merchantAccountId }: any) => red.plazos[merchantAccountId] ?? [],
}))
vi.mock('@/services/paymentProvider.service', () => ({
  paymentProviderAPI: {
    getVenuePaymentConfig: async (id: string) => red.configs[id] ?? null,
    getProviderCostStructures: async ({ merchantAccountId }: any) => red.costos[merchantAccountId] ?? [],
    getVenuePricingStructures: async ({ venueId }: any) => red.tarifas[venueId] ?? [],
    autoFetchBlumonCredentials: async () => {
      await red.espera
      return {
        id: 'x',
        posId: '777',
        dukptKeysAvailable: true,
        mccLookup: { found: true, mcc: '5812', rates: { debito: 9, credito: 9, amex: 9, internacional: 9 } },
      }
    },
    fullSetupBlumonMerchant: async (p: any) => {
      red.altas.push(p)
      return red.alta
    },
  },
}))
vi.mock('@/components/address-autocomplete', () => ({
  AddressAutocomplete: ({ onAddressSelect }: any) => (
    <button onClick={() => onAddressSelect({ address: 'Calle 1', timezone: 'America/Tijuana' })}>poner dirección</button>
  ),
}))
vi.mock('@/components/search-combobox', () => ({
  SearchCombobox: ({ items, onSelect }: any) =>
    items.map((i: any) => (
      <button key={i.id} onClick={() => onSelect(i)}>
        {i.label}
      </button>
    )),
}))

import CreateVenueWizard from '../CreateVenueWizard'

const tasas = (x: number, extra = {}) => ({ debitRate: x, creditRate: x, amexRate: x, internationalRate: x, ...extra })
const clic = async (nombre: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name: nombre }))
const ultimoAviso = () => red.avisos[red.avisos.length - 1]
const siguiente = () => screen.getByRole('button', { name: /Siguiente/ })
const elegir = async (id: string) => {
  await clic(`Sucursal ${id}`)
  await screen.findByText(`Copiado de: Sucursal ${id}`)
}
/** Los números de la pantalla en orden: 4 costos (+ fijo y mensual), plazos y 4 tarifas. */
const enPantalla = () => screen.getAllByRole('spinbutton').map(i => Number((i as HTMLInputElement).value))

async function hastaCobros() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CreateVenueWizard open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
  await clic(/Org Uno/)
  fireEvent.click(siguiente())
  fireEvent.change(await screen.findByLabelText(/Nombre del venue/), { target: { value: 'Nueva' } })
  await clic(/Otr[oa]s?$/)
  const tipos = screen.getAllByRole('button', { name: 'Otro' })
  fireEvent.click(tipos[tipos.length - 1])
  fireEvent.click(siguiente())
  await clic('poner dirección')
  fireEvent.click(siguiente())
  fireEvent.click(siguiente())
  fireEvent.click(await screen.findByRole('switch'))
}
async function autoFetch() {
  await clic('Nueva cuenta')
  fireEvent.change(screen.getByPlaceholderText(/0821142850/), { target: { value: '12345678' } })
  await clic(/Ejecutar Auto-Fetch/)
  await screen.findByText('Auto-Fetch completado')
}

beforeEach(() => {
  red.avisos = []
  red.altas = []
  red.alta = { costStructure: { id: 'cs1' } }
  red.espera = undefined
  const cuenta = (id: string, code: string) => ({ primaryAccountId: id, primaryAccount: { id, provider: { code } } })
  red.configs = { A: cuenta('acc-A', 'BLUMON'), B: cuenta('acc-B', 'BLUMON'), D: cuenta('acc-D', 'ANGELPAY') }
  red.costos = { 'acc-A': [tasas(0.02, { includesTax: false, taxRate: '0.16', monthlyFee: 5 })], 'acc-D': [tasas(0.07)] }
  red.tarifas = { A: [tasas(0.03, { includesTax: false, taxRate: '0.16' })], D: [tasas(0.08)] }
  red.plazos = {
    'acc-A': [{ cardType: 'AMEX', settlementDays: 9, settlementDayType: 'CALENDAR_DAYS', cutoffTime: '20:00', cutoffTimezone: 'X' }],
  }
})

describe('CreateVenueWizard · «Copiar de otro venue»', () => {
  it('sin Auto-Fetch no deja seguir y dice qué falta; con él crea la cuenta con lo copiado, IVA incluido', async () => {
    await hastaCobros()
    await clic('Copiar de otro venue')
    await elegir('A')
    expect(ultimoAviso()?.title).toBe('Tarifas copiadas')
    expect(screen.getByText(/Falta la terminal/)).toBeInTheDocument()
    expect(siguiente()).toBeDisabled()

    await autoFetch()
    fireEvent.click(siguiente())
    expect(await screen.findByText('Copiado de: Sucursal A')).toBeInTheDocument()
    await clic(/Crear Venue/)
    await waitFor(() => expect(red.altas).toHaveLength(1))
    expect(red.altas[0]).toMatchObject({
      target: { type: 'venue', id: 'nuevo' },
      costStructureOverrides: { debitRate: 2, includesTax: false, taxRate: 0.16, monthlyFee: 5 },
      venuePricing: { debitRate: 3, includesTax: false, taxRate: 0.16 },
      settlementConfig: { amexDays: 9, dayType: 'CALENDAR_DAYS', cutoffTime: '20:00' },
    })
    await waitFor(() => expect(ultimoAviso()?.description).toContain('con cuenta de cobro configurada'))
    expect(red.avisos.map(a => a.title)).not.toContain('La terminal ya tenía su costo')
  })

  it('si la terminal ya tenía costo, el SERVIDOR conserva el suyo y se avisa', async () => {
    red.alta = { costStructure: null }
    await hastaCobros()
    await clic('Copiar de otro venue')
    await elegir('A')
    await autoFetch()
    fireEvent.click(siguiente())
    await clic(/Crear Venue/)
    await waitFor(() => expect(red.avisos.map(a => a.title)).toContain('La terminal ya tenía su costo'))
  })

  it('el aviso habla de lo que se mandó: prender los cobros mientras guarda no los configura', async () => {
    await hastaCobros()
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(siguiente())
    let contesta!: () => void
    red.espera = new Promise(r => (contesta = r))
    await clic(/Crear Venue/)
    await clic(/Anterior/)
    fireEvent.click(await screen.findByRole('switch'))
    contesta()
    await waitFor(() => expect(ultimoAviso()?.title).toBe('Venue creado'))
    expect(ultimoAviso()?.description).not.toContain('cuenta de cobro')
    expect(red.altas).toHaveLength(0)
  })

  it('al cambiar la serie hay que repetir el Auto-Fetch, y uno que contesta tarde de la serie anterior no cuenta', async () => {
    await hastaCobros()
    await autoFetch()
    expect(siguiente()).toBeEnabled()
    const serie = screen.getByPlaceholderText(/0821142850/)
    fireEvent.change(serie, { target: { value: '99999999' } })
    expect(screen.queryByText('Auto-Fetch completado')).toBeNull()
    expect(siguiente()).toBeDisabled()

    let contesta!: () => void
    red.espera = new Promise(r => (contesta = r))
    const avisos = red.avisos.length
    await clic(/Auto-Fetch/)
    fireEvent.change(serie, { target: { value: '11111111' } })
    contesta()
    await waitFor(() => expect(screen.getByRole('button', { name: /Ejecutar Auto-Fetch/ })).toBeEnabled())
    expect(screen.queryByText('Auto-Fetch completado')).toBeNull()
    expect(red.avisos).toHaveLength(avisos)
  })

  it('de A a B, que no tiene nada: lo dice, no se queda como «Copiado de» y no queda nada de A', async () => {
    await hastaCobros()
    await clic('Copiar de otro venue')
    await elegir('A')
    expect(enPantalla()).toEqual(expect.arrayContaining([2, 3, 9]))
    await clic('Cambiar')
    await clic('Sucursal B')
    await waitFor(() =>
      expect(ultimoAviso()).toMatchObject({ title: 'No había nada que copiar', description: expect.stringContaining('Sucursal B') }),
    )
    expect(screen.queryByText(/Copiado de/)).toBeNull()
    // Sin copia, el Auto-Fetch propone por giro (9 % y 9 × 1.2) y los plazos son los de siempre, no los 9 días de AMEX de A.
    await autoFetch()
    expect(enPantalla()).toEqual([9, 9, 9, 9, 0, 0, 1, 1, 3, 3, 2, 10.8, 10.8, 10.8, 10.8, 0, 0])
  })

  it('de A a C, que sólo tiene tarifa: los costos y los plazos de A no se quedan', async () => {
    red.configs.C = red.configs.B
    red.tarifas.C = [tasas(0.04)]
    await hastaCobros()
    await clic('Copiar de otro venue')
    await elegir('A')
    await clic('Cambiar')
    await elegir('C')
    expect(enPantalla()).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 3, 3, 2, 4, 4, 4, 4, 0, 0])
    expect(ultimoAviso()?.title).toBe('Se copió una parte')
  })

  it('si la primera sucursal contesta después de la segunda, gana la segunda', async () => {
    let suelta!: (v: unknown) => void
    const config = red.configs.A
    red.configs.A = new Promise(r => (suelta = r))
    red.configs.C = red.configs.B
    red.tarifas.C = [tasas(0.04)]
    await hastaCobros()
    await clic('Copiar de otro venue')
    await clic('Sucursal A')
    await clic('Cambiar')
    await elegir('C')
    suelta(config)
    await new Promise(r => setTimeout(r, 20))
    expect(screen.getByText('Copiado de: Sucursal C')).toBeInTheDocument()
    expect(enPantalla()).toContain(4)
    expect(enPantalla()).not.toContain(9)
    expect(red.avisos).toHaveLength(1)
  })

  it('de una sucursal de otro procesador copia la tarifa, no su costo ni sus plazos', async () => {
    await hastaCobros()
    await clic('Copiar de otro venue')
    await elegir('D')
    expect(enPantalla()).toContain(8)
    expect(enPantalla()).not.toContain(7)
    expect(ultimoAviso()).toMatchObject({ title: 'Se copió una parte', description: expect.stringContaining('costos de Blumon') })
  })
})
