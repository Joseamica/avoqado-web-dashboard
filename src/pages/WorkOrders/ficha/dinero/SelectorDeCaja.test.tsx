// A qué caja entra el efectivo: lo que la persona ve y la caja que le queda a la ventana. Textos reales de es/.
import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import type { CajasAbiertas } from '@/types/workOrder'

const getCashRegisters = vi.hoisted(() => vi.fn())
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), getCashRegisters }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))

import { SelectorDeCaja, type Caja } from './SelectorDeCaja'

const PRINCIPAL: Caja = { register: 'PRINCIPAL', name: 'Caja principal', openedAt: '2027-01-10T15:05:00.000Z', openedBy: 'María' }
const BARRA: Caja = { register: 'caja-2', name: 'Barra', openedAt: '2027-01-10T16:30:00.000Z', openedBy: null }
const hay = (...open: Caja[]): CajasAbiertas => ({ open, usesCash: true })

let qc: QueryClient
let elegida: Caja | null | undefined
function Ventana({ error }: { error?: string }) {
  const [caja, setCaja] = useState<Caja | null>()
  elegida = caja
  return <SelectorDeCaja venueId="v1" valor={caja} onCambio={setCaja} error={error} />
}
const reposo = () => act(() => new Promise<void>(listo => setTimeout(listo, 20)))
async function pintar(error?: string) {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({ lng: 'es', defaultNS: 'common', resources: { es: { common, workOrders } } })
  const arbol = (e?: string) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={qc}>
        <Ventana error={e} />
      </QueryClientProvider>
    </I18nextProvider>
  )
  const vista = render(arbol(error))
  await reposo()
  return { ...vista, conError: (e: string) => vista.rerender(arbol(e)) }
}
/** Como tras un guardado que falla: las cajas se vuelven a pedir. */
const releer = async () => {
  await act(() => qc.invalidateQueries({ queryKey: ['work-orders', 'v1'] }))
  await reposo()
}

beforeEach(() => {
  qc = new QueryClient()
  getCashRegisters.mockReset()
})

