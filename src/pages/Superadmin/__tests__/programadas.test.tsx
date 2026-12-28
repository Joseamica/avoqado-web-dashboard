/**
 * Un costo, un plazo o una tarifa PROGRAMADA para otro día no se enseña ni se edita como la de hoy (hz:a2645786:D4 y D3).
 * Las pantallas, los diálogos y TanStack son de verdad; sólo se finge el servicio.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import es from '@/locales/es/superadmin.json'

const HOY = '2020-01-01T00:00:00.000Z'
const PROGRAMADA = '2999-02-01T00:00:00.000Z'
const FIN_DE_LA_DE_HOY = '2999-01-31T23:59:59.999Z'

const red = vi.hoisted(() => ({
  llamadas: [] as Array<[string, ...any[]]>,
  avisos: [] as Array<{ title?: string; description?: string }>,
  costos: [] as any[],
  tarifas: [] as any[],
  plazos: [] as any[],
  rechazo: null as string | null,
  /** Lo que tarda en llegar la lectura de tarifas. */
  espera: null as Promise<unknown> | null,
}))

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => red.avisos.push(t) }) }))
vi.mock('@/utils/datetime', async original => {
  const real = await original<typeof import('@/utils/datetime')>()
  const enZona = (zona: string) => (iso: string) =>
    new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: zona })
  return { ...real, useVenueDateTime: () => ({ formatDate: enZona('America/Mexico_City'), formatCalendarDate: enZona('UTC') }) }
})
vi.mock('@/api', () => ({ default: { get: async () => ({ data: { data: [{ id: 'v1', name: 'Estética', slug: 'estetica' }] } }) } }))
vi.mock('@/services/paymentProvider.service', () => {
  const anota =
    (nombre: string) =>
    async (...args: any[]) => {
      red.llamadas.push([nombre, ...args])
      if (red.rechazo) throw { response: { data: { message: red.rechazo } } }
      return {}
    }
  return {
    paymentProviderAPI: {
      getProviderCostStructures: async () => red.costos,
      getProviderCostStructuresByMerchantAccount: async () => red.costos,
      getAllMerchantAccounts: async () => [{ id: 'm1', displayName: 'Cuenta 1' }],
      // Como el SERVIDOR: sin pedirlas, las programadas no vienen.
      getVenuePricingStructures: async (filtros?: { includeScheduled?: boolean }) => {
        await red.espera
        return filtros?.includeScheduled ? red.tarifas : []
      },
      getVenuePaymentConfig: async () => null,
      updateProviderCostStructure: anota('editarCosto'),
      createProviderCostStructure: anota('crearCosto'),
      updateVenuePricingStructure: anota('editarTarifa'),
      createVenuePricingStructure: anota('crearTarifa'),
    },
  }
})
vi.mock('@/services/settlementConfiguration.service', async original => ({
  ...(await original<object>()),
  getSettlementConfigurations: async () => red.plazos,
  updateSettlementConfiguration: async (...args: any[]) => {
    red.llamadas.push(['editarPlazo', ...args])
  },
}))

import CostStructures from '../CostStructures'
import VenuePricing from '../VenuePricing'
import { CostStructureDialog } from '../components/merchant-accounts/CostStructureDialog'
import SettlementCard from '../components/merchant-accounts/merchant-setup-panel/cards/SettlementCard'
import { alGuardar, diaDeVigencia, estadosDeVersiones } from '../components/merchant-accounts/vigencia'

const costo = (id: string, creditRate: number, effectiveFrom: string, effectiveTo: string | null = null) => ({
  id,
  merchantAccountId: 'm1',
  effectiveFrom,
  effectiveTo,
  creditRate,
  debitRate: creditRate,
  amexRate: creditRate,
  internationalRate: creditRate,
  active: true,
  merchantAccount: { id: 'm1', displayName: 'Cuenta 1', provider: { id: 'p1', name: 'Procesador' } },
})
const tarifa = (id: string, creditRate: number, effectiveFrom: string, effectiveTo: string | null = null) => ({
  ...costo(id, creditRate, effectiveFrom, effectiveTo),
  venueId: 'v1',
  accountType: 'PRIMARY',
})
const pintar = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

beforeEach(() => {
  // Como las entrega el SERVIDOR: de la más nueva a la más vieja.
  red.costos = [
    costo('programado', 0.09, PROGRAMADA),
    costo('hoy', 0.02, HOY, FIN_DE_LA_DE_HOY),
    costo('viejo', 0.01, '2019-01-01T00:00:00.000Z', '2019-12-31T23:59:59.999Z'),
  ]
  red.tarifas = [
    tarifa('programada', 0.09, PROGRAMADA),
    tarifa('hoy', 0.03, HOY, FIN_DE_LA_DE_HOY),
    tarifa('vieja', 0.01, '2019-01-01T00:00:00.000Z', '2019-12-31T23:59:59.999Z'),
  ]
  red.plazos = []
  red.llamadas = []
  red.avisos = []
  red.rechazo = null
  red.espera = null
})

