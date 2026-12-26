// hz:39ee10e9:D2 (founder, 25-dic): el dueño que perdió la lealtad ve y apaga lo que sus clientes ya ganaron, sin contratar nada.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import loyalty from '@/locales/es/loyalty.json'
import { LoGanadoCard } from '../LoGanadoCard'

const m = vi.hoisted(() => ({ conPlan: false, puede: true, leer: vi.fn(), guardar: vi.fn(), toast: vi.fn() }))
vi.mock('@/services/loyalty.service', () => ({ default: { getLoGanado: m.leer, updateLoGanado: m.guardar } }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  planTierQueryKey: (v: string) => ['venueFeatures', v, 'planTier'],
  useTierFeatureAccess: () => ({ hasAccess: m.conPlan }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => m.puede }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))

const GANADO = { pointsActive: true, stampsActive: true, customersWithPoints: 12, pendingRewards: 1 }
async function pintar() {
  const cliente = new QueryClient()
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({ lng: 'es', resources: { es: { loyalty } }, interpolation: { escapeValue: false } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <LoGanadoCard />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return cliente
}

beforeEach(() => {
  Object.assign(m, { conPlan: false, puede: true })
  for (const f of [m.leer, m.guardar, m.toast]) f.mockReset()
  m.leer.mockResolvedValue(GANADO)
})

describe('Lo que tus clientes ya ganaron', () => {
  it('sin el plan dice cuánto falta por usar', async () => {
    await pintar()
    expect(await screen.findByText('12 clientes con puntos. Los pueden usar.')).toBeInTheDocument()
    expect(screen.getByText('1 premio por usar. Los pueden usar.')).toBeInTheDocument()
  })

  it('apagar los puntos manda sólo ese interruptor, una vez aunque se toque dos, y dice que no se borran', async () => {
    let contestar = (_: unknown) => {}
    m.guardar.mockReturnValue(new Promise(r => (contestar = r)))
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    fireEvent.click(puntos)
    fireEvent.click(puntos)

    expect(await screen.findByText('Guardando...')).toBeInTheDocument()
    expect(puntos).toBeDisabled()
    expect(m.guardar.mock.calls).toEqual([['v1', { pointsActive: false }]])

    contestar({ ...GANADO, pointsActive: false })
    expect(await screen.findByText('12 clientes con puntos. Apagado: ya no se aceptan, pero no se borran.')).toBeInTheDocument()
    expect(puntos).not.toBeChecked()
  })

  it('si no se guardó, el interruptor regresa y se avisa', async () => {
    m.guardar.mockRejectedValue({ response: { data: { message: 'Elige el premio' } } })
    await pintar()
    const premios = await screen.findByRole('switch', { name: 'Usar premios de la tarjeta de sellos' })
    fireEvent.click(premios)

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Elige el premio', variant: 'destructive' })),
    )
    await waitFor(() => expect(premios).toBeChecked())
  })

  it('se guardó pero se perdió la respuesta: vuelve a leer y dice cómo quedó, sin decir que falló', async () => {
    m.guardar.mockRejectedValue(new Error('Network Error'))
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockResolvedValue({ ...GANADO, pointsActive: false })
    fireEvent.click(puntos)

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: ya no se aceptan' }))
    expect(m.toast).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(puntos).not.toBeChecked())
  })

  it('se perdió la respuesta y tampoco se puede leer: no enseña el interruptor de antes ni afirma nada', async () => {
    m.guardar.mockRejectedValue(new Error('Network Error'))
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockRejectedValue(new Error('Network Error'))
    fireEvent.click(puntos)

    expect(await screen.findByText('No pudimos leer lo que tus clientes ya ganaron.')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('contestó error pero sí se guardó: dice cómo quedó', async () => {
    m.guardar.mockRejectedValue({ response: { status: 500, data: { message: 'Error interno' } } })
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockResolvedValue({ ...GANADO, pointsActive: false })
    fireEvent.click(puntos)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: ya no se aceptan' }))
  })

  it('lo rechazó el servidor: dice por qué aunque lo guardado coincida con lo pedido', async () => {
    m.guardar.mockRejectedValue({ response: { status: 400, data: { message: 'Nadie tiene premios' } } })
    await pintar()
    const premios = await screen.findByRole('switch', { name: 'Usar premios de la tarjeta de sellos' })
    m.leer.mockResolvedValue({ ...GANADO, stampsActive: false })
    fireEvent.click(premios)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Nadie tiene premios' })))
    expect(m.toast).toHaveBeenCalledTimes(1)
  })

  // Auditorías r4 #2 y r5: el plan volvió con la pestaña abierta (409), al perderse la respuesta (502) o mientras se guardaba (200).
  it.each([200, 409, 502])(
    'el plan volvió a media acción (%s): no afirma si quedó, quita la tarjeta y vuelve a pedir los ajustes',
    async status => {
      const conPlan = { ...GANADO, stampsActive: false, planIncludesLoyalty: true }
      if (status === 200) m.guardar.mockResolvedValue(conPlan)
      else m.guardar.mockRejectedValue({ response: { status, data: { message: 'x' } } })
      const cliente = await pintar()
      const pedidas = vi.spyOn(cliente, 'invalidateQueries')
      const premios = await screen.findByRole('switch', { name: 'Usar premios de la tarjeta de sellos' })
      m.leer.mockResolvedValue(conPlan)
      fireEvent.click(premios)

      await waitFor(() => expect(screen.queryByTestId('lo-ganado')).toBeNull())
      await waitFor(() =>
        expect(m.toast.mock.calls).toEqual([
          [{ title: 'Tu plan ya incluye la lealtad', description: 'Revisa cómo quedó en los ajustes del programa.' }],
        ]),
      )
      expect(pedidas.mock.calls.map(([f]) => f?.queryKey)).toEqual([
        ['venueFeatures', 'v1', 'planTier'],
        ['loyalty-config', 'v1'], // sin esto la página se queda en «No tienes permiso», con el 403 de cuando no había plan
      ])
    },
  )

  it('si no se pudo leer, lo dice y deja reintentar', async () => {
    m.leer.mockRejectedValueOnce(new Error('Network Error'))
    await pintar()
    expect(await screen.findByText('No pudimos leer lo que tus clientes ya ganaron.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('switch', { name: 'Usar puntos' })).toBeChecked()
  })

  it('quien no puede cambiar la lealtad lo ve, sin moverlo', async () => {
    m.puede = false
    await pintar()
    expect(await screen.findByRole('switch', { name: 'Usar puntos' })).toBeDisabled()
  })

  it('con el plan no se pregunta nada; sin nada por usar no se pinta', async () => {
    m.conPlan = true
    await pintar()
    expect(m.leer).not.toHaveBeenCalled()
    m.conPlan = false
    m.leer.mockResolvedValue({ ...GANADO, customersWithPoints: 0, pendingRewards: 0 })
    await pintar()
    await waitFor(() => expect(m.leer).toHaveBeenCalled())
    expect(screen.queryByTestId('lo-ganado')).toBeNull()
  })
})
