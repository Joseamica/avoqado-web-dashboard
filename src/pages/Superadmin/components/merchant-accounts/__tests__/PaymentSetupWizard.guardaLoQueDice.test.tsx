/**
 * El «Wizard de Pagos» guarda lo que dice (na86e4ce, 27-dic-2026). Antes: «Configuración guardada» aunque una terminal no
 * aceptara la cuenta (y le quitaba la que tenía); los costos de la 2.ª y 3.ª cuenta no se escribían; cambiar el plazo de una
 * tarjeta pisaba el corte y el tipo de días de las demás con los de débito; y un costo programado se mostraba como el de hoy.
 * Los pasos son los de verdad; sólo se fingen los servicios.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  llamadas: [] as Array<[string, ...any[]]>,
  resumen: null as any,
  costos: {} as Record<string, unknown[]>,
  /** Los plazos de cada cuenta; `null` = la lectura falla. */
  plazos: {} as Record<string, unknown[] | null>,
  /** Cuentas cuyo costo no se puede leer. */
  costoIlegible: new Set<string>(),
  /** Escritura que el servidor SÍ hace, pero cuya respuesta no llega. */
  pierde: null as string | null,
  /** Si está, la próxima alta de costo espera a que se resuelva. */
  espera: null as Promise<void> | null,
  /** Si están, esa lectura espera a que se resuelvan. */
  esperaResumen: null as Promise<void> | null,
  esperaPlazos: null as Promise<void> | null,
  /** Procesador de cada cuenta (Blumon si no se dice). */
  proveedor: {} as Record<string, string>,
  /** Lo que el servidor contesta en `errors` (con 200) al asignar terminales a una cuenta. */
  terminalesConError: {} as Record<string, string[]>,
  /** Nombre de la escritura que falla la próxima vez. */
  falla: null as string | null,
  /** Lo que cambia en el servidor cuando llega esa escritura. */
  alEscribir: {} as Record<string, () => void>,
  cerrado: 0,
  /** La lista de cuentas no se puede leer. */
  sinCuentas: false,
  /** El candado de posiciones pide confirmar la próxima vez. */
  pideConfirmar: false,
  /** Las posiciones que manda el candado (si no, la terciaria que se vacía) y lo que se le reenvía ya confirmado. */
  posiciones: null as any[] | null,
  confirmado: [] as any[],
  /** El resumen de la organización no se puede leer. */
  sinRed: false,
  avisos: [] as Array<{ title?: string; description?: string; variant?: string }>,
}))

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => red.avisos.push(t) }) }))
vi.mock('@/services/paymentProvider.service', () => {
  const anota =
    (nombre: string, respuesta: (...a: any[]) => unknown = () => ({ id: `${nombre}-id` })) =>
    async (...args: any[]) => {
      red.llamadas.push([nombre, ...args])
      red.alEscribir[nombre]?.()
      if (red.falla === nombre) {
        red.falla = null
        throw new Error('Network Error')
      }
      const r = await respuesta(...args)
      if (red.pierde === nombre) {
        red.pierde = null
        throw new Error('Network Error')
      }
      return r
    }
  return {
    paymentProviderAPI: {
      getPaymentSetupSummary: async () => {
        await red.esperaResumen
        if (red.sinRed) throw new Error('Network Error')
        return red.resumen
      },
      getAllPaymentProviders: async () => [
        { id: 'prov-blumon', code: 'BLUMON' },
        { id: 'prov-angel', code: 'ANGELPAY' },
      ],
      getMerchantAccountsList: async () => {
        if (red.sinCuentas) throw new Error('Network Error')
        return [1, 2, 3].map(n => ({ id: `acc-${n}`, displayName: `Cuenta ${n}`, providerId: red.proveedor[`acc-${n}`] ?? 'prov-blumon' }))
      },
      getProviderCostStructures: async ({ merchantAccountId }: any) => {
        if (red.costoIlegible.has(merchantAccountId)) throw new Error('Network Error')
        return red.costos[merchantAccountId] ?? []
      },
      batchAssignTerminals: anota('batchAssignTerminals', (id: string, t: string[]) => {
        const errors = red.terminalesConError[id] ?? []
        return { attached: t.length - errors.length, alreadyAttached: 0, errors }
      }),
      removeMerchantFromTerminal: anota('removeMerchantFromTerminal'),
      updateProviderCostStructure: anota('updateProviderCostStructure'),
      createProviderCostStructure: anota('createProviderCostStructure', async (d: any) => {
        await red.espera
        const creado = { ...d, id: `nuevo-${d.merchantAccountId}`, effectiveFrom: '2026-01-02T00:00:00.000Z', effectiveTo: null }
        red.costos[d.merchantAccountId] = [creado, ...(red.costos[d.merchantAccountId] ?? [])]
        return creado
      }),
    },
  }
})
vi.mock('@/services/superadmin-organizations.service', () => ({
  setOrganizationPaymentConfig: async (_org: string, d: any) => {
    red.confirmado.push(d.positionConfirmations)
    if (red.pideConfirmar) {
      red.pideConfirmar = false
      throw pideConfirmar()
    }
    return { success: true }
  },
  setOrganizationPricing: async (...a: any[]) => {
    red.llamadas.push(['setOrganizationPricing', ...a])
    return { success: true }
  },
  getOrganizationById: async () => ({ venues: red.resumen.venues }),
}))
vi.mock('@/services/settlementConfiguration.service', () => ({
  getSettlementConfigurations: async ({ merchantAccountId }: any) => {
    await red.esperaPlazos
    const plazos = red.plazos[merchantAccountId]
    if (plazos === null) throw new Error('Network Error')
    return plazos ?? []
  },
  bulkCreateSettlementConfigurations: async (d: any) => {
    red.llamadas.push(['bulkCreateSettlementConfigurations', d])
    red.alEscribir.bulkCreateSettlementConfigurations?.()
    if (red.falla === 'bulkCreateSettlementConfigurations') {
      red.falla = null
      throw new Error('Network Error')
    }
    return []
  },
}))
vi.mock('../wizard-steps/MerchantStep', () => ({
  MerchantStep: ({ dispatch, allMerchants, onCreando }: any) => [
    <button key="creando" onClick={() => onCreando(true)}>
      creando cuenta
    </button>,
    <button key="creada" onClick={() => onCreando(false)}>
      cuenta creada
    </button>,
    <button key="conectada" onClick={() => onCreando(false, { id: 'acc-3', terminalIds: ['term-1', 'de-otra-organizacion'] })}>
      cuenta creada y conectada
    </button>,
    ...allMerchants.flatMap((m: any) => [
      <button
        key={m.id}
        onClick={() => dispatch({ type: 'SET_PRIMARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m } })}
      >
        principal {m.id}
      </button>,
      <button
        key={`${m.id}-sola`}
        onClick={() => {
          dispatch({ type: 'SET_PRIMARY_MERCHANT', merchant: { mode: 'existing', merchantId: m.id, merchant: m } })
          dispatch({ type: 'SET_SECONDARY_MERCHANT', merchant: null })
          dispatch({ type: 'SET_TERTIARY_MERCHANT', merchant: null })
        }}
      >
        sólo {m.id}
      </button>,
    ]),
  ],
}))

import { PaymentSetupWizard } from '../PaymentSetupWizard'

const pideConfirmar = () =>
  new AxiosError('400', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 400,
    statusText: 'Bad Request',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: {
      code: 'CONFIRMAR_POSICION',
      details: {
        positions: red.posiciones ?? [
          {
            slot: 'TERTIARY',
            label: 'Terciaria',
            accountChanges: true,
            currentAccount: { id: 'acc-3', name: 'Cuenta 3', providerCode: 'BLUMON' },
            nextAccount: null,
            pricing: null,
            pricingFingerprint: 'SIN_TARIFA',
            inheritingTerminals: { total: 1, byBrand: { PAX: 1 }, losingAccount: 1 },
            needs: { previousAccountId: true, nextAccountId: false, rate: false, inheritingTerminals: true },
            problems: ['FALTA_TERMINALES'],
          },
        ],
      },
    },
  })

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
    primaryAccount: { id: 'acc-1', costStructures: [costo('cs-1', 1.5)], settlementConfigs: [] },
    secondaryAccount: { id: 'acc-2', costStructures: [costo('cs-2', 1.6)], settlementConfigs: [] },
    tertiaryAccount: { id: 'acc-3', costStructures: [], settlementConfigs: [] },
  },
  terminals: [] as any[],
  pricingStructures: [{ ...costo('org', 2.2), accountType: 'PRIMARY' }],
  venues: [],
  venuePricingStructures: [],
})

