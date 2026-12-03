/**
 * hz:b0c28cec:D3 (3-dic): «Que el cliente se facture solo con el QR del ticket» de un RFC SIN comercios (un negocio que sólo usa el POS).
 * Apagado de fábrica. Con comercios ligados, o con varios RFC, no aplica: sale apagado, sin poder tocarse y con la explicación; guardar
 * manda `false`, lo mismo que se ve.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'
import en from '@/locales/en/cfdi.json'
import type { Emisor } from '@/services/cfdi.service'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ''))
}
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }),
}))

const m = vi.hoisted(() => ({ mutate: vi.fn() }))
vi.mock('@/hooks/use-cfdi', () => ({ useUpsertEmisor: () => ({ mutate: m.mutate, isPending: false }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

import { EmisorFormModal } from '../EmisorFormModal'
import { contextoAutofacturaDelRfc } from '../autofacturaSinComercio'

const f = es.emisorForm
const emisor = (over: Partial<Emisor> = {}): Emisor => ({
  id: 'e1',
  venueId: 'v1',
  rfc: 'ABC123456T1A',
  legalName: 'Empresa de Prueba',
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
const interruptor = () => screen.getByRole('switch', { name: f.autofacturaSinComercio })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: f.save }))
const enviado = async () => {
  await waitFor(() => expect(m.mutate).toHaveBeenCalled())
  return m.mutate.mock.calls[0][0].data
}

describe('EmisorFormModal · autofactura con el QR del ticket de un RFC sin comercios (D3)', () => {
  beforeEach(() => m.mutate.mockReset())

  it('🔴 RFC sin comercios y servidor viejo (sin el campo): APAGADO, con su pista; al prenderlo y guardar manda `true`', async () => {
    render(<EmisorFormModal open emisor={emisor()} comerciosLigados={0} variosRfc={false} onClose={() => {}} />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).not.toBeDisabled()
    expect(screen.getByText(f.autofacturaSinComercioHint)).toBeInTheDocument()
    fireEvent.click(interruptor())
    guardar()
    expect(await enviado()).toMatchObject({ autofacturaSinComercio: true })
  })

  it('🔴 ya prendido: se ve prendido y guardar sin tocarlo lo conserva', async () => {
    render(
      <EmisorFormModal open emisor={emisor({ autofacturaSinComercio: true })} comerciosLigados={0} variosRfc={false} onClose={() => {}} />,
    )
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
    guardar()
    expect((await enviado()).autofacturaSinComercio).toBe(true)
  })

  it('🔴 con comercios ligados: apagado, sin poder tocarse, explica que se prende en cada comercio; guardar manda `false`', async () => {
    render(
      <EmisorFormModal open emisor={emisor({ autofacturaSinComercio: true })} comerciosLigados={2} variosRfc={false} onClose={() => {}} />,
    )
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).toBeDisabled()
    expect(screen.getByText(f.autofacturaSinComercioConComercios)).toBeInTheDocument()
    guardar()
    expect((await enviado()).autofacturaSinComercio).toBe(false)
  })

  it('🔴 con varios RFC: apagado, sin poder tocarse y con su explicación', async () => {
    render(<EmisorFormModal open emisor={emisor()} comerciosLigados={0} variosRfc onClose={() => {}} />)
    expect(interruptor()).toBeDisabled()
    expect(screen.getByText(f.autofacturaSinComercioVariosRfc)).toBeInTheDocument()
    guardar()
    expect((await enviado()).autofacturaSinComercio).toBe(false)
  })

  it('🔴 un alta nueva (primer RFC) sale APAGADA y se puede prender', () => {
    render(<EmisorFormModal open emisor={null} comerciosLigados={0} variosRfc={false} onClose={() => {}} />)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).not.toBeDisabled()
  })

  it('control — las pistas dicen que el efectivo además pide «Facturar ventas en efectivo», en es y en en', () => {
    expect(f.autofacturaSinComercioHint).toContain(`«${f.invoiceCashSales}»`)
    expect(en.emisorForm.autofacturaSinComercioHint).toContain(`"${en.emisorForm.invoiceCashSales}"`)
    for (const k of [
      'autofacturaSinComercio',
      'autofacturaSinComercioHint',
      'autofacturaSinComercioConComercios',
      'autofacturaSinComercioVariosRfc',
    ])
      expect((en.emisorForm as Record<string, string>)[k]).toBeTruthy()
  })

  it('🔴 la página le dice al formulario si aplica: un solo RFC sin comercios sí; con comercios o con otro RFC (también en el alta) no', () => {
    const uno = [{ id: 'e1' }]
    const dos = [{ id: 'e1' }, { id: 'e2' }]
    const comercios = [{ fiscalEmisorId: 'e1' }, { fiscalEmisorId: 'e2' }, { fiscalEmisorId: 'e1' }]
    expect(contextoAutofacturaDelRfc({ id: 'e1' }, uno, [])).toEqual({ comerciosLigados: 0, variosRfc: false })
    expect(contextoAutofacturaDelRfc({ id: 'e1' }, uno, comercios)).toEqual({ comerciosLigados: 2, variosRfc: false })
    expect(contextoAutofacturaDelRfc({ id: 'e2' }, dos, [])).toEqual({ comerciosLigados: 0, variosRfc: true })
    // Alta: el primer RFC sí aplica; un segundo RFC ya no.
    expect(contextoAutofacturaDelRfc(null, [], [])).toEqual({ comerciosLigados: 0, variosRfc: false })
    expect(contextoAutofacturaDelRfc(null, uno, [])).toEqual({ comerciosLigados: 0, variosRfc: true })
  })
})
