/** Capturar la retención, con los hooks reales: sólo viaja lo que se tocó y el SERVIDOR conserva lo demás, así que una lectura vieja nunca borra nada. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { getSalesRetention, setSalesRetention } from '@/services/fiscal/salesRetention.service'
import { RetencionCard } from './Isr'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { mes?: string }) => (o?.mes ? `${k} ${o.mes}` : k), i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const avisos = vi.hoisted(() => [] as { title: string }[])
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => void avisos.push(a) }) }))
vi.mock('@/services/fiscal/salesRetention.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/salesRetention.service')>()),
  getSalesRetention: vi.fn(),
  setSalesRetention: vi.fn(),
}))

const campo = (n: 'isr' | 'iva' | 'note') => screen.getByLabelText(`isr.retencion.${n}Label`) as HTMLInputElement
const escribe = (n: 'isr' | 'iva' | 'note', value: string) => fireEvent.change(campo(n), { target: { value } })
const guarda = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'isr.retencion.save' })).toBeEnabled())
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'isr.retencion.save' })))
}
const mandado = () => vi.mocked(setSalesRetention).mock.lastCall?.[1]
const lectura = (isr: number, iva: number, note: string | null = null) => ({
  isrRetenidoCents: isr,
  ivaRetenidoCents: iva,
  note,
  hasEntry: isr + iva > 0,
})
const boton = () => screen.getByRole('button', { name: 'isr.retencion.save' })

let cliente: QueryClient
let llega: (d: unknown) => Promise<void>
const abrir = (period = '2026-12') =>
  render(
    <QueryClientProvider client={cliente}>
      <RetencionCard period={period} enabled />
    </QueryClientProvider>,
  )
beforeEach(() => {
  avisos.length = 0
  cliente = new QueryClient()
  vi.mocked(setSalesRetention)
    .mockReset()
    .mockResolvedValue(lectura(0, 80_00) as never)
  vi.mocked(getSalesRetention)
    .mockReset()
    .mockImplementation(() => new Promise(r => (llega = d => act(async () => r(d as never)))))
})

it('🔴 sólo viaja lo que se tocó: con una lectura de antes, capturar el ISR no borra el IVA retenido', async () => {
  abrir()
  await llega(lectura(0, 0)) // otra sucursal con el mismo RFC ya guardó $80 de IVA, y aquí no se sabe
  escribe('isr', '30')
  await guarda()
  expect(mandado()).toEqual({ period: '2026-12', isrRetenidoCents: 30_00 })
})

it('la primera vez, guardar sin tocar nada dice que no hubo retenciones', async () => {
  abrir()
  await llega(lectura(0, 0))
  await guarda()
  expect(mandado()).toEqual({ period: '2026-12' })
})

it('vaciar un campo sí lo borra; ya capturada y sin tocar nada no hay qué guardar', async () => {
  abrir()
  await llega(lectura(10_00, 80_00, 'Cliente X'))
  await waitFor(() => expect(campo('iva')).toHaveValue(80))
  expect(boton()).toBeDisabled()
  escribe('iva', '')
  escribe('note', ' ')
  await guarda()
  expect(mandado()).toEqual({ period: '2026-12', ivaRetenidoCents: 0, note: null })
})

it('🔴 una lectura que llega tarde no borra lo que se está escribiendo, y llena lo que nadie tocó', async () => {
  abrir()
  await llega(lectura(0, 0))
  escribe('isr', '30')
  act(() => void cliente.invalidateQueries())
  await llega(lectura(0, 80_00))
  expect(campo('isr')).toHaveValue(30)
  await waitFor(() => expect(campo('iva')).toHaveValue(80))
})

it('🔴 al volver con internet lento enseña lo que se acaba de guardar', async () => {
  const pantalla = abrir()
  await llega(lectura(0, 0))
  escribe('iva', '80')
  await guarda()
  pantalla.unmount()
  abrir()
  expect(campo('iva')).toHaveValue(80)
})

it('🔴 si sale y regresa mientras todavía se guarda, la tarjeta espera a que termine y enseña lo guardado', async () => {
  let termina = (_: unknown) => {}
  vi.mocked(setSalesRetention).mockImplementation(() => new Promise(r => (termina = r)) as never)
  const pantalla = abrir()
  await llega(lectura(0, 0))
  escribe('iva', '80')
  await guarda()
  pantalla.unmount()
  abrir()
  expect(campo('isr')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'isr.retencion.saving' })).toBeDisabled()
  await act(async () => termina(lectura(0, 80_00)))
  await waitFor(() => expect(campo('iva')).toHaveValue(80))
  expect(campo('isr')).toBeEnabled()
})

it.each([
  [
    'el SERVIDOR lo rechaza: dice que no se guardó y por qué',
    'saveError',
    { response: { status: 400, data: { message: 'No va en negativo.' } } },
  ],
  [
    'se pierde la respuesta: dice que no se sabe, no que falló',
    'unconfirmed',
    { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } },
  ],
])('🔴 sale y regresa mientras se guarda, y %s (una vez)', async (_caso, texto, error) => {
  let rechaza = (_: unknown) => {}
  vi.mocked(setSalesRetention).mockImplementation(() => new Promise((_, r) => (rechaza = r)) as never)
  const pantalla = abrir()
  await llega(lectura(0, 0))
  escribe('iva', '-80')
  await guarda()
  pantalla.unmount()
  abrir()
  await act(async () => rechaza(error))
  await waitFor(() =>
    expect(avisos).toEqual([
      { title: `isr.retencion.${texto} diciembre de 2026`, description: error.response.data.message, variant: 'destructive' },
    ]),
  )
})

it('🔴 doble clic en «Guardar»: un solo envío y un solo aviso, que dice de qué mes es', async () => {
  abrir()
  await llega(lectura(0, 0))
  escribe('iva', '80')
  await waitFor(() => expect(boton()).toBeEnabled())
  await act(async () => (fireEvent.click(boton()), void fireEvent.click(boton())))
  await waitFor(() => expect(avisos).toEqual([{ title: 'isr.retencion.saved diciembre de 2026' }]))
  await act(async () => void fireEvent.click(boton())) // el segundo clic llega cuando el SERVIDOR ya contestó
  expect(setSalesRetention).toHaveBeenCalledTimes(1)
  expect(avisos).toHaveLength(1)
})

it('🔴 mientras se guarda un mes, el que se abre no dice «Guardando…»', async () => {
  vi.mocked(setSalesRetention).mockImplementation(() => new Promise(() => {}) as never)
  const noviembre = abrir('2026-11')
  await llega(lectura(0, 0))
  escribe('iva', '125')
  await guarda()
  noviembre.unmount()
  abrir('2026-12')
  await llega(lectura(0, 0))
  await waitFor(() => expect(screen.getByRole('button', { name: 'isr.retencion.save' })).toBeEnabled())
})