describe('estadosDeVersiones', () => {
  it('una por grupo rige; la apagada y la que termina antes de empezar no se anuncian', () => {
    const filas = [
      { id: 'muerta', g: 'a', effectiveFrom: PROGRAMADA, effectiveTo: HOY },
      { id: 'futura', g: 'a', effectiveFrom: PROGRAMADA },
      { id: 'apagada', g: 'a', effectiveFrom: '2021-01-01T00:00:00.000Z', active: false },
      { id: 'rige', g: 'a', effectiveFrom: HOY },
      { id: 'encimada', g: 'a', effectiveFrom: '2019-01-01T00:00:00.000Z' },
      { id: 'otra', g: 'b', effectiveFrom: HOY },
    ]
    expect(Object.fromEntries(estadosDeVersiones(filas, f => f.g))).toEqual({
      muerta: 'anterior',
      futura: 'programada',
      apagada: 'anterior',
      rige: 'rige',
      encimada: 'anterior',
      otra: 'rige',
    })
  })
})

describe('qué se guarda al editar la que rige', () => {
  const hoy = diaDeVigencia(new Date().toISOString())
  const manana = new Date(Date.parse(hoy) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const masIva = { effectiveFrom: HOY, taxRate: '0.08', contractReference: 'C-1', volumePenalty: null }

  it('una versión nueva conserva lo que el formulario no enseña; lo que sí manda, gana', () => {
    expect(alGuardar(masIva, { effectiveFrom: manana, creditRate: 0.03 })).toEqual({
      nueva: true,
      datos: { ...masIva, minimumMonthlyVolume: undefined, effectiveFrom: manana, creditRate: 0.03 },
    })
    expect(alGuardar(masIva, { effectiveFrom: hoy, taxRate: '0.16' })).toMatchObject({ nueva: true, datos: { taxRate: '0.16' } })
  })

  it('si ese día ya empieza otra, lo oculto es el de ésa y no el de hoy, se haya guardado en la hora de México o en UTC', () => {
    for (const effectiveFrom of [PROGRAMADA, '2999-02-01T06:00:00.000Z']) {
      const suya = { effectiveFrom, taxRate: '0.16', contractReference: null }
      const { nueva, datos } = alGuardar(masIva, { effectiveFrom: '2999-02-01' }, true, [suya, masIva])
      expect([nueva, datos]).toEqual([true, { taxRate: '0.16', contractReference: null, effectiveFrom: '2999-02-01' }])
    }
  })

  it('corregirle la fecha a otro día que ya pasó edita su fila: el SERVIDOR no acepta altas en el pasado', () => {
    for (const effectiveFrom of ['2020-01-02', '2019-12-31'])
      expect(alGuardar(masIva, { effectiveFrom })).toEqual({ nueva: false, datos: { effectiveFrom } })
  })

  it('sin cambiar el día conserva su instante, también si se guardó de noche (en UTC ya era otro día)', () => {
    const deNoche = { effectiveFrom: '2020-03-02T02:00:00.000Z' }
    expect(diaDeVigencia(deNoche.effectiveFrom)).toBe('2020-03-01')
    expect(alGuardar(deNoche, { effectiveFrom: '2020-03-01T00:00:00.000Z' })).toEqual({ nueva: false, datos: deNoche })
  })

  it('una que no rige se corrige en su fila aunque cambie de día', () => {
    expect(alGuardar({ effectiveFrom: PROGRAMADA }, { effectiveFrom: '2999-03-01' }, false).nueva).toBe(false)
  })
})

describe('Estructuras de costos', () => {
  it('dice cuál rige y cuál está programada, con el día que se eligió', async () => {
    pintar(<CostStructures />)
    const fila = async (texto: string) => within((await screen.findByText(texto)).closest('tr')!)
    ;(await fila('1 feb 2999')).getByText('costStructures.status.scheduled')
    ;(await fila('1 ene 2020')).getByText('costStructures.status.active')
    ;(await fila('1 ene 2019')).getByText('costStructures.status.inactive')
  })

  it('cambiarle la fecha a una posterior a la que rige guarda una versión nueva; si se rechaza, dice la razón del SERVIDOR', async () => {
    red.rechazo = 'Ya hay un costo que empieza en esa fecha'
    pintar(<CostStructures />)
    const fila = (await screen.findByText('1 ene 2020')).closest('tr')!
    fireEvent.click(within(fila).getAllByRole('button')[0])
    fireEvent.change(await screen.findByLabelText(/Vigente desde/), { target: { value: '2999-02-01' } })
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(red.avisos).toHaveLength(1))
    expect(red.llamadas.map(l => l[0])).toEqual(['crearCosto'])
    expect(red.avisos[0].description).toBe('Ya hay un costo que empieza en esa fecha')
  })

  it('sus textos están en español: el bloque cuelga de la raíz, donde la pantalla los busca', () => {
    expect(es.costStructures.title).toBe('Estructuras de Costos de Proveedores')
    expect(es.costStructures.status.scheduled).toBe('Programado')
  })
})

