/**
 * hz:b0c28cec:D3 (3-dic) y hz:9d7aece9:D2 (30-dic): «Que el cliente se facture solo con el QR del ticket» es el interruptor del NEGOCIO: vale
 * para lo cobrado sin terminal y para los comercios que nadie ha agregado, tenga o no comercios agregados. Apagado de fábrica. Con varios RFC
 * no aplica: sale apagado, sin poder tocarse y con la explicación. Sólo se manda si la persona lo movió.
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
const interruptor = () => screen.getByRole('switch', { name: f.autofacturaDelNegocio })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: f.save }))
const enviado = async () => {
  await waitFor(() => expect(m.mutate).toHaveBeenCalled())
  return m.mutate.mock.calls[0][0].data
}

describe('EmisorFormModal · el interruptor del negocio para el QR del ticket', () => {
  beforeEach(() => m.mutate.mockReset())
  const pintar = (e: Emisor | null, props: { variosRfc?: boolean; sinLigar?: string[] } = {}) =>
    render(<EmisorFormModal open emisor={e} onClose={() => {}} {...props} />)

  it('🔴 sin el dato (servidor viejo): APAGADO, con su pista; al prenderlo y guardar manda `true`', async () => {
    pintar(emisor())
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).not.toBeDisabled()
    expect(screen.getByText(f.autofacturaDelNegocioHint)).toBeInTheDocument()
    fireEvent.click(interruptor())
    guardar()
    expect(await enviado()).toMatchObject({ autofacturaDelNegocio: true })
  })

  it('🔴 ya prendido: se ve prendido y se puede apagar', async () => {
    pintar(emisor({ autofacturaSinComercio: true }))
    expect(interruptor()).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(interruptor())
    guardar()
    expect(await enviado()).toMatchObject({ autofacturaDelNegocio: false })
  })

  it.each([true, false])('🔴 guardar otra cosa sin tocarlo (%s) NO lo manda: otra persona pudo moverlo mientras tanto', async guardado => {
    pintar(emisor({ autofacturaSinComercio: guardado }))
    guardar()
    const data = await enviado()
    expect(data).not.toHaveProperty('autofacturaDelNegocio')
    expect(data).not.toHaveProperty('autofacturaSinComercio')
  })

  it('🔴 con varios RFC: apagado, sin poder tocarse, con su explicación, y no se manda', async () => {
    pintar(emisor({ autofacturaSinComercio: true }), { variosRfc: true })
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).toBeDisabled()
    expect(screen.getByText(f.autofacturaVariosRfc)).toBeInTheDocument()
    guardar()
    expect(await enviado()).not.toHaveProperty('autofacturaDelNegocio')
  })

  it('🔴 un alta nueva (primer RFC) sale APAGADA y se puede prender', () => {
    pintar(null)
    expect(interruptor()).toHaveAttribute('aria-checked', 'false')
    expect(interruptor()).not.toBeDisabled()
  })

  it('control — las pistas dicen que el efectivo además pide «Facturar ventas en efectivo», en es y en en', () => {
    expect(f.autofacturaDelNegocioHint).toContain(`«${f.invoiceCashSales}»`)
    expect(en.emisorForm.autofacturaDelNegocioHint).toContain(`"${en.emisorForm.invoiceCashSales}"`)
    expect(f.autofacturaDelNegocioHint).toContain(`«${es.merchants.autofacturaEnabled}»`)
    expect(en.emisorForm.autofacturaDelNegocioHint).toContain(`"${en.merchants.autofacturaEnabled}"`)
  })
})
