/**
 * Varias cajas (hz:de3ca3e4:D1, Task 12): «Caja de este aparato» en la ficha. Sólo «Caja principal» y «Ninguna» (las cajas extra
 * son de la parte 2). Los textos se afirman en español, tal cual los fija el plan.
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/tpv.json'

// jsdom no implementa la captura del puntero que usa el Select de Radix al abrirse.
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}

const h = vi.hoisted(() => ({ permisos: [] as string[], setCaja: vi.fn(), getTpv: vi.fn() }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p) }) }))
vi.mock('@/services/tpv.service', () => ({ setCajaDelAparato: h.setCaja, getTpvById: h.getTpv }))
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
const NINGUNA = 'Ninguna — no pide caja; su efectivo sale aparte, en «Efectivo sin corte»'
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

  it('un aparato en «Ninguna» lo dice, corto en el selector cerrado (el texto largo no cabe y se cortaba)', () => {
    pintar(pos({ sinCaja: true, caja: { id: null, nombre: 'Ninguna', ninguna: true, efectiva: true } }))
    expect(selector()).toHaveTextContent(/^Ninguna$/)
    expect(selector()).not.toHaveTextContent(NINGUNA)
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
    expect(selector()).toHaveTextContent(/^Ninguna$/)
  })

  it('con efectiva: false dice que hay que actualizar la app', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(true, false))
    pintar(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    expect(await screen.findByText('Actualiza la app de Caja 1 para pasarla a Ninguna')).toBeInTheDocument()
    // full-testing v12 D-1: los dos textos juntos se contradicen (todavía no cambia: falta actualizar la app).
    expect(screen.queryByText(APLICA)).not.toBeInTheDocument()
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

  // M2 / Codex r1 #6: con el QueryClient de verdad, como la ficha (`['tpv', venueId, tpvId]`). Si la relectura trae lo mismo que había
  // antes de guardar, React Query conserva la MISMA referencia de `caja`: compararla no sirve para saber que ya se releyó.
  const conFichaReal = (fichaAlAbrir: FichaDeLaCaja) => {
    const qc = cliente()
    qc.setQueryData(['tpv', 'v1', 't1'], fichaAlAbrir)
    function Ficha() {
      const { data } = useQuery({
        queryKey: ['tpv', 'v1', 't1'],
        queryFn: () => h.getTpv() as Promise<FichaDeLaCaja>,
        staleTime: Infinity, // sólo relee al guardar (invalidateQueries), como pasa con la ficha abierta
      })
      return data ? <CajaDeEsteAparato venueId="v1" tpv={data} /> : null
    }
    return render(
      <QueryClientProvider client={qc}>
        <Ficha />
      </QueryClientProvider>,
    )
  }

  it('M2: otro dueño la regresó antes de la relectura: manda la ficha releída aunque traiga lo mismo que antes', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(true))
    h.getTpv.mockResolvedValue(pos()) // el SERVIDOR ya dice «Caja principal» otra vez
    conFichaReal(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    await waitFor(() => expect(h.getTpv).toHaveBeenCalled())
    await waitFor(() => expect(selector()).toHaveTextContent(PRINCIPAL))
  })

  it('M2: si la relectura trae lo guardado, se queda en lo guardado', async () => {
    const user = userEvent.setup()
    h.setCaja.mockResolvedValue(respuesta(true))
    h.getTpv.mockResolvedValue(pos({ sinCaja: true, caja: { id: null, nombre: 'Ninguna', ninguna: true, efectiva: true } }))
    conFichaReal(pos())
    await user.click(selector())
    await user.click(await screen.findByRole('option', { name: NINGUNA }))
    await waitFor(() => expect(h.getTpv).toHaveBeenCalled())
    await waitFor(() => expect(selector()).toBeEnabled())
    await waitFor(() => expect(selector()).toHaveTextContent(/^Ninguna$/))
    expect(screen.getByText(APLICA)).toBeInTheDocument()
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
    expect(selector()).toHaveTextContent(/^Ninguna$/)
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