describe('SelectorDeCaja', () => {
  it('una abierta viene puesta, y se ve cuál', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL))
    await pintar()
    expect(elegida).toEqual(PRINCIPAL)
    expect(screen.getByText('El efectivo entra a «Caja principal».')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('con dos no viene ninguna puesta: se escoge, y cada una dice desde cuándo está abierta y quién la abrió', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, BARRA))
    await pintar()
    expect(elegida).toBeUndefined()
    expect(screen.getByRole('group', { name: '¿A qué caja entra el efectivo?' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio').map(r => r.getAttribute('aria-checked'))).toEqual(['false', 'false'])
    expect(screen.getByRole('radio', { name: /Caja principal/ }).closest('label')).toHaveTextContent(
      'Abierta el 10 ene 2027, 9:05 a.m. · María',
    )
    fireEvent.click(screen.getByRole('radio', { name: /Barra/ }))
    expect(elegida).toEqual(BARRA)
  })

  it('ninguna abierta y el negocio sí usa caja: dice qué hacer, y al abrirla en el punto de venta se revisa otra vez aquí', async () => {
    getCashRegisters.mockResolvedValue(hay())
    await pintar()
    expect(elegida).toBeUndefined()
    expect(screen.getByText('Abre la caja en el punto de venta para recibir efectivo.')).toBeInTheDocument()
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL))
    fireEvent.click(screen.getByRole('button', { name: 'Ya la abrí' }))
    await reposo()
    expect(elegida).toEqual(PRINCIPAL)
    expect(screen.queryByText(/^Abre la caja/)).toBeNull()
  })

  it('nunca ha usado caja: no se pregunta', async () => {
    getCashRegisters.mockResolvedValue({ open: [], usesCash: false })
    const { container } = await pintar()
    expect(elegida).toBeNull()
    expect(container).toBeEmptyDOMElement()
  })

  it('mientras se revisan se dice; todavía no hay caja', async () => {
    getCashRegisters.mockReturnValue(new Promise(() => undefined))
    await pintar()
    expect(screen.getByText('Revisando qué cajas están abiertas…')).toBeInTheDocument()
    expect(elegida).toBeUndefined()
  })

  it('🔴 si no se pudieron leer no dice que están cerradas: lo dice y deja reintentar', async () => {
    getCashRegisters.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }))
    await pintar()
    expect(elegida).toBeUndefined()
    expect(screen.queryByText(/^Abre la caja/)).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos revisar qué cajas están abiertas.')
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL))
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await reposo()
    expect(elegida).toEqual(PRINCIPAL)
  })

  it('🔴 la escogida se cerró: al releer se suelta, sin pasarse sola a otra, y se queda el motivo', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, BARRA, { ...BARRA, register: 'caja-3', name: 'Terraza' }))
    const { conError } = await pintar()
    fireEvent.click(screen.getByRole('radio', { name: /Barra/ }))
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, { ...BARRA, register: 'caja-3', name: 'Terraza' }))
    conError('Esa caja ya se cerró. Escoge otra.')
    await releer()
    expect(elegida).toBeUndefined()
    expect(screen.getByRole('alert')).toHaveTextContent('Esa caja ya se cerró. Escoge otra.')
    expect(screen.queryByRole('radio', { name: /Barra/ })).toBeNull()
  })

  it('🔴 eran dos y se cerró la escogida: la que queda no se pone sola, porque los billetes pueden estar en el otro cajón', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, BARRA))
    await pintar()
    fireEvent.click(screen.getByRole('radio', { name: /Barra/ }))
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL))
    await releer()
    expect(elegida).toBeUndefined()
    expect(screen.queryByText(/^El efectivo entra a/)).toBeNull()
    const queda = screen.getByRole('radio', { name: /Caja principal/ })
    expect(queda).not.toBeChecked()
    await releer()
    expect(elegida).toBeUndefined()
    fireEvent.click(queda)
    expect(elegida).toEqual(PRINCIPAL)
    expect(queda).toBeChecked()
  })

  it('🔴 tampoco si la única, que venía puesta, se cerró y abrieron otra', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL))
    await pintar()
    getCashRegisters.mockResolvedValue(hay())
    await releer()
    getCashRegisters.mockResolvedValue(hay(BARRA))
    fireEvent.click(screen.getByRole('button', { name: 'Ya la abrí' }))
    await reposo()
    expect(elegida).toBeUndefined()
    expect(screen.getByRole('radio', { name: /Barra/ })).not.toBeChecked()
  })

  it('el lector de pantalla oye qué falta, en el grupo a donde se le lleva y en el de las opciones', async () => {
    const enElGrupo = () => screen.getByRole('group', { name: '¿A qué caja entra el efectivo?' })
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, BARRA))
    const { conError } = await pintar()
    expect(screen.getByRole('radiogroup')).toBeValid()
    expect(enElGrupo()).not.toHaveAttribute('aria-describedby')
    conError('Escoge a qué caja entra.')
    expect(enElGrupo()).toHaveAccessibleDescription('Escoge a qué caja entra.')
    expect(screen.getByRole('radiogroup')).toHaveAccessibleDescription('Escoge a qué caja entra.')
    expect(screen.getByRole('radiogroup')).toBeInvalid()
    getCashRegisters.mockResolvedValue(hay())
    await releer()
    expect(enElGrupo()).toHaveAccessibleDescription('Abre la caja en el punto de venta para recibir efectivo.')
  })

  it('una relectura con la escogida todavía abierta no la suelta', async () => {
    getCashRegisters.mockResolvedValue(hay(PRINCIPAL, BARRA))
    await pintar()
    fireEvent.click(screen.getByRole('radio', { name: /Barra/ }))
    getCashRegisters.mockResolvedValue({ ...hay(PRINCIPAL, BARRA) })
    await releer()
    expect(elegida).toEqual(BARRA)
    expect(screen.getByRole('radio', { name: /Barra/ })).toBeChecked()
  })
})
