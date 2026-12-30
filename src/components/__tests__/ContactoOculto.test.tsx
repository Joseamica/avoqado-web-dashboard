/**
 * Contacto del cliente que esta persona no puede ver (hz:e255fb63:D1): se dice con todas sus letras y con el porqué, nunca «—» ni vacío.
 * Sin `contactoOculto` (lo que hoy manda el SERVIDOR) todo se ve como siempre.
 */
import { render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { Contacto, DatoOculto, NombreRepetido, useContacto } from '../ContactoOculto'

beforeAll(async () => {
  await i18n.changeLanguage('es')
})

describe('DatoOculto', () => {
  it('dice qué está oculto y al tocar la «i» explica por qué y quién lo cambia', async () => {
    render(<DatoOculto de={{ contactoOculto: { telefono: true, correo: false } }} dato="telefono" />)
    expect(screen.getByText('Teléfono oculto')).toBeInTheDocument()
    const porque = 'Tu puesto no puede ver el teléfono de los clientes. Lo cambia el dueño en Roles y permisos.'
    await userEvent.click(screen.getByRole('button', { name: porque }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(porque)
  })

  it('pedir la explicación en un renglón que se toca no abre la ficha', async () => {
    const abrirFicha = vi.fn()
    render(
      <div onClick={abrirFicha}>
        <DatoOculto de={{ contactoOculto: { telefono: false, correo: true } }} dato="correo" />
      </div>,
    )
    await userEvent.click(screen.getByRole('button'))
    expect(abrirFicha).not.toHaveBeenCalled()
  })

  it('si no hay nada oculto no pinta nada', () => {
    const { container } = render(<DatoOculto de={{}} dato="correo" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('useContacto', () => {
  const usar = () => renderHook(() => useContacto()).result.current

  it('oculto se dice; el que de verdad falta, no', () => {
    const { ambosOcultos, correo, telefono, nombre } = usar()
    const c = { firstName: null, lastName: null, email: null, phone: null, contactoOculto: { telefono: true, correo: false } }
    expect([correo(c), telefono(c)]).toEqual(['', 'Teléfono oculto'])
    expect(nombre(c)).toBe('Cliente sin nombre')
    expect(ambosOcultos(c)).toBe('')
    expect(ambosOcultos({ ...c, contactoOculto: { telefono: true, correo: true } })).toBe('Contacto oculto')
  })

  it('sin campos nuevos se ve igual que hoy', () => {
    const { nombre } = usar()
    const { container } = render(<Contacto de={{ email: 'rosa@example.test', phone: '5512345678' }} />)
    expect(container.innerHTML).toBe('rosa@example.test · 5512345678')
    expect(nombre({ firstName: 'Rosa', lastName: null, email: 'rosa@example.test' })).toBe('Rosa')
    expect(nombre({ firstName: null, lastName: null, email: null, phone: '5512345678' })).toBe('5512345678')
    expect(nombre({ firstName: null, lastName: null, email: null, phone: null })).toBe('')
  })
})

describe('NombreRepetido', () => {
  it('avisa sólo si el SERVIDOR lo dice', () => {
    const { rerender, container } = render(<NombreRepetido de={{}} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<NombreRepetido de={{ nombreRepetido: true }} />)
    expect(screen.getByText('Hay otra persona con este nombre: pide su teléfono o correo completo.')).toBeInTheDocument()
    rerender(<NombreRepetido de={{ nombreRepetido: true }} corto />)
    expect(screen.getByText('Nombre repetido')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /pide su teléfono o correo completo/ })).toBeInTheDocument()
  })
})
