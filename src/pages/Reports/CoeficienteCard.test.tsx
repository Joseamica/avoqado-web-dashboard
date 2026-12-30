/** El coeficiente de utilidad, con el hook real (hz:f2a864fc:D5): quien sale mientras se guarda también se entera de si se guardó. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { getProfitCoefficient, setProfitCoefficient } from '@/services/fiscal/isr.service'
import { CoeficienteCard } from './Isr'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { mes?: string }) => (o?.mes ? `${k} ${o.mes}` : k), i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
const avisos = vi.hoisted(() => [] as { title: string; description?: string }[])
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => void avisos.push(a) }) }))
vi.mock('@/services/fiscal/isr.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/isr.service')>()),
  getProfitCoefficient: vi.fn(),
  setProfitCoefficient: vi.fn(),
}))

const coef = () => screen.getByLabelText('isr.coeficiente.coefLabel') as HTMLInputElement
let responde: { bien: (x: unknown) => void; mal: (x: unknown) => void }
beforeEach(() => {
  avisos.length = 0
  vi.mocked(setProfitCoefficient).mockReset()
  vi.mocked(getProfitCoefficient).mockResolvedValue({ coeficiente: 0.1, desde: '2026-01', ptuPagadaCents: 0 } as never)
  vi.mocked(setProfitCoefficient).mockImplementation(() => new Promise((bien, mal) => (responde = { bien, mal })) as never)
})

/** Escribe 0.2 en julio, toca «Guardar» y, si `sale`, abre agosto antes de que conteste el SERVIDOR. */
async function guarda(sale: boolean) {
  const cliente = new QueryClient()
  const tarjeta = (period: string) => (
    <QueryClientProvider client={cliente}>
      <CoeficienteCard key={period} period={period} enabled />
    </QueryClientProvider>
  )
  const pantalla = render(tarjeta('2026-07'))
  await waitFor(() => expect(coef()).toBeEnabled())
  fireEvent.input(coef(), { target: { value: '0.2' } })
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /isr\.coeficiente\.save/ })))
  if (sale) pantalla.rerender(tarjeta('2026-08'))
}
const rechazo = { response: { status: 400, data: { message: 'El coeficiente debe ser menor a 10,000.' } } }
const perdida = { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } }

it.each([
  ['sigue en la pantalla', false],
  ['ya abrió otro mes', true],
])('🔴 el SERVIDOR lo rechaza y la persona %s: se le dice una vez, con el mes y el motivo', async (_caso, sale) => {
  await guarda(sale)
  await act(async () => responde.mal(rechazo))
  await waitFor(() =>
    expect(avisos).toEqual([
      { title: 'isr.coeficiente.saveError julio de 2026', description: rechazo.response.data.message, variant: 'destructive' },
    ]),
  )
  if (!sale) expect(coef()).toHaveValue(0.2) // lo escrito no se pierde
})

it('🔴 se pierde la respuesta: dice que no se sabe, no que falló, y vuelve a leer lo guardado', async () => {
  await guarda(false)
  const lecturas = vi.mocked(getProfitCoefficient).mock.calls.length
  await act(async () => responde.mal(perdida))
  await waitFor(() =>
    expect(avisos).toEqual([
      { title: 'isr.coeficiente.unconfirmed julio de 2026', description: perdida.response.data.message, variant: 'destructive' },
    ]),
  )
  expect(vi.mocked(getProfitCoefficient).mock.calls.length).toBeGreaterThan(lecturas)
  expect(coef()).toHaveValue(0.2)
})

