/**
 * hz:9509ef76:D2: el recuadro «Pagado en Uber Eats» de Facturar y Sustituir. Lo que no puede pasar: que mande otra forma que la que
 * la persona vio (`anterior`), que un doble clic mande dos cambios, que alguien sin permiso vea «Cambiar», o que un 409 del servidor
 * se trague en silencio.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import es from '@/locales/es/cfdi.json'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ''))
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))

const estado = {
  data: null as null | { app: string; clave: string },
  permisos: new Set<string>(),
  isError: false,
  isFetching: false,
  guardando: false,
}
const mutate = vi.fn()
const toast = vi.fn()
vi.mock('@/hooks/use-cfdi', () => ({
  useFormaDePagoDeApp: () => ({ data: estado.data, isError: estado.isError, isFetching: estado.isFetching }),
  useCambiarFormaDePago: () => ({ mutate, isPending: false }),
  useGuardandoFormaDePago: () => estado.guardando,
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => estado.permisos.has(p) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

import { FormaDePagoDeApp } from '../FormaDePagoDeApp'

const abrirEditor = () => fireEvent.click(screen.getByRole('button', { name: es.formaDePagoApp.change }))
const escribirNota = (texto: string) => fireEvent.change(screen.getByLabelText(es.formaDePagoApp.noteLabel), { target: { value: texto } })
const guardar = () => screen.getByRole('button', { name: es.formaDePagoApp.save })

describe('FormaDePagoDeApp', () => {
  beforeEach(() => {
    estado.data = { app: 'Uber Eats', clave: '31' }
    estado.permisos = new Set(['cfdi:configure'])
    estado.isError = false
    estado.isFetching = false
    estado.guardando = false
    mutate.mockReset()
    toast.mockReset()
  })

  it('una venta que no cobró una app no pinta nada', () => {
    estado.data = null
    const { container } = render(<FormaDePagoDeApp orderId="o1" open />)
    expect(container).toBeEmptyDOMElement()
  })

  it('dice qué app la cobró y con qué forma sale hoy', () => {
    render(<FormaDePagoDeApp orderId="o1" open />)
    expect(screen.getByText('Pagado en Uber Eats')).toBeInTheDocument()
    expect(screen.getByText('31 · Intermediario de pagos')).toBeInTheDocument()
  })

  it('sin permiso de configurar no hay «Cambiar»: le dice que se lo pida al dueño', () => {
    estado.permisos = new Set(['cfdi:view'])
    render(<FormaDePagoDeApp orderId="o1" open />)
    expect(screen.queryByRole('button', { name: es.formaDePagoApp.change })).not.toBeInTheDocument()
    expect(screen.getByText(es.formaDePagoApp.askOwner)).toBeInTheDocument()
  })

  it('🔴 sin una nota de al menos 5 letras no deja guardar; con ella manda la elegida y la que vio', () => {
    render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    escribirNota('rec')
    expect(guardar()).toBeDisabled()
    escribirNota('  me enseñó el recibo, débito  ')
    fireEvent.click(guardar())
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0][0]).toEqual({ clave: '28', anterior: '31', nota: 'me enseñó el recibo, débito' })
  })

  it('🔴 doble clic en Guardar manda UN solo cambio', () => {
    render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    escribirNota('me enseñó el recibo')
    fireEvent.click(guardar())
    fireEvent.click(guardar())
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('🔴 un 409 del servidor se enseña tal cual y el editor sigue abierto', () => {
    mutate.mockImplementation((_v: unknown, opts: any) => {
      opts.onError({ response: { status: 409, data: { error: 'Alguien la cambió en otra pantalla. Revisa la de ahora.' } } })
      opts.onSettled()
    })
    render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    escribirNota('me enseñó el recibo')
    fireEvent.click(guardar())
    expect(screen.getByRole('alert')).toHaveTextContent('Alguien la cambió en otra pantalla.')
    expect(guardar()).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
  })

  it('al guardar bien avisa con la forma nueva y cierra el editor', () => {
    mutate.mockImplementation((_v: unknown, opts: any) => {
      opts.onSuccess({ ok: true, clave: '28' })
      opts.onSettled()
    })
    render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    escribirNota('me enseñó el recibo')
    fireEvent.click(guardar())
    expect(toast).toHaveBeenCalledWith({ title: 'Listo: la factura sale con 28 · Tarjeta de débito' })
    expect(screen.queryByRole('button', { name: es.formaDePagoApp.save })).not.toBeInTheDocument()
  })

  it('🔴 Codex código r1 #3 · si otra pantalla la cambia mientras edita, manda la forma que VIO al tocar «Cambiar» (el servidor dice 409)', () => {
    const { rerender } = render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    // La consulta se refresca sola (otra pestaña guardó 04): el encabezado lo dice, pero la comparación sigue contra la 31 que vio.
    estado.data = { app: 'Uber Eats', clave: '04' }
    rerender(<FormaDePagoDeApp orderId="o1" open />)
    expect(screen.getByText(es.formaDePagoApp.current).closest('p')).toHaveTextContent('04 · Tarjeta de crédito')
    escribirNota('Recibo de la app, débito')
    fireEvent.click(guardar())
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0][0]).toMatchObject({ clave: '28', anterior: '31' })
  })

  it('🔴 Codex código r1 #1 · avisa al diálogo mientras el cambio está abierto, para que no deje emitir con la forma de antes', () => {
    const onOcupado = vi.fn()
    render(<FormaDePagoDeApp orderId="o1" open onOcupado={onOcupado} />)
    expect(onOcupado).toHaveBeenLastCalledWith(false)
    abrirEditor()
    expect(onOcupado).toHaveBeenLastCalledWith(true)
    expect(screen.getByText(es.formaDePagoApp.finishFirst)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: es.formaDePagoApp.cancel }))
    expect(onOcupado).toHaveBeenLastCalledWith(false)
  })

  it('🔴 Codex código r2 #1 · cerrado y vuelto a abrir a media petición: sigue ocupado, sin «Cambiar», y dice que guarda', () => {
    estado.guardando = true // el guardado del diálogo anterior todavía no contesta
    const onOcupado = vi.fn()
    render(<FormaDePagoDeApp orderId="o1" open onOcupado={onOcupado} />)
    expect(onOcupado).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('button', { name: es.formaDePagoApp.change })).toBeDisabled()
    expect(screen.getByText(es.formaDePagoApp.saving)).toBeInTheDocument()
  })

  it('🔴 Codex código r2 #1 · mientras el diálogo emite o confirma el IVA, «Cambiar» está apagado', () => {
    render(<FormaDePagoDeApp orderId="o1" open bloqueado />)
    expect(screen.getByRole('button', { name: es.formaDePagoApp.change })).toBeDisabled()
  })

  it('🔴 Codex código r2 #2 · si falla un refresco con el cambio abierto, el recuadro y «Cancelar» se quedan', () => {
    const onOcupado = vi.fn()
    const { rerender } = render(<FormaDePagoDeApp orderId="o1" open onOcupado={onOcupado} />)
    abrirEditor()
    estado.isError = true // TanStack conserva lo último que se leyó
    rerender(<FormaDePagoDeApp orderId="o1" open onOcupado={onOcupado} />)
    fireEvent.click(screen.getByRole('button', { name: es.formaDePagoApp.cancel }))
    expect(onOcupado).toHaveBeenLastCalledWith(false)
  })

  it('🔴 Codex código r2 #3 · tras «alguien más la cambió», el siguiente «Guardar» parte de la que ya se ve', () => {
    mutate.mockImplementationOnce((_v: unknown, opts: any) => {
      opts.onError({ response: { status: 409, data: { code: 'CAMBIO_EN_OTRA_PANTALLA', error: 'Alguien más cambió la forma de pago.' } } })
      opts.onSettled()
    })
    const { rerender } = render(<FormaDePagoDeApp orderId="o1" open />)
    abrirEditor()
    escribirNota('Recibo de la app, débito')
    // Mientras llega la de ahora, no deja repetir el mismo 409.
    estado.isFetching = true
    fireEvent.click(guardar())
    expect(screen.getByRole('alert')).toHaveTextContent('Alguien más cambió')
    rerender(<FormaDePagoDeApp orderId="o1" open />)
    expect(guardar()).toBeDisabled()
    estado.isFetching = false
    estado.data = { app: 'Uber Eats', clave: '04' }
    rerender(<FormaDePagoDeApp orderId="o1" open />)
    fireEvent.click(guardar())
    expect(mutate).toHaveBeenCalledTimes(2)
    expect(mutate.mock.calls[1][0]).toMatchObject({ clave: '28', anterior: '04' })
  })
})