async function abrir({ esperar = true, client = new QueryClient({ defaultOptions: { queries: { retry: false } } }) } = {}) {
  const pantalla = render(
    <QueryClientProvider client={client}>
      <PaymentSetupWizard open onClose={() => (red.cerrado += 1)} context={{ organizationId: 'org-1', orgName: 'Org Uno' }} />
    </QueryClientProvider>,
  )
  const guardar = await screen.findByRole('button', { name: /Guardar/ })
  if (esperar) await waitFor(() => expect(guardar).not.toBeDisabled())
  return pantalla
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
/** Tras un error: regresó al primer paso con lo que el servidor tiene, y ya deja guardar. */
const releido = async () => {
  await screen.findByText('principal acc-1')
  await waitFor(() => expect(screen.getByRole('button', { name: /Guardar/ })).not.toBeDisabled())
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
  red.pierde = null
  red.sinRed = red.sinCuentas = false
  red.cerrado = 0
  red.pideConfirmar = false
  red.posiciones = null
  red.confirmado.length = 0
  red.alEscribir = {}
  red.espera = red.esperaResumen = red.esperaPlazos = null
  red.proveedor = {}
  red.costoIlegible.clear()
  red.plazos = { 'acc-1': PLAZOS }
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
      { ...T2, brand: 'PAX', assignedMerchantIds: ['acc-1', 'acc-vieja'] },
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

  // Codex r1, H1-H5.
  it('H1: una cuenta que ya no está elegida se quita sólo si la terminal queda con una de las elegidas; si no, la conserva y lo dice', async () => {
    red.resumen.terminals = [
      { ...T1, serialNumber: 'S-1', assignedMerchantIds: ['acc-1', 'acc-vieja'] },
      { ...T2, serialNumber: 'S-2', assignedMerchantIds: ['acc-angel'] },
    ]
    await abrir()
    const aviso = await guardar()
    expect(hechas('removeMerchantFromTerminal')).toEqual([['removeMerchantFromTerminal', 'acc-vieja', 'term-1']])
    expect(aviso.description).toContain('Barra (serie S-2)')
    expect(aviso.description).toContain('Se dejó la cuenta que ya tenían')
  })

  it('r3 #1: si falló asignarle la cuenta nueva, el siguiente «Guardar» no le quita la única que tiene', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-vieja'] }]
    await abrir()
    await ir('Terminales')
    fireEvent.click(within(screen.getByText('Cuenta 1').closest('.rounded-2xl') as HTMLElement).getByRole('checkbox'))
    red.falla = 'batchAssignTerminals'
    expect((await guardar()).title).toBe('Error al guardar')
    await releido()
    expect((await guardar()).description).toContain('Se dejó la cuenta que ya tenían')
    expect(hechas('removeMerchantFromTerminal')).toEqual([])
  })

  it('r3 #5: si una cuenta entra y otra no, no dice que nada cambió, y las casillas quedan como el servidor', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1'] }]
    await abrir()
    await ir('Terminales')
    const casilla = (n: number) => within(screen.getByText(`Cuenta ${n}`).closest('.rounded-2xl') as HTMLElement).getByRole('checkbox')
    fireEvent.click(casilla(2))
    fireEvent.click(casilla(3))
    red.terminalesConError = { 'acc-3': ['Error asignando terminal term-1: Cannot assign'] }
    red.alEscribir.batchAssignTerminals = () => {
      red.resumen = { ...red.resumen, terminals: [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-2'] }] }
    }
    const { description } = await guardar()
    expect(description).toContain('Conservan las cuentas que ya tenían')
    expect(description).not.toContain('no cambiaron')
    await releido()
    await ir('Terminales')
    expect([1, 2, 3].map(n => (casilla(n) as HTMLElement).getAttribute('data-state'))).toEqual(['checked', 'checked', 'unchecked'])
  })

  it('r4 #1: si la única cuenta elegida que tiene no funciona en su marca, no le quita la que sí le sirve', async () => {
    red.proveedor = { 'acc-1': 'prov-angel' }
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-vieja'] }] // PAX con una de AngelPay y una de Blumon
    await abrir()
    const { description } = await guardar()
    expect(description).toContain('Se dejó la cuenta que ya tenían')
    expect(description).toContain('no les queda ninguna de las cuentas elegidas que funcione en su marca') // sí tiene una elegida (r5 #4)
    expect(hechas('removeMerchantFromTerminal')).toEqual([])
  })

  it('r4 #4: la cuenta que ya se quitó de la terminal no vuelve a ponerse al elegirla después', async () => {
    red.resumen.config = { primaryAccountId: 'acc-1', primaryAccount: red.resumen.config.primaryAccount }
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-2'] }]
    red.alEscribir.removeMerchantFromTerminal = () => {
      red.resumen = { ...red.resumen, terminals: [{ ...T1, assignedMerchantIds: ['acc-1'] }] }
    }
    await abrir()
    await guardar()
    await releido()
    fireEvent.click(screen.getByRole('button', { name: 'principal acc-2' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar/ })).toBeEnabled())
    await guardar()
    expect(hechas('batchAssignTerminals').map(([, cuenta]) => cuenta)).toEqual(['acc-1'])
  })

  it('dar de alta una cuenta aquí, que el servidor conecta solo a su terminal, no cuenta como cambio de alguien más', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1'] }]
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'creando cuenta' }))
    red.resumen = { ...red.resumen, terminals: [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-3'] }] }
    fireEvent.click(screen.getByRole('button', { name: 'cuenta creada y conectada' }))
    await ir('Terminales')
    const cuenta3 = screen.getByText('Cuenta 3').closest('.rounded-2xl') as HTMLElement
    expect(within(cuenta3).getByRole('checkbox')).toBeChecked()
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('removeMerchantFromTerminal')).toEqual([])
  })

  it('H2: si algo falla después, también dice qué terminal no entró', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-2'] }]
    red.terminalesConError = { 'acc-2': ['Error asignando terminal term-1: Cannot assign ANGELPAY merchant acc-2 to PAX terminal term-1'] }
    red.falla = 'updateProviderCostStructure'
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    const aviso = await guardar()
    expect(aviso.title).toBe('Error al guardar')
    expect(aviso.description).toContain('Caja no quedó con Cuenta 2')
  })

  it('H3: con dos terminales del mismo nombre, el aviso dice la serie de la que no entró', async () => {
    red.resumen.terminals = [
      { ...T1, serialNumber: 'S-1', assignedMerchantIds: ['acc-1'] },
      { ...T1, id: 'term-9', serialNumber: 'S-9', assignedMerchantIds: ['acc-1'] },
    ]
    red.terminalesConError = { 'acc-1': ['Error asignando terminal term-9: sin conexión'] }
    await abrir()
    const { description } = await guardar()
    expect(description).toContain('S-9')
    expect(description).not.toContain('S-1')
  })

  it('H4: lo que sí se asignó en un guardado que falló se ve y se puede quitar en el siguiente', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1'] }]
    await abrir()
    await ir('Terminales')
    const enCuenta2 = () => within(screen.getByText('Cuenta 2').closest('.rounded-2xl') as HTMLElement).getByRole('checkbox')
    fireEvent.click(enCuenta2())
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    red.falla = 'updateProviderCostStructure'
    red.alEscribir.batchAssignTerminals = () => {
      red.resumen = { ...red.resumen, terminals: [{ ...T1, assignedMerchantIds: ['acc-1', 'acc-2'] }] } // la terminal sí quedó
    }
    expect((await guardar()).title).toBe('Error al guardar')
    await releido()
    await ir('Terminales')
    expect(enCuenta2()).toBeChecked()
    fireEvent.click(enCuenta2())
    await guardar()
    expect(hechas('removeMerchantFromTerminal')).toEqual([['removeMerchantFromTerminal', 'acc-2', 'term-1']])
  })

  it('H5: «Limpiar» desmarca lo que va a quitar', async () => {
    red.resumen.terminals = [{ ...T1, assignedMerchantIds: ['acc-1'] }]
    await abrir()
    await ir('Terminales')
    const cuenta1 = within(screen.getByText('Cuenta 1').closest('.rounded-2xl') as HTMLElement)
    expect(cuenta1.getByRole('checkbox')).toBeChecked()
    fireEvent.click(cuenta1.getByRole('button', { name: 'Limpiar' }))
    expect(cuenta1.getByRole('checkbox')).not.toBeChecked()
    fireEvent.click(cuenta1.getByRole('checkbox'))
    expect(cuenta1.getByRole('checkbox')).toBeChecked()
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
      [
        'updateProviderCostStructure',
        'cs-2',
        expect.objectContaining({ debitRate: expect.closeTo(0.019, 10), includesTax: false, taxRate: 0.16 }),
      ],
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
    await releido()
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('createProviderCostStructure')).toEqual([])
  })

  // Codex r1, H6-H10.
  const tarjetaDe = async (nombre: string) => (await screen.findByText(nombre)).closest('.rounded-2xl') as HTMLElement

  it('H6: marcar y desmarcar el IVA de una cuenta sin costo no crea uno en ceros', async () => {
    await abrir()
    await ir('Costos')
    await debitoDe('Cuenta 3')
    const iva = () => screen.getAllByRole('checkbox')[2]
    fireEvent.click(iva())
    fireEvent.click(iva())
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('createProviderCostStructure')).toEqual([])
  })

  it('H7: si no se pudo leer el costo de una cuenta, lo dice y no deja capturar encima', async () => {
    red.costoIlegible.add('acc-3')
    await abrir()
    await ir('Costos')
    const tarjeta = await tarjetaDe('Cuenta 3')
    await within(tarjeta).findByText(/No pudimos leer el costo/)
    expect(within(tarjeta).queryAllByRole('spinbutton')).toHaveLength(0)
    red.costoIlegible.clear()
    red.costos['acc-3'] = [costo('cs-3', 1.4)]
    fireEvent.click(within(tarjeta).getByRole('button', { name: 'Reintentar' }))
    expect((await debitoDe('Cuenta 3')).value).toBe('1.4')
  })

  it('H7b: si al crear ya hay un costo que la pantalla no leyó, no lo reemplaza', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    red.costos['acc-3'] = [costo('de-otra-persona', 1.4)]
    expect((await guardar()).title).toBe('No se guardó nada')
    expect(hechas('createProviderCostStructure')).toEqual([])
    expect(hechas('updateProviderCostStructure')).toEqual([])
  })

  it('H8: si se pierde la respuesta del alta, al releer se ve el costo que sí quedó y otro «Guardar» no crea otro', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    red.pierde = 'createProviderCostStructure'
    const aviso = await guardar()
    expect(aviso.title).toBe('Error al guardar')
    expect(aviso.description).toContain('el costo de Cuenta 3')
    await releido()
    await ir('Costos')
    await waitFor(async () => expect((await debitoDe('Cuenta 3')).value).toBe('2.1'))
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('createProviderCostStructure')).toHaveLength(1)
    expect(red.costos['acc-3']).toHaveLength(1)
  })

  it('H9: tras un error, lo que no quedó ya no está en pantalla ni se manda; al capturarlo otra vez sólo se escribe eso', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    red.falla = 'createProviderCostStructure'
    await guardar()
    await releido()
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('createProviderCostStructure')).toHaveLength(1)
    await ir('Costos')
    expect((await debitoDe('Cuenta 3')).value).toBe('')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    await guardar()
    expect(hechas('updateProviderCostStructure')).toEqual([])
    expect(hechas('createProviderCostStructure')).toHaveLength(2)
  })

  it('tras un error enseña lo que otra persona cambió mientras tanto, y guardar no se lo pisa', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    red.falla = 'updateProviderCostStructure'
    const deOtra = [costo('cs-1', 1.4)]
    red.alEscribir.updateProviderCostStructure = () => {
      red.costos['acc-1'] = deOtra
      red.resumen = organizacion()
      red.resumen.config.primaryAccount.costStructures = deOtra
    }
    await guardar()
    await releido()
    await ir('Costos')
    expect((await debitoDe('Cuenta 1')).value).toBe('1.4')
    await guardar()
    expect(hechas('updateProviderCostStructure')).toHaveLength(1) // sólo el intento que falló
  })

  it('si tras el error tampoco se puede leer, no deja guardar encima; «Reintentar» la trae', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '1.7' } })
    red.falla = 'updateProviderCostStructure'
    red.sinRed = true
    await guardar()
    await screen.findByText(/No pudimos leer la configuración/)
    expect(screen.getByRole('button', { name: /Guardar/ })).toBeDisabled()
    red.sinRed = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await releido()
  })

  it('H10: mientras guarda no se puede editar (antes el cambio desaparecía)', async () => {
    let soltar = () => {}
    red.espera = new Promise<void>(r => (soltar = r))
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar/ }))
    })
    expect(await debitoDe('Cuenta 3')).toBeDisabled()
    await act(async () => soltar())
    await waitFor(() => expect(red.avisos).toHaveLength(1))
    expect(await debitoDe('Cuenta 3')).toBeEnabled()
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
    red.plazos['acc-1'] = PLAZOS.filter(p => p.cardType !== 'OTHER')
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('Crédito'), { target: { value: '2' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[0][1].configs.map((c: any) => c.cardType)).toEqual(['CREDIT', 'OTHER'])

    await ir('Cuentas')
    fireEvent.click(screen.getByRole('button', { name: 'principal acc-2' }))
    await ir('Liquidación')
    await screen.findByText('Crédito') // los plazos de la otra cuenta tardan en llegar
    fireEvent.change(diasDe('Crédito'), { target: { value: '4' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[1][1]).toMatchObject({ merchantAccountId: 'acc-2' })
    expect(hechas('bulkCreateSettlementConfigurations')[1][1].configs).toHaveLength(5)
  })

  // Codex r1, H11-H12.
  it('H11: al cambiar la principal enseña los plazos de ESA cuenta y sólo escribe lo que se cambió', async () => {
    red.plazos['acc-3'] = PLAZOS.map(p => ({
      ...p,
      settlementDayType: 'CALENDAR_DAYS',
      cutoffTime: '18:00',
      cutoffTimezone: 'America/Tijuana',
    }))
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'sólo acc-3' }))
    await ir('Liquidación')
    await waitFor(() => expect(document.querySelector('input[type="time"]')).toHaveValue('18:00'))
    fireEvent.change(diasDe('Débito'), { target: { value: '6' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations').map(([, d]) => d)).toEqual([
      expect.objectContaining({
        merchantAccountId: 'acc-3',
        configs: [
          {
            cardType: 'DEBIT',
            settlementDays: 6,
            settlementDayType: 'CALENDAR_DAYS',
            cutoffTime: '18:00',
            cutoffTimezone: 'America/Tijuana',
          },
        ],
      }),
    ])
  })

  it('H11b: si no se pudieron leer los plazos, lo dice, no deja editarlos y «Guardar» no los toca', async () => {
    red.plazos['acc-1'] = null
    await abrir()
    await ir('Liquidación')
    await screen.findByText(/No pudimos leer los plazos/)
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0)
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')).toEqual([])
  })

  it('H12b: si los plazos fallan a medias, enseña los que quedaron y sólo se manda lo que se captura otra vez', async () => {
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('Débito'), { target: { value: '2' } })
    fireEvent.change(diasDe('Crédito'), { target: { value: '4' } })
    red.falla = 'bulkCreateSettlementConfigurations'
    red.alEscribir.bulkCreateSettlementConfigurations = () => {
      red.plazos['acc-1'] = [plazo('DEBIT', 2), ...PLAZOS.filter(p => p.cardType !== 'DEBIT')] // sólo entró débito
    }
    expect((await guardar()).description).toContain('los plazos')
    await releido()
    await ir('Liquidación')
    expect([diasDe('Débito').value, diasDe('Crédito').value]).toEqual(['2', '1'])
    fireEvent.change(diasDe('Crédito'), { target: { value: '4' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[1][1].configs.map((c: any) => c.cardType)).toEqual(['CREDIT'])
  })

  it('H12: editar débito no pisa el plazo programado de AMEX', async () => {
    red.plazos['acc-1'] = [plazo('AMEX', 7, { effectiveFrom: FUTURO }), ...PLAZOS.filter(p => p.cardType !== 'AMEX')]
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('Débito'), { target: { value: '2' } })
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')[0][1].configs.map((c: any) => c.cardType)).toEqual(['DEBIT'])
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

// Codex r4 #2 y #3: el formulario manda registros completos; guardar sobre una lectura vieja le regresaba lo suyo a la otra persona.
describe('Wizard de Pagos · otra persona lo cambió mientras estaba abierto', () => {
  const nadaSeEscribio = async () => {
    const aviso = await guardar()
    expect(aviso.title).toBe('No se guardó nada')
    expect(aviso.variant).toBe('destructive')
    expect(red.llamadas).toEqual([])
    await releido()
  }

  it('el crédito de una cuenta: no se escribe nada, se ve lo suyo y al recapturar se conserva', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 2'), { target: { value: '2.4' } })
    const deOtra = [costo('cs-2', 1.6, { creditRate: '0.033', monthlyFee: '76' })]
    red.costos['acc-2'] = deOtra
    red.resumen = organizacion()
    red.resumen.config.secondaryAccount.costStructures = deOtra
    await nadaSeEscribio()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 2'), { target: { value: '2.4' } })
    expect((await guardar()).title).toBe('Configuración guardada')
    expect(hechas('updateProviderCostStructure')).toEqual([
      [
        'updateProviderCostStructure',
        'cs-2',
        expect.objectContaining({ debitRate: expect.closeTo(0.024, 10), creditRate: expect.closeTo(0.033, 10), monthlyFee: 76 }),
      ],
    ])
  })

  it('r5 #1: también si lo cambió mientras el diálogo de confirmar estaba abierto', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 2'), { target: { value: '2.4' } })
    red.pideConfirmar = true
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar/ }))
    })
    await screen.findByText('Confirma el cambio de cuenta')
    red.costos['acc-2'] = [costo('cs-2', 1.6, { creditRate: '0.033' })]
    fireEvent.click(screen.getByRole('checkbox', { name: 'Entiendo lo de las terminales' }))
    await act(async () => {
      fireEvent.click(screen.getByTestId('position-confirm-ok'))
    })
    await waitFor(() => expect(red.avisos.map(a => a.title)).toEqual(['No se guardó nada']))
    expect(red.llamadas).toEqual([])
  })

  it('r6: si la revisión de antes no se puede leer, lo dice así y no culpa a las cuentas', async () => {
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 2'), { target: { value: '2.4' } })
    red.sinRed = true
    expect(await guardar()).toMatchObject({
      title: 'No se guardó nada',
      description: expect.stringMatching(/^No pudimos revisar lo que hay ahora/),
    })
    expect(red.llamadas).toEqual([])
  })

  it('r5 #2: al reabrir el asistente, «Costos» enseña lo de ahora y no lo que quedó en memoria', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const primera = await abrir({ client })
    fireEvent.click(screen.getByRole('button', { name: 'sólo acc-3' }))
    red.costos['acc-3'] = [costo('cs-3', 1.4)]
    await ir('Costos')
    expect((await debitoDe('Cuenta 3')).value).toBe('1.4')
    primera.unmount()
    await act(() => new Promise(r => setTimeout(r, 10)))
    red.costos['acc-3'] = [costo('cs-3', 2.2)]
    await abrir({ client })
    fireEvent.click(screen.getByRole('button', { name: 'sólo acc-3' }))
    await ir('Costos')
    expect((await debitoDe('Cuenta 3')).value).toBe('2.2')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.5' } })
    expect((await guardar()).title).toBe('Configuración guardada')
  })

  it('el plazo de crédito', async () => {
    red.plazos['acc-1'] = [plazo('DEBIT', 1)]
    await abrir()
    await ir('Liquidación')
    fireEvent.change(diasDe('Débito'), { target: { value: '5' } })
    red.plazos['acc-1'] = [plazo('DEBIT', 1), plazo('CREDIT', 7)]
    await nadaSeEscribio()
    await ir('Liquidación')
    expect(diasDe('Crédito').value).toBe('7')
  })

  it('la tarifa de la organización o las cuentas de una terminal', async () => {
    red.resumen.terminals = [{ id: 'term-1', name: 'Caja', type: 'TPV_ANDROID', brand: 'PAX', assignedMerchantIds: ['acc-1'] }]
    await abrir()
    red.resumen = { ...red.resumen, pricingStructures: [{ ...costo('org-2', 2.9), accountType: 'PRIMARY' }] }
    await nadaSeEscribio()
    red.resumen = { ...red.resumen, terminals: [{ ...red.resumen.terminals[0], assignedMerchantIds: ['acc-1', 'acc-2'] }] }
    await nadaSeEscribio()
  })
})

