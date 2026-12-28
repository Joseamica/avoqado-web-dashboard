/**
 * hz:3d4be3d8:D3: bajo «Caja», el dueño lee cuáles de sus cajas ya ponen solo el descuento (sólo las que traen la versión nueva).
 * Lo que se cuida: nunca dice «listo» sin datos, a una terminal o a un iPad no le pide actualizar, y sólo se pregunta con «Caja» marcada.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'
import receiptLayout from '@/locales/es/receiptLayout.json'
import type { ReceiptDevices } from '@/services/receiptLayout.service'

const svc = vi.hoisted(() => ({ getDiscountPosDevices: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import { Form } from '@/components/ui/form'
import { DondeSePoneSolo } from '../DondeSePoneSolo'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common', 'receiptLayout'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes, receiptLayout } },
  interpolation: { escapeValue: false },
})

type Aparato = ReceiptDevices['notSupporting'][number]
const aparato = (name: string, platform: string, brand: string | null = null): Aparato => ({ name, platform, brand, appVersion: '2.30.0' })
const tableta = (name: string) => aparato(name, 'POS_ANDROID')
const terminal = aparato('Terminal 1', 'TPV_ANDROID', 'NEXGO')
const ipad = aparato('iPad', 'POS_IOS')

function Arnes({ valor = 20, marcada = true }: { valor?: number; marcada?: boolean }) {
  const form = useForm({
    defaultValues: { type: 'PERCENTAGE', value: valor, scope: 'ITEM', autoApplyInPos: marcada, isAutomatic: false },
  })
  return (
    <Form {...form}>
      <DondeSePoneSolo form={form} />
    </Form>
  )
}

const pintar = (ui: ReactNode = <Arnes />) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </I18nextProvider>,
  )

/** Con esta respuesta del SERVIDOR, lo que se lee bajo «Caja» (cada renglón). */
const conAparatos = async (supporting: number, notSupporting: Aparato[] = []) => {
  svc.getDiscountPosDevices.mockResolvedValue({ supporting, notSupporting })
  pintar()
  const lineas = await screen.findAllByTestId('caja-que-ya-lo-hace')
  return lineas.map(linea => linea.textContent)
}

const NINGUNA = 'Cuando registres una caja, aquí verás si ya lo hace.'
const EN_LA_TERMINAL = 'En la terminal todavía no se pone solo: ahí tu equipo lo escoge.'
const falta = (nombres: string) => `Falta actualizar: ${nombres}. Mientras, ahí tu equipo lo escoge al cobrar.`
const todaviaNo = (nombres: string) => `En ${nombres} todavía no se pone solo: ahí tu equipo lo escoge al cobrar.`

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('Qué cajas ya ponen solo el descuento', () => {
  it('todas: «Listo en tus cajas», con el plural bien', async () => {
    expect(await conAparatos(2)).toEqual(['Listo en tus 2 cajas.'])
    cleanup()
    expect(await conAparatos(1)).toEqual(['Listo en tu caja.'])
  })

  it('faltan algunas: cuántas ya están y cuáles hay que actualizar', async () => {
    expect(await conAparatos(1, [tableta('Barra')])).toEqual(['Listo en 1 de tus 2 cajas.', falta('Barra · POS Android')])
  })

  it('ninguna lista: sólo lo que falta, sin «Listo»', async () => {
    expect(await conAparatos(0, [tableta('Barra')])).toEqual([falta('Barra · POS Android')])
  })

  it('nombra hasta 3 y cuenta el resto', async () => {
    const cuatro = ['A', 'B', 'C', 'D', 'E'].map(tableta)
    expect(await conAparatos(0, cuatro)).toEqual([falta('A · POS Android, B · POS Android, C · POS Android y 2 más')])
  })

  it('a la terminal no le pide actualizar: su propio renglón', async () => {
    expect(await conAparatos(1, [terminal])).toEqual(['Listo en tu caja.', EN_LA_TERMINAL])
  })

  it('un iPad tampoco se puede actualizar todavía: se nombra junto con la terminal', async () => {
    expect(await conAparatos(1, [ipad, terminal, tableta('Barra')])).toEqual([
      'Listo en 1 de tus 2 cajas.',
      falta('Barra · POS Android'),
      todaviaNo('iPad · POS iPad o iPhone, Terminal 1 · Terminal NEXGO'),
    ])
  })

  it('con puros iPad no dice «listo» ni «registra una caja»', async () => {
    expect(await conAparatos(0, [ipad])).toEqual([todaviaNo('iPad · POS iPad o iPhone')])
  })

  it('sin cajas registradas: lo dice, y aparte lo de la terminal si la hay', async () => {
    expect(await conAparatos(0)).toEqual([NINGUNA])
    cleanup()
    expect(await conAparatos(0, [terminal])).toEqual([NINGUNA, EN_LA_TERMINAL])
  })

  it('mientras carga no dice nada', async () => {
    svc.getDiscountPosDevices.mockReturnValue(new Promise(() => {}))
    pintar()
    await waitFor(() => expect(svc.getDiscountPosDevices).toHaveBeenCalled())
    expect(screen.queryByTestId('caja-que-ya-lo-hace')).toBeNull()
    expect(screen.queryByText(/Listo|registres/)).toBeNull()
  })

  it('si la consulta falla no estorba: ni «listo» ni hueco de carga, y «Caja» se sigue pudiendo tocar', async () => {
    svc.getDiscountPosDevices.mockRejectedValue(new Error('500'))
    const { container } = pintar()
    await waitFor(() => expect(svc.getDiscountPosDevices).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('.animate-pulse')).toBeNull())
    expect(screen.queryByText(/Listo|registres/)).toBeNull()
    expect(screen.getByRole('switch', { name: 'Caja' })).toBeEnabled()
  })

  it('sólo se pregunta con «Caja» marcada, y lo dice en una región que se anuncia sin interrumpir', async () => {
    svc.getDiscountPosDevices.mockResolvedValue({ supporting: 2, notSupporting: [] })
    pintar(<Arnes marcada={false} />)
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('switch', { name: 'Caja' }))
    const linea = await screen.findByText('Listo en tus 2 cajas.')
    expect(linea.closest('[aria-live="polite"]')).not.toBeNull()
    expect(svc.getDiscountPosDevices).toHaveBeenCalledWith('v1')

    fireEvent.click(screen.getByRole('switch', { name: 'Caja' }))
    expect(screen.queryByText('Listo en tus 2 cajas.')).toBeNull()
  })

  it('si el descuento no puede ir solo (100 %), no pregunta aunque venga marcada', () => {
    pintar(<Arnes valor={100} />)
    expect(screen.getByRole('switch', { name: 'Caja' })).toBeDisabled()
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
  })
})
