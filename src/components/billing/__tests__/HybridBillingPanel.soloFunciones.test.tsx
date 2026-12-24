// Planes libres D3a: con planes libres el plan se elige en «Tu plan»; el panel sólo maneja funciones sueltas (Codex d3 plan r1 #7).
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { HybridBillingPanel } from '../HybridBillingPanel'
import type { PasarAGratisConNombres } from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'

vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { contracts: vi.fn(), cancelContract: vi.fn(), selection: vi.fn() } }))
vi.mock('../HybridCheckout', async () => ({
  ...(await vi.importActual('../HybridCheckout')),
  HybridCheckout: ({
    sinPlanes,
    conservando,
    onClose,
  }: {
    sinPlanes?: boolean
    conservando?: boolean
    onClose?: (planId?: string) => void
  }) => (
    <>
      <p>{sinPlanes ? 'compra sin planes' : 'compra con planes'}</p>
      {conservando && <p>conservando</p>}
      {onClose && <button onClick={() => onClose()}>ver el plan</button>}
      {onClose && <button onClick={() => onClose('PREMIUM')}>ver Premium</button>}
    </>
  ),
}))
vi.mock('react-i18next', async () => {
  const { default: d } = await import('@/locales/en/billing.json')
  return {
    useTranslation: () => ({
      i18n: { language: 'en' },
      t: (k: string, p: Record<string, unknown> = {}) =>
        String(k.split('.').reduce((v: any, s) => v?.[s], d) ?? k).replace(/\{\{(\w+)\}\}/g, (_, s) => String(p[s])),
    }),
  }
})

const contrato = (id: string, kind: 'PLAN' | 'FEATURES') => ({
  id,
  name: id,
  revision: 1,
  kind,
  definition: { kind, terms: { price: 499, currency: 'MXN', taxInclusive: true, renewal: { kind: 'SAME_PRICE' } } },
  featureCodes: ['CFDI'],
  paidThrough: '2030-01-10T00:00:00Z',
  cancelAt: null,
  endedAt: null,
  pendingEffectiveAt: null,
})
const pinta = (soloFunciones?: boolean, items = [contrato('Plan', 'PLAN'), contrato('Funciones', 'FEATURES')]) => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    pageSize: 10,
  } as never)
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" checkoutOpen soloFunciones={soloFunciones} />
    </QueryClientProvider>,
  )
}
// La compra abierta (pantalla completa) deja el resto fuera del árbol accesible: se busca con `hidden`.
const articulo = (nombre: string) => screen.getByRole('heading', { name: nombre, hidden: true }).closest('article') as HTMLElement
const SE_RENUEVA = 'Renews monthly at the same price until you cancel.'

it('soloFunciones: el contrato del plan no se cancela aquí y la compra no ofrece planes; las funciones sueltas siguen', async () => {
  pinta(true)
  await screen.findByRole('heading', { name: 'Plan', hidden: true })
  expect(within(articulo('Plan')).queryByRole('button', { name: 'Cancel renewal', hidden: true })).toBeNull()
  expect(within(articulo('Funciones')).getByRole('button', { name: 'Cancel renewal', hidden: true })).toBeInTheDocument()
  expect(await screen.findByText('compra sin planes')).toBeInTheDocument()
  // Ni la página ni la ventana dicen que aquí se eligen planes; el botón es el que citan las guías.
  expect(screen.getAllByRole('heading', { name: 'Features and promotions', hidden: true })).toHaveLength(2)
  expect(screen.getByText(/^Add features to your plan\./)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Plans, features and bundles', hidden: true })).toBeNull()
  expect(screen.getByRole('button', { name: 'Explore offers and features', hidden: true })).toBeInTheDocument()
})

it('abierta con «Pasar a Gratis y conservar funciones», la ventana se llama así y lo sabe', async () => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 } as never)
  const pasarAGratis = { como: 'CAMBIAR', plan: 'Pro', gratis: 'Free' } as PasarAGratisConNombres
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel
        venueId="venue"
        canRead
        canManage
        timezone="America/Mexico_City"
        checkoutOpen
        soloFunciones
        pasarAGratis={pasarAGratis}
        conservando
      />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('conservando')).toBeInTheDocument()
  const titulo = within(screen.getByRole('dialog')).getByRole('heading', { name: 'Move to Free and keep features' })
  // En un celular el título largo va en dos líneas, no cortado con «…».
  expect(titulo.parentElement).not.toHaveClass('max-sm:*:truncate')
})

// Ya comprada, cerrar con la ✕ en vez de «Continuar» dejaba atrás «Tu plan: Pro» con su botón encendido.
it('al cerrar con la ✕, la página vuelve a leer su plan', async () => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 } as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const releer = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" checkoutOpen soloFunciones conservando />
    </QueryClientProvider>,
  )
  await screen.findByText('conservando')
  expect(releer).not.toHaveBeenCalled()
  await userEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[0])
  await waitFor(() => expect(releer).toHaveBeenCalledWith({ queryKey: ['venuePlan', 'venue'] }))
})

it('sin soloFunciones (la página de hoy): todo igual que antes', async () => {
  pinta()
  await screen.findByRole('heading', { name: 'Plan', hidden: true })
  expect(within(articulo('Plan')).getByRole('button', { name: 'Cancel renewal', hidden: true })).toBeInTheDocument()
  expect(within(articulo('Plan')).getByText(SE_RENUEVA)).toBeInTheDocument()
  expect(await screen.findByText('compra con planes')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'ver el plan' })).toBeNull()
  expect(screen.getAllByRole('heading', { name: 'Plans, features and bundles', hidden: true })).toHaveLength(2)
  expect(screen.queryByText(/^Add features to your plan\./)).toBeNull()
})