it('🔴 «Guardar» no se apaga porque la pantalla no vea cambios: otra persona pudo cambiarlo y aquí no se sabe', async () => {
  vi.mocked(getProfitCoefficient).mockResolvedValue({
    coeficiente: 0.1,
    desde: '2026-07',
    ptuPagadaCents: 100_00, // el gerente ya lo dejó en $750
    capturadoEnEsteMes: true,
  } as never)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CoeficienteCard period="2026-07" enabled />
    </QueryClientProvider>,
  )
  const ptu = screen.getByLabelText('isr.coeficiente.ptuLabel')
  const boton = screen.getByRole('button', { name: /isr\.coeficiente\.save/ })
  await waitFor(() => expect(ptu).toHaveValue(100))
  expect(boton).toBeEnabled() // seleccionar los $100 y pegar «100» no avisa que se tocó
  fireEvent.input(ptu, { target: { value: '' } })
  fireEvent.input(ptu, { target: { value: '100' } })
  await act(async () => void fireEvent.click(boton))
  expect(vi.mocked(setProfitCoefficient).mock.lastCall?.[1]).toEqual({ period: '2026-07', ptuPagadaCents: 100_00 }) // sin el coeficiente: el SERVIDOR conserva el vigente (D7)
})

it('volver a escribir el coeficiente sí lo manda; borrarlo no se puede guardar', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CoeficienteCard period="2026-07" enabled />
    </QueryClientProvider>,
  )
  const boton = screen.getByRole('button', { name: /isr\.coeficiente\.save/ })
  await waitFor(() => expect(coef()).toHaveValue(0.1)) // heredado de enero
  fireEvent.input(coef(), { target: { value: '' } })
  expect(boton).toBeDisabled()
  fireEvent.input(coef(), { target: { value: '0.1' } })
  await act(async () => void fireEvent.click(boton))
  expect(vi.mocked(setProfitCoefficient).mock.lastCall?.[1]).toEqual({ period: '2026-07', coeficiente: 0.1 })
})

// Pegar «0.1» sobre el 0.1 que ya se veía: el texto queda igual y React no llama a `onChange`, pero la persona sí lo capturó (Codex r15).
it('🔴 pegar el mismo número que ya se veía cuenta como capturarlo: se manda', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CoeficienteCard period="2026-07" enabled />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(coef()).toHaveValue(0.1))
  fireEvent(coef(), new InputEvent('input', { data: '0.1', inputType: 'insertFromPaste', bubbles: true }))
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /isr\.coeficiente\.save/ })))
  expect(vi.mocked(setProfitCoefficient).mock.lastCall?.[1]).toEqual({ period: '2026-07', coeficiente: 0.1 })
})

it('🔴 entró otra cuenta en este navegador: ya lo dice el aviso del panel, y la tarjeta no agrega otro que lo contradiga', async () => {
  await guarda(false)
  await act(async () =>
    responde.mal({ response: { status: 503, data: { code: 'GUARDADO_OTRA_SESION', message: 'Tu cambio no se guardó.' } } }),
  )
  await waitFor(() => expect(screen.getByRole('button', { name: /isr\.coeficiente\.save/ })).toBeEnabled())
  expect(avisos).toEqual([])
})

it.each([
  ['sigue en la pantalla', false],
  ['ya abrió otro mes', true],
])('se guarda y la persona %s: un solo aviso, con el mes', async (_caso, sale) => {
  await guarda(sale)
  await act(async () => responde.bien({ coeficiente: 0.2 }))
  await waitFor(() => expect(avisos).toEqual([{ title: 'isr.coeficiente.saved julio de 2026' }]))
})

it('🔴 mientras guarda los dos campos se apagan: lo que se escribiera ahí se perdería al confirmarse (hz:f2a864fc:D6)', async () => {
  await guarda(false)
  const ptu = screen.getByLabelText('isr.coeficiente.ptuLabel')
  await waitFor(() => expect(ptu).toBeDisabled())
  expect(coef()).toBeDisabled()
  await act(async () => responde.bien({ coeficiente: 0.2, desde: '2026-07', ptuPagadaCents: 0, capturadoEnEsteMes: true }))
  await waitFor(() => expect(ptu).toBeEnabled()) // y vuelven solos
  expect(coef()).toBeEnabled()
})
