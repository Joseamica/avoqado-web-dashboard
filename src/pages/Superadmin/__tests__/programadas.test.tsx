/**
 * Un costo, un plazo o una tarifa PROGRAMADA para otro día no se enseña ni se edita como la de hoy (hz:a2645786:D4 y D3).
 * Las pantallas, los diálogos y TanStack son de verdad; sólo se finge el servicio.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import es from '@/locales/es/superadmin.json'

const HOY = '2020-01-01T00:00:00.000Z'
const PROGRAMADA = '2999-02-01T00:00:00.000Z'
const FIN_DE_LA_DE_HOY = '2999-01-31T23:59:59.999Z'

const red = vi.hoisted(() => ({
  llamadas: [] as Array<[string, ...any[]]>,
  /** Lo que de verdad saldría a la red: ruta y parámetros. */
  pedidas: [] as Array<[string, unknown]>,
  avisos: [] as Array<{ title?: string; description?: string }>,
  costos: [] as any[],
  tarifas: [] as any[],
  plazos: [] as any[],
  rechazo: null as string | null,
  /** Lo que tarda el SERVIDOR en contestar un guardado. */
  espera: null as Promise<unknown> | null,
  /** Lo que tarda en llegar la lectura del formulario; trae lo que había al pedirla. */
  esperaLectura: null as Promise<unknown> | null,
  /** Lo que tarda en llegar el costo; trae el que había al pedirlo. */
  esperaCosto: null as Promise<unknown> | null,
  /** Lecturas que se caen. `lista` es sólo la de la pantalla; la del formulario (con `venueId`) sí contesta. */
  caidas: [] as Array<'tarifas' | 'lista' | 'costo'>,
  /** El costo que hoy cobra el procesador de la cuenta primaria. */
  costoDeHoy: 0.02,
}))

/** El margen se lee con sus números; lo demás, por su clave. */
vi.mock('react-i18next', async original => ({
  ...(await original<object>()),
  useTranslation: () => ({
    t: (clave: string, datos?: { margen?: string; costo?: string }) => (datos?.margen ? `${datos.margen} sobre ${datos.costo}` : clave),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => red.avisos.push(t) }) }))
vi.mock('@/utils/datetime', async original => {
  const real = await original<typeof import('@/utils/datetime')>()
  const enZona = (zona: string) => (iso: string) =>
    new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: zona })
  return { ...real, useVenueDateTime: () => ({ formatDate: enZona('America/Mexico_City'), formatCalendarDate: enZona('UTC') }) }
})
vi.mock('@/api', () => ({
  default: {
    get: async (ruta: string, opciones?: { params?: object }) => {
      red.pedidas.push([ruta.split('/').pop()!, opciones?.params])
      return { data: { data: [{ id: 'v1', name: 'Estética', slug: 'estetica' }] } }
    },
  },
}))
vi.mock('@/services/paymentProvider.service', () => {
  const anota =
    (nombre: string) =>
    async (...args: any[]) => {
      red.llamadas.push([nombre, ...args])
      await red.espera
      if (red.rechazo) throw { isAxiosError: true, response: { data: { message: red.rechazo } } }
      return {}
    }
  return {
    paymentProviderAPI: {
      // Como lo hará el SERVIDOR de hz:a2645786:D1: sin pedirlos, los programados no vienen.
      getProviderCostStructures: async (filtros?: { includeScheduled?: boolean }) =>
        filtros?.includeScheduled ? red.costos : red.costos.filter(c => c.id === 'hoy'),
      getMerchantAccountsList: async () => [],
      getProviderCostStructuresByMerchantAccount: async () => red.costos,
      getAllMerchantAccounts: async () => [{ id: 'm1', displayName: 'Cuenta 1' }],
      // Como el SERVIDOR: sin pedirlas, las programadas no vienen.
      getVenuePricingStructures: async (filtros?: { includeScheduled?: boolean; venueId?: string }) => {
        if (red.caidas.includes('tarifas') || (red.caidas.includes('lista') && !filtros?.venueId)) throw { isAxiosError: true }
        const habia = filtros?.includeScheduled ? red.tarifas : []
        if (filtros?.venueId) await red.esperaLectura
        return habia
      },
      getVenuePaymentConfig: async () => ({ primaryAccountId: 'm1' }),
      getActiveCostStructure: async () => {
        if (red.caidas.includes('costo')) throw { isAxiosError: true }
        const c = red.costoDeHoy
        await red.esperaCosto
        return { debitRate: c, creditRate: c, amexRate: c, internationalRate: c }
      },
      updateProviderCostStructure: anota('editarCosto'),
      createProviderCostStructure: anota('crearCosto'),
      // Como el SERVIDOR: la siguiente lectura ya trae el cambio.
      updateVenuePricingStructure: async (id: string, cambios: object) => {
        await anota('editarTarifa')(id, cambios)
        red.tarifas = red.tarifas.map(f => (f.id === id ? { ...f, ...cambios } : f))
      },
      createVenuePricingStructure: anota('crearTarifa'),
    },
  }
})
vi.mock('@/services/settlementConfiguration.service', async original => ({
  ...(await original<object>()),
  getSettlementConfigurations: async (filtros?: { includeScheduled?: boolean; merchantAccountId?: string }) =>
    filtros?.includeScheduled || filtros?.merchantAccountId ? red.plazos : red.plazos.filter(p => p.id === 'hoy'),
  updateSettlementConfiguration: async (...args: any[]) => {
    red.llamadas.push(['editarPlazo', ...args])
    if (red.rechazo) throw { isAxiosError: true, response: { data: { message: red.rechazo } } }
  },
}))

