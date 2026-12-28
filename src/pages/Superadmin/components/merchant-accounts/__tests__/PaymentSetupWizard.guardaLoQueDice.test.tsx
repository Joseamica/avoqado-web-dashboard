/**
 * El «Wizard de Pagos» guarda lo que dice (na86e4ce, 27-dic-2026). Antes: «Configuración guardada» aunque una terminal no
 * aceptara la cuenta (y le quitaba la que tenía); los costos de la 2.ª y 3.ª cuenta no se escribían; cambiar el plazo de una
 * tarjeta pisaba el corte y el tipo de días de las demás con los de débito; y un costo programado se mostraba como el de hoy.
 * Los pasos son los de verdad; sólo se fingen los servicios.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  llamadas: [] as Array<[string, ...any[]]>,
  resumen: null as any,
  costos: {} as Record<string, unknown[]>,
  /** Lo que el servidor contesta en `errors` (con 200) al asignar terminales a una cuenta. */
  terminalesConError: {} as Record<string, string[]>,
  /** Nombre de la escritura que falla la próxima vez. */
  falla: null as string | null,
  avisos: [] as Array<{ title?: string; description?: string; variant?: string }>,
}))

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => red.avisos.push(t) }) }))
vi.mock('@/services/paymentProvider.service', () => {
  const anota =
    (nombre: string, respuesta: (...a: any[]) => unknown = () => ({ id: `${nombre}-id` })) =>
    async (...args: any[]) => {
      red.llamadas.push([nombre, ...args])
      if (red.falla === nombre) {
        red.falla = null
        throw new Error('Network Error')
      }
      return respuesta(...args)
    }
  return {
    paymentProviderAPI: {
      getPaymentSetupSummary: async () => red.resumen,
      getMerchantAccountsList: async () => [1, 2, 3].map(n => ({ id: `acc-${n}`, displayName: `Cuenta ${n}` })),
      getProviderCostStructures: async ({ merchantAccountId }: any) => red.costos[merchantAccountId] ?? [],
      batchAssignTerminals: anota('batchAssignTerminals', (id: string, t: string[]) => {
        const errors = red.terminalesConError[id] ?? []
        return { attached: t.length - errors.length, alreadyAttached: 0, errors }
      }),
      removeMerchantFromTerminal: anota('removeMerchantFromTerminal'),
      updateProviderCostStructure: anota('updateProviderCostStructure'),
      createProviderCostStructure: anota('createProviderCostStructure', (d: any) => ({ id: `nuevo-${d.merchantAccountId}` })),
    },
  }
})
vi.mock('@/services/superadmin-organizations.service', () => ({
  setOrganizationPaymentConfig: async () => ({ success: true }),
  setOrganizationPricing: async () => ({ success: true }),
  getOrganizationById: async () => ({ venues: [] }),
}))
vi.mock('@/services/settlementConfiguration.service', () => ({
  bulkCreateSettlementConfigurations: async (d: any) => {
    red.llamadas.push(['bulkCreateSettlementConfigurations', d])
    return []
  },
}))
vi.mock('../wizard-steps/MerchantStep', () => ({
  MerchantStep: ({ dispatch, allMerchants }: any) =>
    allMerchants.map((m: any) => (
      <button key={m.id} onClick={() => dispatch({ type: 'SET_PRIMARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m } })}>
        principal {m.id}
      </button>
    )),
}))

import { PaymentSetupWizard } from '../PaymentSetupWizard'

const AYER = '2026-01-01T00:00:00.000Z'
const FUTURO = '2099-01-01T00:00:00.000Z'
const costo = (id: string, debito: number, extra: Record<string, unknown> = {}) => ({
  id,
  active: true,
  debitRate: String(debito / 100),
  creditRate: '0.018',
  amexRate: '0.03',
  internationalRate: '0.03',
  includesTax: false,
  taxRate: '0.16',
  fixedCostPerTransaction: null,
  monthlyFee: null,
  effectiveFrom: AYER,
  effectiveTo: null,
  ...extra,
})
const plazo = (cardType: string, settlementDays: number, extra: Record<string, unknown> = {}) => ({
  cardType,
  settlementDays,
  settlementDayType: 'BUSINESS_DAYS',
  cutoffTime: '23:00',
  cutoffTimezone: 'America/Mexico_City',
  effectiveFrom: AYER,
  effectiveTo: null,
  ...extra,
})
// AMEX tiene su propio corte y cuenta días corridos; internacional, otro corte.
const PLAZOS = [
  plazo('AMEX', 3, { settlementDayType: 'CALENDAR_DAYS', cutoffTime: '20:00' }),
  plazo('CREDIT', 1),
  plazo('DEBIT', 1),
  plazo('INTERNATIONAL', 3, { cutoffTime: '21:00' }),
  plazo('OTHER', 2),
]
const organizacion = () => ({
  config: {
    primaryAccountId: 'acc-1',
    secondaryAccountId: 'acc-2',
    tertiaryAccountId: 'acc-3',
    primaryAccount: { id: 'acc-1', costStructures: [costo('cs-1', 1.5)], settlementConfigs: PLAZOS },
    secondaryAccount: { id: 'acc-2', costStructures: [costo('cs-2', 1.6)], settlementConfigs: [] },
    tertiaryAccount: { id: 'acc-3', costStructures: [], settlementConfigs: [] },
  },
  terminals: [] as any[],
  pricingStructures: [{ ...costo('org', 2.2), accountType: 'PRIMARY' }],
  venues: [],
  venuePricingStructures: [],
})

async function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PaymentSetupWizard open onClose={() => {}} context={{ organizationId: 'org-1', orgName: 'Org Uno' }} />
    </QueryClientProvider>,
  )
  const guardar = await screen.findByRole('button', { name: /Guardar/ })
  await waitFor(() => expect(guardar).not.toBeDisabled())
}
async function ir(paso: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${paso}`) }))
  })
}
/** Toca «Guardar» y devuelve el aviso que ve la persona. */
async function guardar() {
  const antes = red.avisos.length
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }))
  })
  await waitFor(() => expect(red.avisos.length).toBe(antes + 1))
  return red.avisos[red.avisos.length - 1]
}
const hechas = (nombre: string) => red.llamadas.filter(([n]) => n === nombre)
/** La tarjeta de costos de una cuenta y su primer campo (débito). */
const debitoDe = async (nombre: string) => {
  const tarjeta = (await screen.findByText(nombre)).closest('.rounded-2xl') as HTMLElement
  return (await within(tarjeta).findAllByRole('spinbutton'))[0] as HTMLInputElement
}
const diasDe = (tarjeta: string) =>
  within(screen.getByText(tarjeta).closest('.grid') as HTMLElement).getByRole('spinbutton') as HTMLInputElement

beforeEach(() => {
  red.llamadas.length = 0
  red.avisos.length = 0
  red.terminalesConError = {}
  red.falla = null
  red.resumen = organizacion()
  red.costos = { 'acc-1': [costo('cs-1', 1.5)], 'acc-2': [costo('cs-2', 1.6)] }
})

describe('Wizard de Pagos · terminales', () => {
  const T1 = { id: 'term-1', name: 'Caja', type: 'TPV_ANDROID', brand: 'PAX', status: 'ACTIVE' }
  const T2 = { id: 'term-2', name: 'Barra', type: 'TPV_ANDROID', brand: 'NEXGO', status: 'ACTIVE' }

  it('si una terminal no acepta la cuenta, no dice «Configuración guardada»: dice cuál y por qué, y guarda lo demás', async () => {
    red.resumen.terminals = [
      { ...T1, assignedMerchantIds: ['acc-1', 'acc-2'] },
      { ...T2, assignedMerchantIds: ['acc-1'] },
    ]
    red.terminalesConError = {
      'acc-2': ['Error asignando terminal term-1: Cannot assign ANGELPAY merchant acc-2 to PAX terminal term-1'],
    }
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    const aviso = await guardar()
    expect(aviso.title).toBe('Se guardó, pero faltan terminales')
    expect(aviso.variant).toBe('destructive')
    expect(aviso.description).toContain('Caja')
    expect(aviso.description).toContain('Cuenta 2')
    expect(aviso.description).not.toContain('term-1')
    expect(aviso.description).not.toContain('Barra')
    expect(hechas('updateProviderCostStructure')).toHaveLength(1)
  })

  it('a la terminal que no aceptó la cuenta nueva no se le quita la que tenía; a las demás sí', async () => {
    red.resumen.terminals = [
      { ...T1, assignedMerchantIds: ['acc-1', 'acc-vieja'] },
      { ...T2, assignedMerchantIds: ['acc-1', 'acc-vieja'] },
    ]
    red.terminalesConError = { 'acc-1': ['Error asignando terminal term-1: sin conexión'] }
    await abrir()
    await guardar()
    expect(hechas('removeMerchantFromTerminal')).toEqual([['removeMerchantFromTerminal', 'acc-vieja', 'term-2']])
  })

  it('si todas entran, dice «Configuración guardada»', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1'] }]
    await abrir()
    expect((await guardar()).title).toBe('Configuración guardada')
  })
})

describe('Wizard de Pagos · costos de las tres cuentas', () => {
  it('guarda el costo editado de la 2.ª (lo actualiza) y de la 3.ª (lo crea), sin tocar el de la 1.ª; otro «Guardar» no repite', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 2'), { target: { value: '1.9' } })
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    await guardar()
    expect(hechas('updateProviderCostStructure')).toEqual([
      ['updateProviderCostStructure', 'cs-2', expect.objectContaining({ debitRate: expect.closeTo(0.019, 10), includesTax: false, taxRate: 0.16 })],
    ])
    expect(hechas('createProviderCostStructure')).toEqual([
      ['createProviderCostStructure', expect.objectContaining({ merchantAccountId: 'acc-3', debitRate: expect.closeTo(0.021, 10) })],
    ])

    await guardar()
    expect(hechas('updateProviderCostStructure')).toHaveLength(1)
    expect(hechas('createProviderCostStructure')).toHaveLength(1)
  })

  it('tras un «Guardar» que falla, el siguiente no inventa un costo en ceros para la cuenta que no tenía', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    await debitoDe('Cuenta 3')
    red.falla = 'updateProviderCostStructure'
    expect((await guardar()).title).toBe('Error al guardar')
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('createProviderCostStructure')).toEqual([])
  })
})

describe('Wizard de Pagos · plazos por tarjeta', () => {
  it('cambiar sólo AMEX escribe sólo AMEX, con su propio corte y su tipo de días', async () => {
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('AMEX'), { target: { value: '5' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[0][1]).toMatchObject({
      merchantAccountId: 'acc-1',
      configs: [
        {
          cardType: 'AMEX',
          settlementDays: 5,
          settlementDayType: 'CALENDAR_DAYS',
          cutoffTime: '20:00',
          cutoffTimezone: 'America/Mexico_City',
        },
      ],
    })
    expect(hechas('bulkCreateSettlementConfigurations')[0][1].configs).toHaveLength(1)
  })

  it('la pantalla dice cuáles tienen otro corte o cuentan distinto los días', async () => {
    await abrir()
    await ir('Liquidación')
    const amex = within(screen.getByText('AMEX').closest('.grid') as HTMLElement)
    expect(amex.getByText('cal.')).toBeInTheDocument()
    expect(amex.getByText(/corte 20:00/)).toBeInTheDocument()
    expect(within(screen.getByText('Débito').closest('.grid') as HTMLElement).queryByText(/corte/)).toBeNull()
  })

  it('cambiar la hora de corte general sí cambia las cinco, y conserva el tipo de días de cada una', async () => {
    await abrir()
    await ir('Liquidación')
    fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: '22:00' } })
    await guardar()
    const { configs } = hechas('bulkCreateSettlementConfigurations')[0][1]
    expect(configs.map((c: any) => [c.cardType, c.settlementDays, c.settlementDayType, c.cutoffTime])).toEqual([
      ['DEBIT', 1, 'BUSINESS_DAYS', '22:00'],
      ['CREDIT', 1, 'BUSINESS_DAYS', '22:00'],
      ['AMEX', 3, 'CALENDAR_DAYS', '22:00'],
      ['INTERNATIONAL', 3, 'BUSINESS_DAYS', '22:00'],
      ['OTHER', 2, 'BUSINESS_DAYS', '22:00'],
    ])
  })

  it('una tarjeta sin plazo guardado se crea al editar otra; en una cuenta que no es la cargada van las cinco', async () => {
    red.resumen.config.primaryAccount.settlementConfigs = PLAZOS.filter(p => p.cardType !== 'OTHER')
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('Crédito'), { target: { value: '2' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[0][1].configs.map((c: any) => c.cardType)).toEqual(['CREDIT', 'OTHER'])

    await ir('Cuentas')
    fireEvent.click(screen.getByRole('button', { name: 'principal acc-2' }))
    await ir('Liquidación')
    fireEvent.change(diasDe('Crédito'), { target: { value: '4' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[1][1]).toMatchObject({ merchantAccountId: 'acc-2' })
    expect(hechas('bulkCreateSettlementConfigurations')[1][1].configs).toHaveLength(5)
  })
})

describe('Wizard de Pagos · un costo programado no es el de hoy', () => {
  const margenDebito = () => (screen.getByText('Débito').closest('.grid') as HTMLElement).textContent

  it('con uno futuro y el vigente, Costos y Resumen usan el vigente', async () => {
    const lista = [costo('cs-futuro', 9, { effectiveFrom: FUTURO }), costo('cs-1', 1.5)]
    red.resumen.config.primaryAccount.costStructures = lista
    red.costos['acc-1'] = lista
    await abrir()
    await ir('Resumen')
    expect(margenDebito()).toContain('1.50%')
    await ir('Costos')
    expect((await debitoDe('Cuenta 1')).value).toBe('1.5')
    await ir('Resumen')
    expect(margenDebito()).toContain('1.50%')
    await guardar()
    expect(hechas('updateProviderCostStructure')).toEqual([])
  })

  it('si sólo hay uno programado, no lo enseña como el de hoy: avisa desde cuándo rige', async () => {
    const lista = [costo('cs-futuro', 9, { effectiveFrom: FUTURO })]
    red.resumen.config.primaryAccount.costStructures = lista
    red.costos['acc-1'] = lista
    await abrir()
    await ir('Resumen')
    expect(screen.queryByText('9.00%')).toBeNull()
    await ir('Costos')
    expect((await debitoDe('Cuenta 1')).value).toBe('')
    expect(screen.getByText(/Hay un costo programado que empieza el 1 de enero de 2099/)).toBeInTheDocument()
  })
})