it('r4 #5: «Resumen» enseña la tarifa que va a crear aunque la cuenta no tenga costo', async () => {
  red.resumen.config.primaryAccount.costStructures = []
  red.costos['acc-1'] = []
  red.resumen.pricingStructures = []
  await abrir()
  await ir('Resumen')
  const debito = () => (screen.getByText('Débito').closest('.grid') as HTMLElement).textContent
  expect(debito()).toBe('Débito—2.20%—')
  await ir('Costos') // siembra ceros
  await debitoDe('Cuenta 1')
  await ir('Resumen')
  expect(debito()).toBe('Débito—2.20%—') // r5 #3: no «0.00%» con un margen inventado
  await guardar()
  expect(hechas('setOrganizationPricing')[0][2]).toMatchObject({ debitRate: expect.closeTo(0.022, 10) })
})

// hz:a2645786:D5: el candado contesta con la tarifa de HOY, y la capturada se escribe después: se confirmaba 2.20 % y quedaba 3.70 %.
describe('Wizard de Pagos · la tarifa que se confirma es la que va a quedar', () => {
  const posicion = (slot: string, debitRate: number | null, extra: Record<string, unknown> = {}) => ({
    slot,
    label: slot === 'PRIMARY' ? 'Principal' : 'Secundaria',
    accountChanges: true,
    currentAccount: { id: 'acc-1', name: 'Cuenta 1', providerCode: 'BLUMON' },
    nextAccount: { id: 'acc-2', name: 'Cuenta 2', providerCode: 'BLUMON' },
    pricing: debitRate && {
      id: `org-${slot}`,
      source: 'organization',
      effectiveFrom: '2026-01-01T18:00:00.000Z',
      debitRate,
      creditRate: 0.018,
      amexRate: 0.03,
      internationalRate: 0.03,
      includesTax: false,
      taxRate: 0.16,
      fixedFeePerTransaction: null,
      monthlyServiceFee: null,
    },
    pricingFingerprint: `huella-${slot}`,
    venuesWithOwnRate: { total: 0, sample: [] },
    inheritingTerminals: { total: 0, byBrand: {}, losingAccount: 0 },
    needs: { previousAccountId: true, nextAccountId: false, rate: true, inheritingTerminals: false },
    problems: ['FALTA_TARIFA'],
    ...extra,
  })
  const capturaDebito = async (valor: string) => {
    await ir('Pricing')
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: valor } })
  }
  /** Toca «Guardar» y devuelve el diálogo que pide confirmar. */
  const pregunta = async (...posiciones: unknown[]) => {
    red.pideConfirmar = true
    red.posiciones = posiciones
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar/ }))
    })
    return (await screen.findByText('Confirma el cambio de cuenta')).closest('[role=dialog]') as HTMLElement
  }
  const confirma = async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'La tarifa es la correcta' }))
    await act(async () => {
      fireEvent.click(screen.getByTestId('position-confirm-ok'))
    })
    await waitFor(() => expect(red.avisos.map(a => a.title)).toEqual(['Configuración guardada']))
  }

  it('si se cambió en el mismo guardado, enseña la capturada (con su IVA), sólo en la principal, y confirma la misma huella', async () => {
    await abrir()
    await capturaDebito('3.7')
    fireEvent.click(screen.getByRole('checkbox')) // de «más IVA» a IVA incluido
    const dialogo = await pregunta(posicion('PRIMARY', 0.022), posicion('SECONDARY', 0.024))
    expect(dialogo).toHaveTextContent('Débito 3.70 % · Crédito 1.80 % · Amex 3.00 % · Internacional 3.00 % · IVA incluido')
    expect(dialogo).not.toHaveTextContent('2.20 %')
    // El asistente no escribe la tarifa de la secundaria: sigue la del servidor.
    expect(dialogo).toHaveTextContent('Débito 2.40 % · Crédito 1.80 % · Amex 3.00 % · Internacional 3.00 % · más IVA')
    const hoy = new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
    expect(dialogo).toHaveTextContent(`Tarifa que quedaría (de la organización, desde ${hoy})`)
    await confirma()
    expect(red.confirmado[1].PRIMARY).toEqual({ previousAccountId: 'acc-1', rate: { mode: 'KEEP', fingerprint: 'huella-PRIMARY' } })
    expect(hechas('setOrganizationPricing')).toEqual([
      ['setOrganizationPricing', 'org-1', expect.objectContaining({ debitRate: expect.closeTo(0.037, 10), includesTax: true })],
    ])
  })

  it('Codex r1: enseña las dos cuotas, con los decimales que se guardan', async () => {
    await abrir()
    await capturaDebito('3.704')
    const [fija, mensual] = screen.getAllByRole('spinbutton').slice(4, 6)
    fireEvent.change(fija, { target: { value: '0.004' } })
    fireEvent.change(mensual, { target: { value: '1150' } })
    const dialogo = await pregunta(posicion('PRIMARY', 0.022))
    expect(dialogo).toHaveTextContent('Débito 3.70 %')
    expect(dialogo).toHaveTextContent('$0.004 por cobro · $1,150.00 al mes')
    await confirma()
    expect(hechas('setOrganizationPricing')[0][2]).toMatchObject({
      debitRate: expect.closeTo(0.037, 10),
      fixedFeePerTransaction: 0.004,
      monthlyServiceFee: 1150,
    })
  })

  it('Codex r1: si lo capturado se guarda igual que lo vigente, enseña la del servidor y no escribe ninguna', async () => {
    await abrir()
    await capturaDebito('2.204')
    const dialogo = await pregunta(posicion('PRIMARY', 0.022))
    expect(dialogo).toHaveTextContent('desde 1 ene 2026')
    await confirma()
    expect(hechas('setOrganizationPricing')).toEqual([])
  })

  it('si no se cambió, enseña la que manda el servidor y no escribe ninguna', async () => {
    await abrir()
    await ir('Pricing')
    const dialogo = await pregunta(posicion('PRIMARY', 0.022))
    expect(dialogo).toHaveTextContent('Débito 2.20 %')
    expect(dialogo).toHaveTextContent('desde 1 ene 2026')
    await confirma()
    expect(hechas('setOrganizationPricing')).toEqual([])
  })

  it('si la organización no tenía tarifa y se va a crear, la enseña en vez de «no tiene tarifa»', async () => {
    red.resumen.pricingStructures = []
    await abrir()
    await capturaDebito('3.7')
    const dialogo = await pregunta(posicion('PRIMARY', null))
    expect(dialogo).toHaveTextContent('Débito 3.70 %')
    expect(dialogo).not.toHaveTextContent('no tiene tarifa')
  })

  it('si sólo cambió la de una sucursal, la de la organización sigue siendo la del servidor', async () => {
    red.resumen.venues = [{ id: 'v-1', name: 'Sucursal Uno', slug: 'uno' }]
    red.resumen.venuePricingStructures = [{ ...costo('propia', 2.9), accountType: 'PRIMARY', venueId: 'v-1' }]
    await abrir()
    await ir('Sucursales')
    fireEvent.change((await screen.findAllByRole('spinbutton'))[0], { target: { value: '3.7' } })
    const dialogo = await pregunta(posicion('PRIMARY', 0.022, { venuesWithOwnRate: { total: 1, sample: [{ venueId: 'v-1', venueName: 'Sucursal Uno' }] } }))
    expect(dialogo).toHaveTextContent('Débito 2.20 %')
    expect(dialogo).not.toHaveTextContent('3.70 %')
    expect(dialogo).toHaveTextContent('tienen su propia tarifa en esta posición y la conservan: Sucursal Uno')
  })
})