import CostStructures from '../CostStructures'
import SettlementConfigurations from '../SettlementConfigurations'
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
let cliente: QueryClient
const pintar = (ui: ReactElement) => {
  // Los guardados, como en la app (`queryClient.ts`): sin internet fallan, no se quedan en pausa.
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { networkMode: 'always' } } })
  return render(<QueryClientProvider client={cliente}>{ui}</QueryClientProvider>)
}
/** Lo que pasa al volver a la pestaña: se lee otra vez. */
const releer = () => act(() => cliente.invalidateQueries())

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
  red.pedidas = []
  red.avisos = []
  red.rechazo = null
  red.espera = null
  red.esperaLectura = null
  red.esperaCosto = null
  red.caidas = []
  red.costoDeHoy = 0.02
})
afterEach(() => {
  vi.useRealTimers()
  onlineManager.setOnline(true)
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

describe('qué se guarda al editar el costo que rige', () => {
  const hoy = diaDeVigencia(new Date().toISOString())
  const manana = new Date(Date.parse(hoy) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const masIva = { effectiveFrom: HOY, taxRate: '0.08' }

  it('una versión nueva conserva lo que el formulario no enseña; lo que sí manda, gana', () => {
    expect(alGuardar(masIva, { effectiveFrom: manana, creditRate: 0.03 })).toEqual({
      nueva: true,
      datos: { ...masIva, effectiveFrom: manana, creditRate: 0.03 },
    })
    expect(alGuardar(masIva, { effectiveFrom: hoy, taxRate: '0.16' })).toMatchObject({ nueva: true, datos: { taxRate: '0.16' } })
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

describe('Plazos de liquidación (lista)', () => {
  it('enseña el programado junto al de hoy; si el SERVIDOR rechaza un cambio, dice su razón', async () => {
    const plazo = (id: string, effectiveFrom: string, effectiveTo: string | null = null) => ({
      id,
      cardType: 'DEBIT',
      merchantAccountId: 'm1',
      settlementDays: 1,
      settlementDayType: 'BUSINESS_DAYS',
      cutoffTime: '23:00',
      cutoffTimezone: 'America/Mexico_City',
      effectiveFrom,
      effectiveTo,
      merchantAccount: { id: 'm1', displayName: 'Cuenta 1', accountId: 'a1' },
    })
    red.plazos = [plazo('programado', PROGRAMADA), plazo('hoy', HOY)]
    red.rechazo = 'Este plazo ya no es el que rige'
    pintar(<SettlementConfigurations />)
    await screen.findByText(/1 feb 2999/)
    fireEvent.click(within(screen.getByText(/1 ene 2020/).closest('tr')!).getAllByRole('button')[0])
    fireEvent.click(await screen.findByRole('button', { name: /common.save|save|Guardar/i }))
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual(['Este plazo ya no es el que rige']))
  })
})

describe('lo que se le pide al SERVIDOR', () => {
  it('los costos de una cuenta y los plazos piden también los programados', async () => {
    const { paymentProviderAPI } = await vi.importActual<typeof import('@/services/paymentProvider.service')>('@/services/paymentProvider.service')
    const plazos = await vi.importActual<typeof import('@/services/settlementConfiguration.service')>('@/services/settlementConfiguration.service')
    await paymentProviderAPI.getProviderCostStructuresByMerchantAccount('m1')
    await plazos.getSettlementConfigurations({ includeScheduled: true })
    expect(red.pedidas).toEqual([
      ['provider-cost-structures', { merchantAccountId: 'm1', includeScheduled: true }],
      ['settlement-configurations?includeScheduled=true', undefined],
    ])
  })
})

describe('Plazos de una cuenta (panel)', () => {
  const plazo = (id: string, cardType: string, effectiveFrom: string, effectiveTo: string | null) => ({ id, cardType, effectiveFrom, effectiveTo })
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
  const abrir = async (dispatch: (accion: any) => void = () => {}) => {
    pintar(<SettlementCard state={{ settlement } as any} dispatch={dispatch} mode="edit" merchantAccountId="m1" />)
    fireEvent.click(screen.getAllByRole('button')[0])
    const guardar = await screen.findByRole('button', { name: 'Guardar cambios' })
    await waitFor(() => expect(guardar).toBeEnabled())
    return guardar
  }

  it('guardar cambia el plazo de hoy y no el programado', async () => {
    red.plazos = [plazo('programado', 'DEBIT', PROGRAMADA, null), plazo('hoy', 'DEBIT', HOY, FIN_DE_LA_DE_HOY)]
    fireEvent.click(await abrir())
    await waitFor(() => expect(red.llamadas.map(l => l[1])).toEqual(['hoy']))
  })

  it('un tipo de tarjeta sin plazo que rija hoy no se puede cambiar, ni queda en pantalla como si se hubiera guardado', async () => {
    red.plazos = [plazo('programado', 'DEBIT', PROGRAMADA, null), ...['CREDIT', 'AMEX', 'INTERNATIONAL'].map(t => plazo(t, t, HOY, null))]
    const acciones: any[] = []
    const guardar = await abrir(a => acciones.push(a))
    const [debito, credito] = screen.getAllByRole('spinbutton')
    expect(debito).toBeDisabled()
    expect(debito).toHaveValue(null)
    screen.getByText('Sin plazo vigente hoy')
    fireEvent.change(credito, { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar a todos' }))
    fireEvent.click(guardar)
    await waitFor(() => expect(acciones).toHaveLength(1))
    // «Aplicar a todos» copia lo que se ve, no el valor del apagado.
    expect(red.llamadas.map(l => [l[1], l[2].settlementDays])).toEqual([['CREDIT', 5], ['AMEX', 5], ['INTERNATIONAL', 5]])
    expect(acciones[0].settlement.daysDebit).toBeUndefined()
  })

  it('el resumen no da por vigente un plazo que no existe, ni antes ni después de guardar los demás', async () => {
    red.plazos = [plazo('programado', 'DEBIT', PROGRAMADA, null), ...['CREDIT', 'AMEX', 'INTERNATIONAL'].map(t => plazo(t, t, HOY, null))]
    const Panel = () => {
      const [state, setState] = useState<any>({ settlement: { ...settlement, daysDebit: undefined } })
      return <SettlementCard state={state} dispatch={(a: any) => setState({ settlement: a.settlement })} mode="edit" merchantAccountId="m1" />
    }
    pintar(<Panel />)
    const tarjeta = screen.getAllByRole('button')[0]
    expect(tarjeta).toHaveTextContent('T+—/2/2/2 · días hábiles')
    expect(tarjeta).toHaveTextContent('Pendiente')
    for (const [dias, resumen] of [['5', 'T+—/5/2/2'], ['6', 'T+—/6/2/2']]) {
      fireEvent.click(tarjeta)
      const guardar = await screen.findByRole('button', { name: 'Guardar cambios' })
      await waitFor(() => expect(guardar).toBeEnabled())
      fireEvent.change(screen.getAllByRole('spinbutton')[1], { target: { value: dias } })
      fireEvent.click(guardar)
      await waitFor(() => expect(tarjeta).toHaveTextContent(resumen))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    // El resumen sale de lo que se mandó: cada plazo con sus días.
    const enviado = (credito: number) => [['CREDIT', credito], ['AMEX', 2], ['INTERNATIONAL', 2]]
    expect(red.llamadas.map(l => [l[1], l[2].settlementDays])).toEqual([...enviado(5), ...enviado(6)])
  })
})

describe('Tarifas por Venue', () => {
  const T = (clave: string) => `venuePaymentConfig.${clave}`
  /** Abre el menú de la cuenta primaria y elige una acción. */
  const elegir = async (accion: string | RegExp, cuenta?: RegExp) => {
    pintar(<VenuePricing />)
    await abrirMenu(accion, cuenta)
  }
  const abrirMenu = async (accion: string | RegExp, cuenta = /Primaria · cambia el 1 feb 2999/) => {
    fireEvent.keyDown((await screen.findByText(cuenta)).closest('button')!, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: accion }))
    await screen.findByLabelText(new RegExp(T('creditRate')))
  }
  const campo = (clave: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(T(clave)))
  const escribir = (clave: string, valor: string) => fireEvent.change(campo(clave), { target: { value: valor } })
  const botonGuardar = () => screen.getByRole('button', { name: 'common:save' })
  const guardar = async () => {
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.llamadas).toHaveLength(1))
    return red.llamadas[0]
  }

  it('«Editar la de hoy» corrige ésa, sin poder moverle la fecha, y manda sólo lo que se tocó', async () => {
    await elegir('Editar la de hoy')
    expect(document.querySelector('input[type="date"]')).toBeNull()
    expect(within(screen.getByRole('dialog')).getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(campo('creditRate').value).toBe('3.00')
    expect(botonGuardar()).toBeDisabled()
    escribir('creditRate', '3.5')
    expect(await guardar()).toEqual(['editarTarifa', 'hoy', { creditRate: 0.035 }])
  })

  it('«Editar la del 1 feb 2999» corrige la programada', async () => {
    await elegir('Editar la del 1 feb 2999')
    expect(campo('creditRate').value).toBe('9.00')
    escribir('debitRate', '8')
    expect(await guardar()).toEqual(['editarTarifa', 'programada', { debitRate: 0.08 }])
  })

  it('vaciar un dato lo borra: antes no viajaba y se quedaba el de antes', async () => {
    red.tarifas[1] = { ...red.tarifas[1], contractReference: 'C-1', monthlyServiceFee: '99.00' }
    await elegir('Editar la de hoy')
    escribir('contractReference', '')
    escribir('monthlyServiceFee', '')
    expect((await guardar())[2]).toEqual({ contractReference: null, monthlyServiceFee: null })
  })

  it('el IVA «sin definir» se conserva así mientras nadie toque la casilla', async () => {
    red.tarifas[1] = { ...red.tarifas[1], includesTax: null }
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    expect((await guardar())[2]).not.toHaveProperty('includesTax')
  })

  it('«Programar otra» en un día libre crea una copia de la de hoy con lo que se cambió, también lo que no se ve', async () => {
    const oculto = { includesTax: false, taxRate: '0.08', contractReference: 'C-1', minimumMonthlyVolume: '1000.00', volumePenalty: '5.00' }
    red.tarifas[1] = { ...red.tarifas[1], ...oculto }
    await elegir('Programar otra')
    expect(botonGuardar()).toBeDisabled()
    escribir('effectiveFrom', '2999-03-01')
    escribir('creditRate', '3.5')
    const [accion, datos] = await guardar()
    expect(accion).toBe('crearTarifa')
    expect(datos).toMatchObject({ ...oculto, venueId: 'v1', accountType: 'PRIMARY', effectiveFrom: '2999-03-01', creditRate: 0.035, debitRate: 0.03 })
  })

  it('si ese día ya tiene una, se abre ésa y se corrige; al volver a un día libre sigue lo que se había tecleado', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-12')
    escribir('creditRate', '3.5')
    escribir('effectiveFrom', '2999-02-01')
    screen.getByText(T('dayTaken'))
    expect(campo('creditRate').value).toBe('9.00')
    expect(botonGuardar()).toBeDisabled()
    escribir('effectiveFrom', '2999-02-12')
    expect(screen.queryByText(T('dayTaken'))).toBeNull()
    expect(campo('creditRate').value).toBe('3.5')
    escribir('effectiveFrom', '2999-02-01')
    escribir('amexRate', '4')
    expect(await guardar()).toEqual(['editarTarifa', 'programada', { amexRate: 0.04 }])
  })

  it('una que termina antes de empezar no ocupa su día: el alta la revive, corregirla no', async () => {
    red.tarifas = [tarifa('muerta', 0.05, '2999-05-01T06:00:00.000Z', HOY), ...red.tarifas]
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-05-01')
    expect((await guardar())[0]).toBe('crearTarifa')
  })

  it('sin tarifa de hoy se puede corregir la programada', async () => {
    red.tarifas = [red.tarifas[0]]
    await elegir('Editar la del 1 feb 2999', /Sin configurar · empieza el 1 feb 2999/)
    escribir('creditRate', '8')
    expect(await guardar()).toEqual(['editarTarifa', 'programada', { creditRate: 0.08 }])
  })

  it('sin tarifa de hoy, la nueva empieza en blanco y desde hoy', async () => {
    red.tarifas = [red.tarifas[0]]
    await elegir('Programar otra', /Sin configurar · empieza el 1 feb 2999/)
    expect(campo('effectiveFrom').value).toBe(diaDeVigencia(new Date().toISOString()))
    expect(campo('creditRate').value).toBe('')
    expect(botonGuardar()).toBeDisabled()
  })

  it('si el SERVIDOR la rechaza, dice su razón y no se cierra', async () => {
    red.rechazo = 'Esta tarifa ya no es la que rige'
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    await guardar()
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual(['Esta tarifa ya no es la que rige']))
    expect(campo('creditRate').value).toBe('3.5')
  })

  it('si se cierra mientras guarda y se abre otro, al terminar no cierra el nuevo', async () => {
    let llega = () => {}
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    red.espera = new Promise(listo => (llega = () => listo(undefined)))
    await guardar()
    // Apagado mientras guarda: lo que se teclee se perdería al cerrarse.
    expect(campo('creditRate')).toBeDisabled()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('form')).toBeNull())
    await abrirMenu('Programar otra')
    llega()
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('pricingSaved')]))
    expect(document.querySelector('form')).not.toBeNull()
  })

  it('al reabrirlo trae lo que se acaba de guardar', async () => {
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    await guardar()
    await waitFor(() => expect(document.querySelector('form')).toBeNull())
    await abrirMenu('Editar la de hoy')
    await waitFor(() => expect(campo('creditRate').value).toBe('3.50'))
  })

  it('si el día se ocupó después de leer la lista, no la reemplaza: enseña la que ya está', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    escribir('creditRate', '3.5')
    red.tarifas = [tarifa('de otra persona', 0.07, '2999-03-01T06:00:00.000Z'), ...red.tarifas]
    // La lista de la pantalla no se puede volver a leer: basta con lo que contestó la comprobación.
    red.caidas = ['lista']
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('dayTakenMeanwhile')]))
    await screen.findByText(T('dayTaken'))
    expect(campo('creditRate').value).toBe('7.00')
    expect(red.llamadas).toEqual([])
  })

  it('si la de hoy cambió después de leer la lista, no copia la de antes: la enseña, y al volver a guardar parte de ella', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    escribir('debitRate', '4')
    expect(campo('creditRate').value).toBe('3.00')
    red.tarifas = red.tarifas.map(f => (f.id === 'hoy' ? { ...f, creditRate: 0.035, includesTax: false } : f))
    red.caidas = ['lista']
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    await waitFor(() => expect(campo('creditRate').value).toBe('3.50'))
    expect([campo('effectiveFrom').value, campo('debitRate').value]).toEqual(['2999-03-01', '4'])
    expect(await guardar()).toEqual(['crearTarifa', expect.objectContaining({ creditRate: 0.035, debitRate: 0.04, includesTax: false })])
  })

  it('si no se puede comprobar que el día sigue libre, no crea nada y conserva lo tecleado', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    escribir('creditRate', '3.5')
    red.caidas = ['tarifas']
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('pricingSaveError')]))
    expect(campo('creditRate').value).toBe('3.5')
    expect(red.llamadas).toEqual([])
  })

  it('sin internet no se queda en «Guardando…»: lo dice y conserva lo tecleado', async () => {
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    red.caidas = ['tarifas']
    onlineManager.setOnline(false)
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('pricingSaveError')]))
    expect(botonGuardar()).toBeEnabled()
    expect(campo('creditRate').value).toBe('3.5')
  })

  it('una vez que se ocupó el día, si esa tarifa vuelve a cambiar tampoco se corrige a ciegas', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    red.tarifas = [tarifa('de otra persona', 0.07, '2999-03-01T06:00:00.000Z'), ...red.tarifas]
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('dayTakenMeanwhile')]))
    expect(campo('creditRate').value).toBe('7.00')
    red.tarifas = red.tarifas.map(f => (f.id === 'de otra persona' ? { ...f, creditRate: 0.09 } : f))
    escribir('amexRate', '4')
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('dayTakenMeanwhile'), T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    await waitFor(() => expect(campo('creditRate').value).toBe('9.00'))
    expect(campo('amexRate').value).toBe('4')
    expect(await guardar()).toEqual(['editarTarifa', 'de otra persona', { amexRate: 0.04 }])
  })

  it('«Editar la de hoy» abre la que rige aunque la lista de la pantalla sea la de antes', async () => {
    pintar(<VenuePricing />)
    await screen.findByText(/Primaria · cambia el 1 feb 2999/)
    red.tarifas = [red.tarifas[0], tarifa('nueva de hoy', 0.035, '2020-06-01T06:00:00.000Z'), ...red.tarifas.slice(1)]
    await abrirMenu('Editar la de hoy')
    expect(campo('creditRate').value).toBe('3.50')
    // Y si se reemplaza con el formulario abierto, no corrige la que ya no rige.
    red.tarifas = [red.tarifas[0], tarifa('otra de hoy', 0.045, '2020-07-01T06:00:00.000Z'), ...red.tarifas.slice(1)]
    escribir('debitRate', '4')
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    // Es otra tarifa: se ve completa la suya, sin lo que se escribió para la anterior.
    await waitFor(() => expect([campo('debitRate').value, campo('creditRate').value]).toEqual(['4.50', '4.50']))
    expect(botonGuardar()).toBeDisabled()
    escribir('debitRate', '4')
    expect(await guardar()).toEqual(['editarTarifa', 'otra de hoy', { debitRate: 0.04 }])
  })

  it('si la programada empieza con el formulario abierto, no se copia una que no se ve', async () => {
    red.tarifas = [tarifa('programada', 0.09, PROGRAMADA), tarifa('hoy', 0.03, HOY)]
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(PROGRAMADA) + 1 })
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    expect(campo('creditRate').value).toBe('9.00')
  })

  it('cerrar mientras comprueba y abrir otro: el nuevo hace su propia lectura, no espera la del anterior', async () => {
    let llega = () => {}
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-02-12')
    red.esperaLectura = new Promise(listo => (llega = () => listo(undefined)))
    fireEvent.click(botonGuardar())
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('form')).toBeNull())
    red.esperaLectura = null
    red.tarifas = [tarifa('de otra pestaña', 0.07, '2999-03-01T06:00:00.000Z'), ...red.tarifas]
    await abrirMenu('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    screen.getByText(T('dayTaken'))
    expect(campo('creditRate').value).toBe('7.00')
    llega()
    await waitFor(() => expect(red.llamadas.map(l => [l[0], l[1].effectiveFrom])).toEqual([['crearTarifa', '2999-02-12']]))
    expect(campo('creditRate').value).toBe('7.00')
    escribir('amexRate', '4')
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.llamadas[1]).toEqual(['editarTarifa', 'de otra pestaña', { amexRate: 0.04 }]))
  })

  it('lo que se ve no cambia solo: ni al releerse la lista ni al dar la medianoche con el formulario abierto', async () => {
    red.tarifas = [tarifa('programada', 0.09, PROGRAMADA), tarifa('hoy', 0.03, HOY)]
    await elegir('Editar la de hoy')
    escribir('creditRate', '4')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(PROGRAMADA) + 1 })
    await releer()
    escribir('notes', 'después de medianoche')
    expect(campo('debitRate').value).toBe('3.00')
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    expect([campo('creditRate').value, campo('notes').value]).toEqual(['9.00', ''])
    expect(botonGuardar()).toBeDisabled()
  })

  it('la fecha propuesta tampoco cambia al dar la medianoche: no brinca a la tarifa que empieza ese día', async () => {
    red.tarifas = [red.tarifas[0]]
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2999-02-01T05:59:00Z') })
    red.tarifas = [tarifa('programada', 0.07, '2999-02-01T06:00:00.000Z')]
    await elegir('Programar otra', /Sin configurar · empieza el 1 feb 2999/)
    expect(campo('effectiveFrom').value).toBe('2999-01-31')
    escribir('creditRate', '4')
    vi.setSystemTime(Date.parse('2999-02-01T06:00:05Z'))
    escribir('notes', 'después de medianoche')
    expect([campo('effectiveFrom').value, campo('creditRate').value, campo('notes').value]).toEqual(['2999-01-31', '4', 'después de medianoche'])
    expect(screen.queryByText(T('dayTaken'))).toBeNull()
  })

  it('al reabrirlo, el margen es contra el costo que se lee ahora, aunque el de la apertura anterior llegue después', async () => {
    let llega = () => {}
    red.esperaCosto = new Promise(listo => (llega = () => listo(undefined)))
    await elegir('Editar la de hoy')
    fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    red.esperaCosto = null
    red.costoDeHoy = 0.04
    await abrirMenu('Editar la de hoy')
    expect(await screen.findAllByText('-1.00 sobre 4.00')).toHaveLength(4)
    llega()
    await act(async () => {})
    expect(screen.getAllByText('-1.00 sobre 4.00')).toHaveLength(4)
  })

  it('si aparece la primera tarifa de hoy y no cambia nada de lo que se ve, guarda a la primera', async () => {
    red.tarifas = [red.tarifas[0]]
    await elegir('Programar otra', /Sin configurar · empieza el 1 feb 2999/)
    escribir('effectiveFrom', '2999-03-01')
    for (const tasa of ['debitRate', 'creditRate', 'amexRate', 'internationalRate']) escribir(tasa, '4')
    red.tarifas = [...red.tarifas, { ...tarifa('hoy', 0.04, HOY), includesTax: true, taxRate: '0.1600', notes: null }]
    expect(await guardar()).toEqual(['crearTarifa', expect.objectContaining({ effectiveFrom: '2999-03-01', creditRate: 0.04 })])
  })

  it('si la de hoy desaparece mientras se programa otra, no se copia la que ya no está', async () => {
    red.tarifas[1] = { ...red.tarifas[1], contractReference: 'C-1' }
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    red.tarifas = [red.tarifas[0]]
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    expect([campo('effectiveFrom').value, campo('creditRate').value]).toEqual(['2999-03-01', ''])
  })

  it('un segundo toque impaciente no guarda lo que cambió antes de que se pueda leer', async () => {
    await elegir('Editar la de hoy')
    escribir('debitRate', '4')
    red.tarifas = red.tarifas.map(f => (f.id === 'hoy' ? { ...f, creditRate: 0.035 } : f))
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(campo('creditRate').value).toBe('3.50'))
    fireEvent.submit(document.querySelector('form')!)
    fireEvent.click(document.querySelector('[role=dialog] button[type=submit]')!)
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
    expect(botonGuardar()).toBeEnabled()
  })

  it('un cambio que no toca lo que se va a guardar no lo detiene; lo que no se ve se copia de lo más nuevo', async () => {
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    escribir('creditRate', '4')
    red.tarifas = red.tarifas.map(f => (f.id === 'hoy' ? { ...f, creditRate: 0.035, minimumMonthlyVolume: '500.00' } : f))
    expect(await guardar()).toEqual(['crearTarifa', expect.objectContaining({ creditRate: 0.04, minimumMonthlyVolume: '500.00' })])
    expect(red.avisos.map(a => a.description)).not.toContain(T('changedMeanwhile'))
  })

  it.each(['includesTax', 'taxRate', 'contractReference', 'monthlyServiceFee'])('si de la de hoy sólo cambió %s, también se detiene', async dato => {
    // La tasa del IVA sólo se ve («con IVA») si se suma.
    if (dato === 'taxRate') red.tarifas[1] = { ...red.tarifas[1], includesTax: false, taxRate: '0.16' }
    await elegir('Programar otra')
    escribir('effectiveFrom', '2999-03-01')
    red.tarifas = red.tarifas.map(f => (f.id === 'hoy' ? { ...f, [dato]: { includesTax: false, contractReference: 'C-2' }[dato] ?? '0.08' } : f))
    fireEvent.click(botonGuardar())
    await waitFor(() => expect(red.avisos.map(a => a.description)).toEqual([T('changedMeanwhile')]))
    expect(red.llamadas).toEqual([])
  })

  it('si la elegida ya no está, lo dice y no deja guardar', async () => {
    pintar(<VenuePricing />)
    await screen.findByText(/Primaria · cambia el 1 feb 2999/)
    red.tarifas = [red.tarifas[1]]
    fireEvent.keyDown(screen.getByText(/Primaria · cambia/).closest('button')!, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Editar la del 1 feb 2999' }))
    await screen.findByText(T('pricingGone'))
    expect(document.querySelector('form')).toBeNull()
  })

  it('si se guardó y la lista no se pudo volver a leer, el formulario enseña lo guardado; si él tampoco puede leer, lo dice', async () => {
    await elegir('Editar la de hoy')
    escribir('creditRate', '3.5')
    red.caidas = ['lista']
    await guardar()
    await waitFor(() => expect(document.querySelector('form')).toBeNull())
    await abrirMenu('Editar la de hoy')
    expect(campo('creditRate').value).toBe('3.50')
    fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    red.caidas = ['tarifas']
    fireEvent.keyDown(screen.getByText(/Primaria · cambia/).closest('button')!, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Programar otra' }))
    const dialogo = await screen.findByRole('dialog')
    const reintentar = await within(dialogo).findByRole('button', { name: 'retry' })
    expect(document.querySelector('form')).toBeNull()
    red.caidas = []
    fireEvent.click(reintentar)
    await screen.findByLabelText(new RegExp(T('creditRate')))
  })

  it('al empezar la programada, volver a la pestaña ya la enseña como la de hoy aunque lleguen las mismas filas', async () => {
    red.tarifas = [tarifa('programada', 0.09, PROGRAMADA), tarifa('hoy', 0.03, HOY)]
    pintar(<VenuePricing />)
    await screen.findByText(/Primaria · cambia el 1 feb 2999/)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(PROGRAMADA) + 1 })
    await releer()
    await waitFor(() => expect(screen.queryByText(/cambia el/)).toBeNull())
    await abrirMenu('Editar la de hoy', /^Primaria$/)
    expect(campo('creditRate').value).toBe('9.00')
  })

  it('el margen es contra el costo de hoy; si no se pudo leer, no se enseña el de antes', async () => {
    await elegir('Editar la de hoy')
    expect(await screen.findAllByText('+1.00 sobre 2.00')).toHaveLength(4)
    fireEvent.click(screen.getByRole('button', { name: 'common:cancel' }))
    red.caidas = ['costo']
    await abrirMenu('Editar la de hoy')
    await act(async () => {})
    expect(screen.queryByText(/ sobre /)).toBeNull()
  })

  it('el cargo fijo enseña su cero y no acepta más decimales de los que se guardan', async () => {
    red.tarifas[1] = { ...red.tarifas[1], fixedFeePerTransaction: '0.0000' }
    await elegir('Editar la de hoy')
    const fijo = campo('fixedFeePerTransaction')
    expect(fijo.value).toBe('0')
    escribir('fixedFeePerTransaction', '0.1235')
    expect(fijo.validity.valid).toBe(true)
    escribir('fixedFeePerTransaction', '0.12346')
    expect(fijo.validity.valid).toBe(false)
  })

  it('las notas conservan sus renglones', async () => {
    red.tarifas[1] = { ...red.tarifas[1], notes: 'Contrato A\nNo renovar' }
    await elegir('Editar la de hoy')
    expect(campo('notes').value).toBe('Contrato A\nNo renovar')
  })
})
