// «Mover a»: a dónde se puede ir desde donde está la pieza. Sin red: quien lo usa hace el cambio.
import { fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import type { ComponentProps } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import workOrders from '@/locales/es/workOrders.json'
import { MoverA } from './MoverA'

const ETAPAS = [
  { id: 's1', name: 'Por empezar' },
  { id: 's2', name: 'En taller' },
]
function pintar(mas: Partial<ComponentProps<typeof MoverA>> = {}) {
  const i18n = i18next.createInstance()
  void i18n
    .use(initReactI18next)
    .init({ lng: 'es', defaultNS: 'workOrders', interpolation: { escapeValue: false }, resources: { es: { workOrders } } })
  const onElegir = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <MoverA pieza={{ title: 'Mesa', stageId: 's1', ready: false }} etapas={ETAPAS} onElegir={onElegir} ocupado={false} {...mas} />
    </I18nextProvider>,
  )
  return onElegir
}
const boton = () => screen.getByRole('button', { name: 'Mover a: Mesa' })
async function opciones() {
  fireEvent.keyDown(boton(), { key: 'Enter' })
  return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
}

describe('«Mover a»', () => {
  it('ofrece las demás etapas y «Listo», sin la de ahora', async () => {
    pintar()
    expect(boton()).toHaveTextContent('Mover a')
    expect(await opciones()).toEqual(['En taller', 'Listo'])
  })

  it('una pieza lista puede regresar a cualquiera, también a la última en la que estuvo', async () => {
    pintar({ pieza: { title: 'Mesa', stageId: 's2', ready: true } })
    expect(await opciones()).toEqual(['Por empezar', 'En taller'])
  })

  it('la de una etapa archivada puede ir a cualquiera de las que se usan', async () => {
    pintar({ pieza: { title: 'Mesa', stageId: 'archivada', ready: false } })
    expect(await opciones()).toEqual(['Por empezar', 'En taller', 'Listo'])
  })

  it('con una sola etapa, de ahí sólo a «Listo»', async () => {
    pintar({ etapas: ETAPAS.slice(0, 1) })
    expect(await opciones()).toEqual(['Listo'])
  })

  it('sin a dónde ir no sale', () => {
    pintar({ etapas: [], pieza: { title: 'Mesa', stageId: null, ready: true } })
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('con el teclado: se abre, se elige y dice a dónde', async () => {
    const onElegir = pintar()
    await opciones()
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'En taller' }), { key: 'ArrowDown' })
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Listo' }), { key: 'Enter' })
    expect(onElegir.mock.calls).toEqual([['ready', 'Listo']])
  })

  it('una etapa dice su llave y su nombre', async () => {
    const onElegir = pintar()
    await opciones()
    fireEvent.click(screen.getByRole('menuitem', { name: 'En taller' }))
    expect(onElegir.mock.calls).toEqual([['s2', 'En taller']])
  })

  it('ocupado: no abre y dice que se está moviendo', () => {
    pintar({ ocupado: true })
    expect(boton()).toBeDisabled()
    expect(boton()).toHaveTextContent('Moviendo…')
  })
})