// Codex r2: «Guardar» espera a que todo esté leído, y mientras guarda no se mueve nada.
describe('Wizard de Pagos · no guarda ni dice lo que no leyó', () => {
  const pendiente = () => {
    let soltar!: () => void
    const promesa = new Promise<void>(res => (soltar = res))
    return { promesa, soltar: () => act(async () => soltar()) }
  }
  const boton = () => screen.getByRole('button', { name: /Guardar/ })

  it('N1: no deja guardar mientras llegan los plazos; al llegar, guardar sin editar no los toca', async () => {
    const { promesa, soltar } = pendiente()
    red.esperaPlazos = promesa
    red.plazos['acc-1'] = [plazo('DEBIT', 6, { cutoffTime: '18:00' })]
    await abrir({ esperar: false })
    await screen.findByText('principal acc-1')
    expect(boton()).toBeDisabled()
    await soltar()
    await waitFor(() => expect(boton()).not.toBeDisabled())
    await guardar()
    expect(hechas('bulkCreateSettlementConfigurations')).toEqual([])
  })

  it('N2: mientras no llega la configuración no se puede capturar nada encima', async () => {
    const { promesa, soltar } = pendiente()
    red.esperaResumen = promesa
    await abrir({ esperar: false })
    await act(async () => {})
    expect(screen.queryByText('principal acc-1')).toBeNull()
    expect(boton()).toBeDisabled()
    expect(screen.queryByText('1-3 días')).toBeNull() // los de fábrica no son de esta organización
    await soltar()
    await screen.findByText('principal acc-1')
  })

  it('N3: si no se leyeron los plazos, ni «Resumen» ni el menú enseñan unos', async () => {
    red.plazos['acc-1'] = null
    await abrir()
    expect(screen.queryByText('1-3 días')).toBeNull()
    await ir('Resumen')
    expect(screen.getByText(/No pudimos leer los plazos/)).toBeInTheDocument()
    expect(screen.queryByText(/23:00/)).toBeNull()
  })

  it('N5: una terminal que nunca aceptó la cuenta no sale como que la conserva', async () => {
    red.resumen.terminals = [{ id: 'T9', name: 'Barra', brand: 'NEXGO', type: 'TPV_ANDROID', assignedMerchantIds: [] }]
    red.terminalesConError = { 'acc-2': ['Error asignando terminal T9: Cannot assign'] }
    await abrir()
    await ir('Terminales')
    const cuenta2 = screen.getByText('Cuenta 2').closest('.rounded-2xl') as HTMLElement
    fireEvent.click(within(cuenta2).getByRole('checkbox'))
    expect((await guardar()).title).toBe('Se guardó, pero faltan terminales')
    await ir('Cuentas')
    fireEvent.click(screen.getByRole('button', { name: 'sólo acc-1' }))
    await waitFor(() => expect(boton()).not.toBeDisabled())
    const aviso = await guardar()
    expect(aviso.title).toBe('Configuración guardada')
    expect(aviso.description).not.toContain('Se dejó la cuenta')
  })

  it('N9: mientras se crea una cuenta no se puede guardar', async () => {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'creando cuenta' }))
    expect(boton()).toBeDisabled()
    // r3 #4: con dos altas a la vez, espera a las dos.
    fireEvent.click(screen.getByRole('button', { name: 'creando cuenta' }))
    fireEvent.click(screen.getByRole('button', { name: 'cuenta creada' }))
    expect(boton()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'cuenta creada' }))
    expect(boton()).toBeEnabled()
  })

  it('r3 #2: «Reintentar» llena con lo que hay ahora, no con el resumen que ya había llegado', async () => {
    red.sinCuentas = true
    await abrir({ esperar: false })
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' })
    const nuevo = [costo('cs-1', 1.5, { creditRate: '0.03', monthlyFee: '81' })]
    red.costos['acc-1'] = nuevo
    red.resumen = organizacion()
    red.resumen.config.primaryAccount.costStructures = nuevo
    red.sinCuentas = false
    const { promesa, soltar } = pendiente()
    red.esperaResumen = promesa
    fireEvent.click(reintentar)
    await act(() => new Promise(r => setTimeout(r, 50))) // las cuentas ya llegaron; el resumen no
    expect(boton()).toBeDisabled()
    await soltar()
    await waitFor(() => expect(boton()).toBeEnabled())
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 1'), { target: { value: '2.1' } })
    await guardar()
    expect(hechas('updateProviderCostStructure')[0][2]).toMatchObject({ creditRate: expect.closeTo(0.03, 10), monthlyFee: 81 })
  })

  it('r3 #3: mientras guarda no se puede cerrar', async () => {
    const { promesa, soltar } = pendiente()
    red.espera = promesa
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    await act(async () => {
      fireEvent.click(boton())
    })
    const equis = document.querySelector('[data-tour="bundle-editor-close"]') as HTMLElement
    expect(equis).toBeDisabled()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(red.cerrado).toBe(0)
    await soltar()
    await waitFor(() => expect(equis).toBeEnabled())
    fireEvent.click(equis)
    expect(red.cerrado).toBe(1)
  })

  it('N10: «Resumen» y el menú no anuncian costos ni plazos que no se van a escribir', async () => {
    await abrir()
    await ir('Costos')
    await debitoDe('Cuenta 3') // siembra ceros para la cuenta sin costo
    expect(screen.getByText('2 estructuras')).toBeInTheDocument()
    await ir('Resumen')
    expect(screen.queryByText(/estructuras? de costos$|SettlementConfigurations/)).toBeNull()
    expect(screen.getByText(/sólo se escribe lo que cambiaste y, si la organización no tenía tarifa/)).toBeInTheDocument()
  })

  it('A1: mientras guarda tampoco se cambia de paso', async () => {
    const { promesa, soltar } = pendiente()
    red.espera = promesa
    await abrir()
    await ir('Costos')
    fireEvent.change(await debitoDe('Cuenta 3'), { target: { value: '2.1' } })
    await act(async () => {
      fireEvent.click(boton())
    })
    expect(screen.getByRole('button', { name: /^Resumen/ })).toBeDisabled()
    await soltar()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Resumen/ })).not.toBeDisabled())
  })
})
