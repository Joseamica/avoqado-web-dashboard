// hz:39ee10e9:D2 (founder, 25-dic): el dueño que perdió la lealtad ve y apaga lo que sus clientes ya ganaron, sin contratar nada.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearQueryClient } from '@/lib/queryClient'
import loyalty from '@/locales/es/loyalty.json'
import { LoGanadoCard } from '../LoGanadoCard'

const m = vi.hoisted(() => ({ conPlan: false, puede: true, leer: vi.fn(), guardar: vi.fn(), toast: vi.fn() }))
vi.mock('@/services/loyalty.service', () => ({ default: { getLoGanado: m.leer, updateLoGanado: m.guardar } }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: m.conPlan }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => m.puede }) }))
vi.mock('@/hooks/use-toast', () => ({ toast: m.toast, useToast: () => ({ toast: m.toast }) }))

const GANADO = { pointsActive: true, stampsActive: true, customersWithPoints: 12, pendingRewards: 1 }
async function pintar() {
  const cliente = crearQueryClient()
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

    m.leer.mockResolvedValue({ ...GANADO, pointsActive: false })
    contestar({ ...GANADO, pointsActive: false })
    expect(await screen.findByText('12 clientes con puntos. Apagado: ya no se aceptan, pero no se borran.')).toBeInTheDocument()
    expect(puntos).not.toBeChecked()
  })

  it('si no se guardó, el interruptor regresa y se avisa', async () => {
    m.guardar.mockRejectedValue({ response: { status: 400, data: { message: 'Elige el premio' } } })
    await pintar()
    const premios = await screen.findByRole('switch', { name: 'Usar premios de la tarjeta de sellos' })
    fireEvent.click(premios)

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Elige el premio', variant: 'destructive' })),
    )
    await waitFor(() => expect(premios).toBeChecked())
  })

  it('se guardó pero se perdió la respuesta: vuelve a leer y dice cómo quedó, sin decir que falló', async () => {
    m.guardar.mockRejectedValue(new AxiosError('Network Error'))
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockResolvedValue({ ...GANADO, pointsActive: false })
    fireEvent.click(puntos)

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: ya no se aceptan' }))
    expect(m.toast).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(puntos).not.toBeChecked())
  })

  it('se perdió la respuesta y tampoco se puede leer: no enseña el interruptor de antes ni afirma nada', async () => {
    m.guardar.mockRejectedValue(new AxiosError('Network Error'))
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockRejectedValue(new AxiosError('Network Error'))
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

  // Auditorías r4 #2, r5, r6 #1 y r9 #2: el plan volvió con la pestaña abierta (409), al perderse la respuesta (502) o mientras se guardaba (200).
  // Sin pedir recargar, que borraba lo que estuviera escribiendo en los ajustes.
  it.each([200, 409, 502])(
    'el plan volvió a media acción (%s): el panel vuelve a leer el plan solo, sin afirmar si quedó',
    async status => {
      const conPlan = { ...GANADO, stampsActive: false, planIncludesLoyalty: true }
      if (status === 200) m.guardar.mockResolvedValue(conPlan)
      else m.guardar.mockRejectedValue({ response: { status, data: { message: 'Tu plan ya incluye la lealtad' } } })
      const cliente = await pintar()
      const releer = vi.spyOn(cliente, 'invalidateQueries')
      const premios = await screen.findByRole('switch', { name: 'Usar premios de la tarjeta de sellos' })
      expect(releer).not.toHaveBeenCalled()
      m.leer.mockResolvedValue(conPlan)
      fireEvent.click(premios)

      await waitFor(() => expect(releer).toHaveBeenCalledWith({ queryKey: ['venueFeatures', 'v1'] }, { cancelRefetch: false }))
      // Mientras el panel se entera, abajo sigue el cartel de contratar: aquí se dice que ya lo tiene (auditoría r10 #2).
      expect(screen.getByText(/^Tu plan ya incluye la lealtad\./)).toBeInTheDocument()
      expect(screen.queryByRole('switch')).toBeNull()
      expect(m.toast).not.toHaveBeenCalled()
    },
  )

  it('una lectura de antes de guardar que llega tarde no regresa el interruptor (auditoría r6 #3)', async () => {
    let llegarTarde = (_: unknown) => {}
    m.guardar.mockResolvedValue({ ...GANADO, pointsActive: false })
    const cliente = await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockReturnValue(new Promise(r => (llegarTarde = r)))
    void cliente.refetchQueries({ queryKey: ['loyalty-config', 'v1', 'lo-ganado'] })
    m.leer.mockResolvedValue({ ...GANADO, pointsActive: false })
    fireEvent.click(puntos)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: ya no se aceptan' }))
    llegarTarde(GANADO)
    await new Promise(r => setTimeout(r, 30))
    expect(puntos).not.toBeChecked()
  })

  it('su respuesta llega tarde y otra persona ya lo cambió: dice cómo está ahora, no cómo quedó aquel guardado (auditoría r7 #2)', async () => {
    let contestar = (_: unknown) => {}
    m.guardar.mockReturnValue(new Promise(r => (contestar = r)))
    const cliente = await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    fireEvent.click(puntos)
    await screen.findByText('Guardando...')
    void cliente.refetchQueries({ queryKey: ['loyalty-config', 'v1', 'lo-ganado'] }) // trae el cambio de la otra persona: prendido
    contestar({ ...GANADO, pointsActive: false })

    await waitFor(() => expect(m.toast.mock.calls).toEqual([[{ title: 'Listo: tus clientes ya los pueden usar' }]]))
    expect(puntos).toBeChecked()
  })

  it('se guardó y no se pudo volver a leer: no afirma nada y deja reintentar', async () => {
    m.guardar.mockResolvedValue({ ...GANADO, pointsActive: false })
    await pintar()
    const puntos = await screen.findByRole('switch', { name: 'Usar puntos' })
    m.leer.mockRejectedValue(new AxiosError('Network Error'))
    fireEvent.click(puntos)
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('el aviso dice lo que contestó el servidor, no lo que se pidió (otra persona lo cambió a la vez)', async () => {
    m.guardar.mockResolvedValue(GANADO)
    await pintar()
    fireEvent.click(await screen.findByRole('switch', { name: 'Usar puntos' }))
    await waitFor(() => expect(m.toast.mock.calls).toEqual([[{ title: 'Listo: tus clientes ya los pueden usar' }]]))
  })

  it('se perdió la respuesta y todavía no se ve el cambio: dice que no lo pudo confirmar, no que falló', async () => {
    m.guardar.mockRejectedValue({ response: { status: 502 } })
    await pintar()
    fireEvent.click(await screen.findByRole('switch', { name: 'Usar puntos' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No pudimos confirmar el cambio' })))
  })

  it('si no se pudo leer, lo dice y deja reintentar', async () => {
    m.leer.mockRejectedValueOnce(new AxiosError('Network Error'))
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
