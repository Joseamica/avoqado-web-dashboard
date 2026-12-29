// «Mover a»: a dónde se puede ir desde donde está la pieza. Sin red: quien lo usa hace el cambio.
import { act, fireEvent, render, screen } from '@testing-library/react'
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
  const vista = (props: typeof mas) => (
    <I18nextProvider i18n={i18n}>
      <MoverA pieza={{ title: 'Mesa', stageId: 's1', ready: false }} etapas={ETAPAS} onElegir={onElegir} {...props} />
      <input aria-label="Otra cosa" />
    </I18nextProvider>
  )
  const { rerender } = render(vista(mas))
  return Object.assign(onElegir, { con: (props: typeof mas) => rerender(vista(props)) })
}
const boton = (name = 'Mover a: Mesa') => screen.getByRole('button', { name })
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

  it('ocupado: no abre y dice que se está moviendo, también a un lector de pantalla', () => {
    pintar({ ocupado: 'Moviendo…' })
    expect(boton('Moviendo…')).toBeDisabled()
    expect(boton('Moviendo…')).toHaveTextContent('Moviendo…')
  })

  it('al terminar, quien va con el teclado sigue en el botón; si ya se fue a otra parte, no se le quita el foco', async () => {
    const vista = pintar()
    const moverla = async () => {
      await opciones()
      fireEvent.keyDown(screen.getByRole('menuitem', { name: 'En taller' }), { key: 'Enter' })
      vista.con({ ocupado: 'Moviendo…' })
      act(() => boton('Moviendo…').blur()) // lo que hace el navegador con un botón que se apaga
      expect(document.body).toHaveFocus()
    }
    await moverla()
    vista.con({})
    expect(boton()).toHaveFocus()

    await moverla()
    act(() => screen.getByLabelText('Otra cosa').focus())
    vista.con({})
    expect(screen.getByLabelText('Otra cosa')).toHaveFocus()
  })

  it('si al terminar sigue apagado porque se relee, le regresa el foco en cuanto se prende', async () => {
    const vista = pintar()
    await opciones()
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'En taller' }), { key: 'Enter' })
    vista.con({ ocupado: 'Moviendo…', apagado: true })
    act(() => boton('Moviendo…').blur())
    vista.con({ apagado: true })
    expect(document.body).toHaveFocus()
    vista.con({})
    expect(boton()).toHaveFocus()
  })

  it('apagado por otra cosa: no abre, y no dice que se mueve', () => {
    pintar({ apagado: true })
    expect(boton()).toBeDisabled()
    expect(boton()).toHaveTextContent('Mover a')
  })
})
