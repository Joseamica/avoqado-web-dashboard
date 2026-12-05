/**
 * Varias cajas (hz:de3ca3e4:D1, Task 12): «Caja de este aparato» en la ficha. Sólo «Caja principal» y «Ninguna» (las cajas extra
 * son de la parte 2). Los textos se afirman en español, tal cual los fija el plan.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/tpv.json'

// jsdom no implementa la captura del puntero que usa el Select de Radix al abrirse.
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}

const h = vi.hoisted(() => ({ permisos: [] as string[], setCaja: vi.fn() }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/services/tpv.service', () => ({ setCajaDelAparato: h.setCaja }))
// El `t` de verdad con el JSON en español: así la prueba afirma el texto exacto, no la llave.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => {
      const v = k.split('.').reduce<unknown>((acc, p) => (acc as Record<string, unknown> | undefined)?.[p], es)
      if (typeof v !== 'string') return k
      return v.replace(/\{\{(\w+)\}\}/g, (_m, n: string) => o?.[n] ?? '')
    },
  }),
}))

import { CajaDeEsteAparato, type FichaDeLaCaja } from '../components/CajaDeEsteAparato'

const PRINCIPAL = 'Caja principal'
const NINGUNA = 'Ninguna — no pide caja; su efectivo sólo sale en «Cierre del día»'
const APLICA = 'Cambia desde el siguiente cobro (si el aparato está sin internet, al conectarse). Lo que ya cobró se queda en su caja.'

const pos = (extra: Partial<FichaDeLaCaja> = {}): FichaDeLaCaja => ({
  id: 't1',
  name: 'Caja 1',
  type: 'POS_ANDROID',
  cashRegisterId: null,
  sinCaja: false,
  caja: { id: null, nombre: PRINCIPAL, ninguna: false, efectiva: true },
  ...extra,
})
const respuesta = (ninguna: boolean, efectiva = true) => ({
  caja: { id: null, nombre: ninguna ? 'Ninguna' : PRINCIPAL, ninguna, efectiva },
  cambio: true,
  efectivoHoyEnLaAnterior: null,
})

const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const conCliente = (qc: QueryClient, tpv: FichaDeLaCaja) => (
  <QueryClientProvider client={qc}>
    <CajaDeEsteAparato venueId="v1" tpv={tpv} />
  </QueryClientProvider>
)
const pintar = (tpv: FichaDeLaCaja) => render(conCliente(cliente(), tpv))

const selector = () => screen.getByRole('combobox', { name: 'Caja de este aparato' })

describe('CajaDeEsteAparato', () => {
  beforeEach(() => {
    h.permisos = ['cash-registers:manage']
  })

  it('muestra la caja del aparato y ofrece «Caja principal» y «Ninguna» en un POS', async () => {
    const user = userEvent.setup()
    pintar(pos())
    expect(selector()).toHaveTextContent(PRINCIPAL)
    await user.click(selector())
    expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual([PRINCIPAL, NINGUNA])
  })

  it('un aparato en «Ninguna» lo dice', () => {
    pintar(pos({ sinCaja: true, caja: { id: null, nombre: 'Ninguna', ninguna: true, efectiva: true } }))
    expect(selector()).toHaveTextContent(NINGUNA)
  })

  it('al cambiar llama al PUT, dice «Guardando…» mientras tanto y luego cuándo aplica', async () => {
    const user = userEvent.setup()
    let responder: (r: unknown) => void = () => {}
    h.setCaja.mockReturnValue(new Promise(r => (responder = r)))
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(h.setCaja).toHaveBeenCalledWith('v1', 't1', 'NINGUNA')
    expect(selector()).toBeDisabled()
    expect(selector()).toHaveTextContent('Guardando…')
    responder(respuesta(true))
    expect(await screen.findByText(APLICA)).toBeInTheDocument()
    await waitFor(() => expect(selector()).toBeEnabled())
    expect(selector()).toHaveTextContent(NINGUNA)
  })

  it('con efectiva: false dice que hay que actualizar la app', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(true, false))
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(await screen.findByText('Actualiza la app de Caja 1 para pasarla a Ninguna')).toBeInTheDocument()
  })

  it('si el SERVIDOR lo rechaza, sale su texto y el selector regresa a lo de antes', async () => {
    const user = userEvent.setup()
    h.setCaja.mockRejectedValue({
      response: { status: 409, data: { message: 'Este aparato ya no es de esta sucursal. Recarga la página.', code: 'TERMINAL_MOVED' } },
    })
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Este aparato ya no es de esta sucursal. Recarga la página.')
    expect(selector()).toHaveTextContent(PRINCIPAL)
    expect(screen.queryByText(APLICA)).not.toBeInTheDocument()
  })

  it('M1: un 403 de permisos dice el texto propio, no «Forbidden»', async () => {
    const user = userEvent.setup()
    h.setCaja.mockRejectedValue({
      response: { status: 403, data: { error: 'Forbidden', message: "Permission 'cash-registers:manage' required" } },
    })
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Necesitas el permiso «Administrar cajas» para cambiarla.')
    expect(screen.queryByText('Forbidden')).not.toBeInTheDocument()
  })

  it('M2: al releerse la ficha con otro valor, manda la ficha y no la respuesta vieja del PUT', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(true))
    const qc = cliente()
    const { rerender } = render(conCliente(qc, pos()))
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    await waitFor(() => expect(selector()).toHaveTextContent(NINGUNA))
    // Otro gerente la regresó a la principal antes de la relectura: la ficha nueva lo dice.
    rerender(conCliente(qc, pos({ caja: { id: null, nombre: PRINCIPAL, ninguna: false, efectiva: true } })))
    expect(selector()).toHaveTextContent(PRINCIPAL)
  })

  it('sin respuesta (red) no finge: no sabe si quedó y relee', async () => {
    const user = userEvent.setup()
    h.setCaja.mockRejectedValue({ message: 'Network Error' })
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No supimos si se guardó')
  })

  it('doble elección rápida: un solo PUT (el selector se apaga mientras guarda)', async () => {
    const user = userEvent.setup()
    h.setCaja.mockReturnValue(new Promise(() => {}))
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    await user.click(selector())
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
    expect(h.setCaja).toHaveBeenCalledTimes(1)
  })

  it('sin «Administrar cajas» el selector está apagado y dice por qué', () => {
    h.permisos = []
    pintar(pos())
    expect(selector()).toBeDisabled()
    expect(screen.getByText('Necesitas el permiso «Administrar cajas» para cambiarla.')).toBeInTheDocument()
  })

  it('una TPV no ofrece «Ninguna»', async () => {
    const user = userEvent.setup()
    pintar(pos({ type: 'TPV_ANDROID' }))
    await user.click(selector())
    expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual([PRINCIPAL])
  })

  it('sin `caja` en la ficha (impresora, KDS, SERVIDOR viejo o lectura fallida) el renglón no sale', () => {
    pintar(pos({ type: 'KDS', caja: undefined }))
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('app vieja: al abrir ya muestra lo que pide la ficha y dice que hay que actualizar', () => {
    pintar(pos({ sinCaja: true, caja: { id: null, nombre: PRINCIPAL, ninguna: false, efectiva: false, fichaNombre: 'Ninguna' } }))
    expect(selector()).toHaveTextContent(NINGUNA)
    expect(screen.getByText('Actualiza la app de Caja 1 para pasarla a Ninguna')).toBeInTheDocument()
    expect(h.setCaja).not.toHaveBeenCalled()
  })

  it('una caja extra de la ficha se ve por su nombre (sin elegirse) y deja pasar a la principal', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(false))
    pintar(pos({ cashRegisterId: 'cr1', caja: { id: 'cr1', nombre: 'Barra', ninguna: false, efectiva: true } }))
    expect(selector()).toHaveTextContent('Barra')
    await user.click(selector())
    expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['Barra', PRINCIPAL, NINGUNA])
    expect(screen.getByRole('option', { name: 'Barra' })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('option', { name: PRINCIPAL }))
    expect(h.setCaja).toHaveBeenCalledWith('v1', 't1', 'PRINCIPAL')
  })

  it('caja extra pedida por la ficha con app vieja: muestra la extra y el aviso con su nombre', () => {
    pintar(pos({ cashRegisterId: 'cr1', caja: { id: null, nombre: PRINCIPAL, ninguna: false, efectiva: false, fichaNombre: 'Barra' } }))
    expect(selector()).toHaveTextContent('Barra')
    expect(screen.getByText('Actualiza la app de Caja 1 para pasarla a Barra')).toBeInTheDocument()
  })
})