describe('Costo de una cuenta (diálogo)', () => {
  const abrir = () => pintar(<CostStructureDialog open onOpenChange={() => {}} account={{ id: 'm1', displayName: 'Cuenta 1' } as any} />)

  it('enseña y edita el de hoy, y avisa del programado', async () => {
    abrir()
    await screen.findByText(/otro costo empieza el 1 feb 2999/)
    expect(screen.getAllByText('2.00%').length).toBeGreaterThan(0)
    expect(screen.queryByText('9.00%')).toBeNull()
    fireEvent.click(screen.getByText('Editar Estructura Activa'))
    fireEvent.click(await screen.findByRole('button', { name: /Guardar|Actualizar/ }))
    await waitFor(() => expect(red.llamadas).toHaveLength(1))
    expect(red.llamadas[0].slice(0, 2)).toEqual(['editarCosto', 'hoy'])
  })

  it('con sólo uno programado no dice que ya hay uno activo', async () => {
    red.costos = [red.costos[0]]
    abrir()
    await screen.findByText(/Hoy no rige ninguno/)
    expect(screen.queryByText('Estructura activa')).toBeNull()
  })
})

describe('Plazos de una cuenta (panel)', () => {
  it('guardar cambia el plazo de hoy y no el programado', async () => {
    const plazo = (id: string, effectiveFrom: string, effectiveTo: string | null) => ({ id, cardType: 'DEBIT', effectiveFrom, effectiveTo })
    red.plazos = [plazo('programado', PROGRAMADA, null), plazo('hoy', HOY, FIN_DE_LA_DE_HOY)]
    const settlement = {
      daysDebit: 2,
      daysCredit: 2,
      daysAmex: 2,
      daysInternational: 2,
      dayType: 'BUSINESS_DAYS',
      cutoffTime: '23:00',
      cutoffTimezone: 'America/Mexico_City',
      effectiveFrom: '',
    }
    pintar(<SettlementCard state={{ settlement } as any} dispatch={() => {}} mode="edit" merchantAccountId="m1" />)
    fireEvent.click(screen.getAllByRole('button')[0])
    const guardar = await screen.findByRole('button', { name: 'Guardar cambios' })
    await waitFor(() => expect((guardar as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(guardar)
    await waitFor(() => expect(red.llamadas.map(l => l[1])).toEqual(['hoy']))
  })
})

describe('Tarifas por Venue', () => {
  const guardar = async (fecha?: string) => {
    pintar(<VenuePricing />)
    fireEvent.click(await screen.findByText(/Primaria · cambia el 1 feb 2999/))
    const dia = await waitFor(() => document.querySelector<HTMLInputElement>('input[type="date"]')!)
    expect(dia.value).toBe('2020-01-01')
    if (fecha) fireEvent.change(dia, { target: { value: fecha } })
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(red.llamadas).toHaveLength(1))
    return red.llamadas[0]
  }

  it('abre la de hoy, no la más vieja; con una fecha posterior guarda una nueva en vez de moverla', async () => {
    const [accion, datos] = await guardar('2999-03-01')
    expect(accion).toBe('crearTarifa')
    expect(datos).toMatchObject({ venueId: 'v1', creditRate: 0.03, effectiveFrom: '2999-03-01T00:00:00.000Z' })
  })

  it('el formulario se cierra cuando ya llegó lo guardado: reabrirlo antes traía lo viejo y el siguiente guardado lo deshacía', async () => {
    let llega = () => {}
    const guardado = guardar()
    await screen.findByText(/Primaria · cambia el 1 feb 2999/)
    red.espera = new Promise(listo => (llega = () => listo(undefined)))
    await guardado
    await new Promise(r => setTimeout(r, 50))
    expect(document.querySelector('form')).not.toBeNull()
    llega()
    await waitFor(() => expect(document.querySelector('form')).toBeNull())
  })

  it('sobre el día de una programada conserva lo oculto de ésa', async () => {
    red.tarifas = [{ ...red.tarifas[0], taxRate: '0.16' }, { ...red.tarifas[1], taxRate: '0.08' }]
    const [accion, datos] = await guardar('2999-02-01')
    expect([accion, datos.taxRate]).toEqual(['crearTarifa', '0.16'])
  })

  it('sin cambiar la fecha corrige la de hoy', async () => {
    expect((await guardar()).slice(0, 2)).toEqual(['editarTarifa', 'hoy'])
  })
})