// Codex b4 sueltas r1 #2: la ventana se abre desde el final de «Tu plan»; sólo cerrarla dejaba los planes muy arriba.
it('soloFunciones: «Ver» el plan cierra la ventana y lleva a la tabla de planes; la ✕ la deja donde estaba', async () => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 } as never)
  const aLaVista = vi.fn()
  Element.prototype.scrollIntoView = aLaVista
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <section id="tu-plan-tabla" tabIndex={-1} data-testid="planes" />
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones />
    </QueryClientProvider>,
  )
  const abrir = screen.getByRole('button', { name: 'Explore offers and features' })
  await userEvent.click(abrir)
  await userEvent.click(await screen.findByRole('button', { name: 'ver el plan' }))
  await waitFor(() => expect(screen.getByTestId('planes')).toHaveFocus())
  expect(screen.queryByText('compra sin planes')).toBeNull()
  expect(aLaVista.mock.contexts).toEqual([screen.getByTestId('planes')])
  await userEvent.click(abrir)
  await screen.findByText('compra sin planes')
  await userEvent.click(within(screen.getByRole('dialog')).getAllByRole('button')[0])
  await waitFor(() => expect(screen.queryByText('compra sin planes')).toBeNull())
  await act(() => new Promise(listo => setTimeout(listo, 20))) // el foco se mueve después de cerrar
  expect(screen.getByTestId('planes')).not.toHaveFocus()
  expect(aLaVista).toHaveBeenCalledTimes(1)
})

// En el celular las tarjetas van una bajo otra: el inicio de la tabla enseña Gratis, no el plan que ofrecía el botón.
it.each([
  ['a la tarjeta de ese plan', true, 'tarjeta'],
  ['a la tabla si ese plan no tiene tarjeta', false, 'planes'],
])('soloFunciones: «Ver Plan X» baja %s', async (_caso, hayTarjeta, destino) => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 } as never)
  const aLaVista = vi.fn()
  Element.prototype.scrollIntoView = aLaVista
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <section id="tu-plan-tabla" tabIndex={-1} data-testid="planes">
        {hayTarjeta && <article id="tu-plan-PREMIUM" tabIndex={-1} data-testid="tarjeta" />}
      </section>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones />
    </QueryClientProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Explore offers and features' }))
  await userEvent.click(await screen.findByRole('button', { name: 'ver Premium' }))
  await waitFor(() => expect(screen.getByTestId(destino)).toHaveFocus())
  expect(aLaVista.mock.contexts).toEqual([screen.getByTestId(destino)])
})

// Un plan que ya no se cobraba solo (quitó su tarjeta, o Stripe canceló) decía aquí que se renovaba y arriba que no.
it('soloFunciones: si el plan se renueva lo dice «Tu plan», no su contrato; lo que sigue a su promoción se queda', async () => {
  const basico = contrato('Básico', 'FEATURES')
  Object.assign(basico.definition, { basicPlan: true })
  const promocion = contrato('Promoción', 'PLAN')
  Object.assign(promocion.definition.terms, { promotionCycles: 3, renewal: { kind: 'REPRICE', price: 1158.84 } })
  pinta(true, [contrato('Plan', 'PLAN'), basico, promocion, contrato('Funciones', 'FEATURES')])
  await screen.findByRole('heading', { name: 'Plan', hidden: true })
  expect(within(articulo('Plan')).queryByText(SE_RENUEVA)).toBeNull()
  expect(within(articulo('Básico')).queryByText(SE_RENUEVA)).toBeNull()
  expect(within(articulo('Promoción')).getByText(/^For 3 months; then .*1,158\.84 per month, tax included\.$/)).toBeInTheDocument()
  expect(within(articulo('Funciones')).getByText(SE_RENUEVA)).toBeInTheDocument()
})

it('soloFunciones (Codex d3a r1 H5): el Básico híbrido de antes es el plan aunque se guarde como funciones: tampoco se cancela aquí', async () => {
  const basico = contrato('Básico', 'FEATURES')
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items: [{ ...basico, definition: { ...basico.definition, basicPlan: true } }, contrato('Funciones', 'FEATURES')],
    total: 2,
    page: 1,
    pageSize: 10,
  } as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones />
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: 'Básico' })
  expect(within(articulo('Básico')).queryByRole('button', { name: 'Cancel renewal' })).toBeNull()
  expect(within(articulo('Funciones')).getByRole('button', { name: 'Cancel renewal' })).toBeInTheDocument()
})

it('al pasar a soloFunciones (Codex d3a r1 H4), la cancelación que estaba abierta se cierra', async () => {
  vi.mocked(hybridBilling.contracts).mockResolvedValue({
    items: [contrato('Plan', 'PLAN')],
    total: 1,
    page: 1,
    pageSize: 10,
  } as never)
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const panel = (soloFunciones: boolean) => (
    <QueryClientProvider client={cliente}>
      <HybridBillingPanel venueId="venue" canRead canManage timezone="America/Mexico_City" soloFunciones={soloFunciones} />
    </QueryClientProvider>
  )
  const { rerender } = render(panel(false))
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel renewal' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(panel(true))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
