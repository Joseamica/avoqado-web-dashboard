/**
 * C1 · Tarea 13, ronda 2 — el interruptor del founder (T10): «Incluir en la factura global las ventas cobradas fuera de la terminal».
 * Apagado de fábrica; se lee y se guarda con `includeOffTerminalSalesInGlobal`. Y el residual de la re-revisión: un 400 sin texto del
 * servidor nunca enseña el «Request failed…» de axios.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'
import en from '@/locales/en/cfdi.json'
import type { Emisor } from '@/services/cfdi.service'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ''))
}
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }),
}))

const m = vi.hoisted(() => ({ mutate: vi.fn() }))
vi.mock('@/hooks/use-cfdi', () => ({ useUpsertEmisor: () => ({ mutate: m.mutate, isPending: false }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

import { EmisorFormModal } from '../EmisorFormModal'

const f = es.emisorForm
const emisor = (over: Partial<Emisor> = {}): Emisor => ({
  id: 'e1',
  venueId: 'v1',
  rfc: 'ABC123456T1A',
  legalName: 'Café Testarudo',
  regimenFiscal: '601',
  lugarExpedicion: '06000',
  provider: 'FACTURAPI',
  providerOrgId: null,
  csdStatus: 'ACTIVE',
  csdExpiresAt: null,
  csdLastCheckedAt: null,
  serie: 'A',
  defaultUsoCfdi: 'G03',
  globalPeriodicity: 'MENSUAL',
  invoiceCashSales: false,
  includeCashInAccounting: false,
  isnRate: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
})
const interruptor = () => screen.getByRole('switch', { name: f.includeOffTerminalSalesInGlobal })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: f.save }))

describe('EmisorFormModal · ventas fuera de la terminal en la global (ronda 2)', () => {
  it('🔴 un emisor sin el campo (servidor viejo) lo ve APAGADO, con la pista; al prenderlo y guardar manda `true`', async () => {
    render(<EmisorFormModal open emisor={emisor()} onClose={() => {}} />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText(f.includeOffTerminalSalesInGlobalHint)).toBeInTheDocument()
    fireEvent.click(interruptor())
    guardar()
    await waitFor(() => expect(m.mutate).toHaveBeenCalled())
    expect(m.mutate.mock.calls[0][0]).toMatchObject({ emisorId: 'e1', data: { includeOffTerminalSalesInGlobal: true } })
  })

  it('🔴 un emisor que ya lo tiene prendido lo ve prendido, y guardar sin tocarlo lo conserva', async () => {
    render(<EmisorFormModal open emisor={emisor({ includeOffTerminalSalesInGlobal: true })} onClose={() => {}} />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
    guardar()
    await waitFor(() => expect(m.mutate).toHaveBeenCalled())
    expect(m.mutate.mock.calls[0][0].data.includeOffTerminalSalesInGlobal).toBe(true)
  })

  it('🔴 un alta nueva sale APAGADA (lo de fábrica)', async () => {
    render(<EmisorFormModal open emisor={null} onClose={() => {}} />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
  })

  it('🔴 M1 (ola final): la pista de «Facturar ventas en efectivo» dice que el efectivo cobrado sin terminal ADEMÁS necesita el interruptor nuevo', () => {
    render(<EmisorFormModal open emisor={emisor()} onClose={() => {}} />)
    expect(screen.getByText(f.invoiceCashSalesHint)).toBeInTheDocument()
    // Atada a la etiqueta REAL del interruptor (sin el paréntesis), para que no se separen si una cambia.
    const corta = (etiqueta: string) => etiqueta.split(' (')[0]
    expect(f.invoiceCashSalesHint).toContain(`«${corta(f.includeOffTerminalSalesInGlobal)}»`)
    expect(en.emisorForm.invoiceCashSalesHint).toContain(`"${corta(en.emisorForm.includeOffTerminalSalesInGlobal)}"`)
  })

  it('🔴 residual (re-revisión O1): un 400 sin texto del servidor dice el texto de la pantalla, nunca «Request failed…»', async () => {
    m.mutate.mockImplementation((_vars: unknown, opts: any) =>
      opts?.onError?.({ response: { status: 400, data: '<html>Bad Request</html>' }, message: 'Request failed with status code 400' }),
    )
    render(<EmisorFormModal open emisor={emisor()} onClose={() => {}} />)
    guardar()
    expect(await screen.findByText(f.saveError)).toBeInTheDocument()
    expect(screen.queryByText(/Request failed/)).not.toBeInTheDocument()
  })
})

// hz:9d7aece9:D3: el interruptor del negocio para la factura global.
describe('EmisorFormModal · las terminales que nadie ha agregado en la factura global', () => {
  const delNegocio = () => screen.getByRole('switch', { name: f.globalDelNegocio })
  const enviado = async () => {
    guardar()
    await waitFor(() => expect(m.mutate).toHaveBeenCalled())
    return m.mutate.mock.calls[0][0].data
  }

  it('🔴 dice cuáles entran y cuáles agregados se quedan fuera; al prenderlo avisa del contador y manda `true`', async () => {
    m.mutate.mockReset()
    render(
      <EmisorFormModal
        open
        emisor={emisor({ globalDelNegocio: false })}
        sinLigar={['PAX barra']}
        fueraDeLaGlobal={['Caja']}
        onClose={() => {}}
      />,
    )
    expect(delNegocio()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText(`${f.globalDelNegocioHint} Sin agregar hoy: PAX barra. Agregados que hoy no entran: Caja.`)).toBeInTheDocument()
    expect(screen.queryByText(f.globalPrender)).not.toBeInTheDocument()
    fireEvent.click(delNegocio())
    expect(screen.getByText(f.globalPrender)).toBeInTheDocument()
    expect(await enviado()).toMatchObject({ globalDelNegocio: true })
  })

  it('🔴 guardar otra cosa no lo manda: una pestaña vieja no puede apagar lo que otra persona acaba de prender', async () => {
    m.mutate.mockReset()
    render(<EmisorFormModal open emisor={emisor({ globalDelNegocio: true })} onClose={() => {}} />)
    expect(delNegocio()).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByText(f.globalPrender)).not.toBeInTheDocument()
    expect(await enviado()).not.toHaveProperty('globalDelNegocio')
  })

  it('apagarlo manda `false`, sin el aviso de prender', async () => {
    m.mutate.mockReset()
    render(<EmisorFormModal open emisor={emisor({ globalDelNegocio: true })} onClose={() => {}} />)
    fireEvent.click(delNegocio())
    expect(screen.queryByText(f.globalPrender)).not.toBeInTheDocument()
    expect(await enviado()).toMatchObject({ globalDelNegocio: false })
  })

  it('🔴 con varios RFC se ve apagado, no se puede tocar y dice qué hacer', async () => {
    m.mutate.mockReset()
    render(<EmisorFormModal open variosRfc emisor={emisor({ globalDelNegocio: true })} onClose={() => {}} />)
    expect(delNegocio()).toBeDisabled()
    expect(delNegocio()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText(f.globalVariosRfc)).toBeInTheDocument()
    expect(await enviado()).not.toHaveProperty('globalDelNegocio')
  })

  it('prender el de las ventas fuera de la terminal lleva el mismo aviso', () => {
    render(<EmisorFormModal open emisor={emisor()} onClose={() => {}} />)
    fireEvent.click(interruptor())
    expect(screen.getByText(f.globalPrender)).toBeInTheDocument()
  })

  it.each<[string, Emisor['globalPeriodicity'], string, boolean]>([
    ['🔴 semanal, la semana empezó el mes pasado', 'SEMANAL', '2026-12-02T18:00:00Z', true],
    ['semanal, la semana entera es de este mes', 'SEMANAL', '2026-12-09T18:00:00Z', false],
    ['mensual', 'MENSUAL', '2026-12-02T18:00:00Z', false],
    // Domingo 6-dic a las 23:30 en México (ya es lunes 7 en UTC): sigue siendo la semana del 30 de noviembre.
    ['🔴 el último rato de esa semana, en la hora del negocio', 'SEMANAL', '2026-12-07T05:30:00Z', true],
  ])('al prenderla avisa si el periodo en curso trae días de un mes que ya terminó · %s', (_n, globalPeriodicity, ahora, avisa) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(ahora) })
    try {
      render(<EmisorFormModal open emisor={emisor({ globalDelNegocio: false, globalPeriodicity })} onClose={() => {}} />)
      expect(screen.queryByText(/esta semana empezó en/)).not.toBeInTheDocument()
      fireEvent.click(delNegocio())
      expect(!!screen.queryByText(/esta semana empezó en noviembre \(30 nov\.? 2026\)/)).toBe(avisa)
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 desde «Incluirlos en la factura global» abre con el foco en ese interruptor', async () => {
    Element.prototype.scrollIntoView ??= () => {}
    render(<EmisorFormModal open irALaGlobal emisor={emisor({ globalDelNegocio: false })} onClose={() => {}} />)
    await waitFor(() => expect(delNegocio()).toHaveFocus())
  })
})

describe('EmisorFormModal · una factura global, o una por forma de pago (hz:eebc2dd4:D2)', () => {
  const elegir = () => screen.getByRole('combobox', { name: 'globalPorFormaDePago' })

  it('🔴 con un servidor que no manda el campo no sale: la guardaría sin avisar que no quedó', () => {
    const { rerender } = render(<EmisorFormModal open emisor={emisor()} onClose={() => {}} />)
    expect(screen.queryByRole('combobox', { name: 'globalPorFormaDePago' })).not.toBeInTheDocument()
    rerender(<EmisorFormModal open emisor={null} onClose={() => {}} />) // el RFC nuevo: se elige después, en «Editar»
    expect(screen.queryByRole('combobox', { name: 'globalPorFormaDePago' })).not.toBeInTheDocument()
  })

  it('🔴 de fábrica es una sola; elegir la otra lo explica y manda `true`', async () => {
    render(<EmisorFormModal open emisor={emisor({ globalPorFormaDePago: false })} onClose={() => {}} />)
    expect(elegir()).toHaveValue('UNA')
    expect(screen.getByText(f.globalUnaHint)).toBeInTheDocument()
    expect(screen.queryByText(f.globalPorFormaCambio)).not.toBeInTheDocument()
    fireEvent.change(elegir(), { target: { value: 'POR_FORMA' } })
    expect(screen.getByText(f.globalPorFormaHint)).toBeInTheDocument()
    expect(screen.getByText(f.globalPorFormaCambio)).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(m.mutate).toHaveBeenCalled())
    expect(m.mutate.mock.calls[0][0].data.globalPorFormaDePago).toBe(true)
  })

  it('🔴 prendida se ve prendida; regresarla manda `false`', async () => {
    render(<EmisorFormModal open emisor={emisor({ globalPorFormaDePago: true })} onClose={() => {}} />)
    expect(elegir()).toHaveValue('POR_FORMA')
    fireEvent.change(elegir(), { target: { value: 'UNA' } })
    guardar()
    await waitFor(() => expect(m.mutate).toHaveBeenCalled())
    expect(m.mutate.mock.calls[0][0].data.globalPorFormaDePago).toBe(false)
  })

  it.each([undefined, true])(
    '🔴 guardar otra cosa sin tocarla no la manda: una pantalla vieja no la pisa (guardada: %s)',
    async globalPorFormaDePago => {
      render(<EmisorFormModal open emisor={emisor({ globalPorFormaDePago })} onClose={() => {}} />)
      fireEvent.click(interruptor())
      guardar()
      await waitFor(() => expect(m.mutate).toHaveBeenCalled())
      expect(m.mutate.mock.calls[0][0].data).not.toHaveProperty('globalPorFormaDePago')
    },
  )

  it('los textos nuevos existen en inglés', () => {
    for (const k of [
      'globalPorFormaDePago',
      'globalUna',
      'globalPorForma',
      'globalUnaHint',
      'globalPorFormaHint',
      'globalPorFormaCambio',
    ] as const)
      expect(en.emisorForm[k]).toBeTruthy()
  })
})
