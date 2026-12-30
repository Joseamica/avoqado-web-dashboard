/**
 * hz:e25d6dd7:D2 · cliente nuevo desde un pago: son dos guardados (el alta y asociarlo a la venta). Si falla el segundo, la pantalla no
 * dice «listo», el cliente ya creado se conserva y el reintento sólo lo asocia.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import es from '@/locales/es/payment.json'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw : ((opts?.defaultValue as string) ?? key)
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))

const m = vi.hoisted(() => ({
  customer: null as any,
  altas: [] as any[],
  ligas: [] as any[],
  ediciones: [] as any[],
  /** Clientes que ya existen en el directorio. */
  directorio: [] as any[],
  avisos: [] as any[],
  fallaAlta: false,
  fallaLiga: false,
  /** Si están, la petición espera a que la prueba la suelte. */
  esperaAlta: null as null | Promise<void>,
  esperaLiga: null as null | Promise<void>,
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Café' }, fullBasePath: '/venues/cafe' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: any) => void m.avisos.push(a) }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: () => null }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/refunds')) return { data: { data: [] } }
      if (url.endsWith('/receipts')) return { data: [] }
      if (url.endsWith('/customers')) return { data: { data: m.directorio } }
      return {
        data: {
          id: 'p1',
          type: 'REGULAR',
          amount: '100.00',
          tipAmount: '0',
          method: 'CASH',
          source: 'POS',
          createdAt: '2026-11-20T18:00:00Z',
          order: { id: 'o1', items: [], customer: m.customer },
        },
      }
    },
    post: async (_url: string, body: any) => {
      m.altas.push(body)
      const customer = { id: `c${m.altas.length}`, ...body }
      if (m.esperaAlta) await m.esperaAlta
      if (m.fallaAlta) throw { response: { status: 500, data: { message: 'Error interno' } } }
      return { data: { message: 'ok', customer } }
    },
    put: async (url: string, body: any) => {
      if (url.includes('/customers/')) {
        m.ediciones.push(body)
        if (m.esperaAlta) await m.esperaAlta
        // Las dos reglas del SERVIDOR que importan aquí (customer.schema.ts y updateCustomer).
        const rechazo =
          body.email === '' && m.customer.email
            ? 'El correo del cliente no se puede borrar; escribe uno nuevo o déjalo como estaba'
            : body.firstName === '' || body.lastName === ''
              ? 'El nombre no puede quedar vacío'
              : null
        if (rechazo) throw { response: { status: 400, data: { message: rechazo } } }
        m.customer = { ...m.customer, ...body }
        return { data: { message: 'ok', customer: m.customer } }
      }
      m.ligas.push({ url, ...body })
      if (m.esperaLiga) await m.esperaLiga
      if (m.fallaLiga) throw { response: { status: 500, data: { message: 'Error interno' } } }
      m.customer = m.directorio.find(c => c.id === body.customerId) ?? {
        ...m.altas[Number(body.customerId.slice(1)) - 1],
        id: body.customerId,
      }
      return { data: {} }
    },
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

const LIGA = '/api/v1/dashboard/venues/v1/orders/o1'
const ANA = { firstName: 'Ana', phone: '5512345678' }
const LUIS = { firstName: 'Luis', phone: '5587654321' }
const CREADO = { title: 'Cliente creado' }
const NO_ASOCIADO = { title: 'No se pudo asociar al cliente', description: 'Error interno', variant: 'destructive' }
const AVISO = 'El cliente ya quedó guardado. Falta confirmar que quedó asociado a este pago.'
const ASOCIAR = 'Asociar al pago'

const nombre = () => screen.getAllByRole('textbox')[0] as HTMLInputElement
const telefono = () => screen.getByPlaceholderText('+52 55 1234 5678') as HTMLInputElement
const tocar = (boton: string) => fireEvent.click(screen.getByRole('button', { name: boton }))
const alta = () => screen.queryByRole('heading', { name: 'Crear cliente' })

async function abrirAlta() {
  const menu = (await screen.findAllByRole('button')).find(b => b.getAttribute('aria-haspopup') === 'menu')!
  fireEvent.keyDown(menu, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Añadir cliente' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Crear nuevo cliente' }))
  await screen.findByRole('heading', { name: 'Crear cliente' })
}
const llenar = (c: typeof ANA) => {
  fireEvent.change(nombre(), { target: { value: c.firstName } })
  fireEvent.change(telefono(), { target: { value: c.phone } })
}
async function montar(conCliente = false) {
  if (conCliente) m.customer = { id: 'c9', ...ANA }
  const vista = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  if (!conCliente) await abrirAlta()
  return vista
}

beforeEach(() => {
  Object.assign(m, {
    customer: null,
    altas: [],
    ligas: [],
    ediciones: [],
    directorio: [],
    avisos: [],
    fallaAlta: false,
    fallaLiga: false,
    esperaAlta: null,
    esperaLiga: null,
  })
})

describe('D2 · cliente nuevo desde un pago', () => {
  it('camino bueno: un alta, una asociación, «Cliente creado» y la hoja se cierra', async () => {
    await montar()
    llenar(ANA)
    tocar('Guardar')
    expect(await screen.findByRole('button', { name: 'Ana' })).toBeInTheDocument()
    expect(m.altas).toEqual([ANA])
    expect(m.ligas).toEqual([{ url: LIGA, customerId: 'c1' }])
    expect(m.avisos).toEqual([CREADO])
    expect(alta()).not.toBeInTheDocument()
  })

  it('falla el alta: conserva lo escrito, no asocia nada y el reintento vuelve a darla de alta', async () => {
    m.fallaAlta = true
    await montar()
    llenar(ANA)
    tocar('Guardar')
    await waitFor(() =>
      expect(m.avisos).toEqual([{ title: 'No se pudo guardar el cliente', description: 'Error interno', variant: 'destructive' }]),
    )
    expect(m.ligas).toEqual([])
    expect(nombre()).toHaveValue('Ana')
    expect(nombre()).toBeEnabled()
    m.fallaAlta = false
    tocar('Guardar')
    await waitFor(() => expect(alta()).not.toBeInTheDocument())
    expect(m.ligas).toEqual([{ url: LIGA, customerId: 'c2' }])
  })

  it('🔴 falla la asociación: no dice «Cliente creado»; el reintento sólo asocia al mismo cliente, sin otra alta', async () => {
    m.fallaLiga = true
    await montar()
    llenar(ANA)
    tocar('Guardar')
    expect(await screen.findByText(AVISO)).toBeInTheDocument()
    expect(m.avisos).toEqual([NO_ASOCIADO])
    // Sus datos siguen a la vista y ya no se editan: lo que se ve es lo que quedó guardado.
    expect(nombre()).toHaveValue('Ana')
    expect(nombre()).toBeDisabled()
    expect(telefono()).toBeDisabled()

    tocar(ASOCIAR) // vuelve a fallar: sigue igual
    await waitFor(() => expect(m.avisos).toEqual([NO_ASOCIADO, NO_ASOCIADO]))
    m.fallaLiga = false
    await waitFor(() => expect(screen.getByRole('button', { name: ASOCIAR })).toBeEnabled())
    tocar(ASOCIAR)
    expect(await screen.findByRole('button', { name: 'Ana' })).toBeInTheDocument()
    expect(m.altas).toEqual([ANA])
    expect(m.ligas).toEqual(Array(3).fill({ url: LIGA, customerId: 'c1' }))
    expect(m.avisos[2]).toEqual(CREADO)
    expect(alta()).not.toBeInTheDocument()
  })

  it('🔴 mientras se asocia, el botón sigue ocupado: un segundo toque no da de alta otra ficha', async () => {
    let soltar = () => {}
    m.esperaLiga = new Promise(r => (soltar = r))
    await montar()
    llenar(ANA)
    tocar('Guardar')
    await waitFor(() => expect(m.ligas).toHaveLength(1))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled()
    await act(async () => soltar())
    await waitFor(() => expect(alta()).not.toBeInTheDocument())
    expect(m.altas).toHaveLength(1)
  })

  it('🔴 falla la asociación, cierra y abre otra alta: empieza en blanco y asocia al cliente nuevo, no al anterior', async () => {
    m.fallaLiga = true
    await montar()
    llenar(ANA)
    tocar('Guardar')
    await screen.findByText(AVISO)
    tocar('Cancelar')
    await waitFor(() => expect(alta()).not.toBeInTheDocument())
    m.fallaLiga = false
    await abrirAlta()
    expect(nombre()).toHaveValue('')
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    llenar(LUIS)
    tocar('Guardar')
    expect(await screen.findByRole('button', { name: 'Luis' })).toBeInTheDocument()
    expect(m.altas).toEqual([ANA, LUIS])
    expect(m.ligas.map(l => l.customerId)).toEqual(['c1', 'c2'])
  })

  it('🔴 cancela mientras se da de alta y abre otra: el alta que llega tarde no se asocia ni toca la hoja nueva', async () => {
    let soltar = () => {}
    m.esperaAlta = new Promise(r => (soltar = r))
    await montar()
    llenar(ANA)
    tocar('Guardar')
    await waitFor(() => expect(m.altas).toHaveLength(1))
    expect(nombre()).toBeDisabled() // lo que se ve es lo que se está guardando
    tocar('Cancelar')
    await waitFor(() => expect(alta()).not.toBeInTheDocument())
    await abrirAlta()
    await act(async () => soltar())
    await waitFor(() => expect(m.avisos).toEqual([CREADO]))
    expect(m.ligas).toEqual([])
    expect(alta()).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    expect(nombre()).toHaveValue('')
    expect(nombre()).toBeEnabled()
    llenar(LUIS)
    tocar('Guardar')
    expect(await screen.findByRole('button', { name: 'Luis' })).toBeInTheDocument()
    expect(m.ligas).toEqual([{ url: LIGA, customerId: 'c2' }])
  })

  it('🔴 sale del pago mientras se da de alta: el alta que llega tarde no se asocia a ese pago', async () => {
    let soltar = () => {}
    m.esperaAlta = new Promise(r => (soltar = r))
    const { unmount } = await montar()
    llenar(ANA)
    tocar('Guardar')
    await waitFor(() => expect(m.altas).toHaveLength(1))
    unmount()
    await act(async () => soltar())
    await waitFor(() => expect(m.avisos).toEqual([CREADO]))
    expect(m.ligas).toEqual([])
  })

  it('regresión: editar y cerrar antes de que termine de guardar sigue refrescando el pago', async () => {
    let soltar = () => {}
    m.esperaAlta = new Promise(r => (soltar = r))
    await montar(true)
    fireEvent.click(await screen.findByRole('button', { name: 'Ana' }))
    await screen.findByRole('heading', { name: 'Editar cliente' })
    fireEvent.change(nombre(), { target: { value: 'Anita' } })
    tocar('Guardar')
    await screen.findByRole('button', { name: 'Guardando...' })
    tocar('Cancelar')
    await act(async () => soltar())
    expect(await screen.findByRole('button', { name: 'Anita' })).toBeInTheDocument()
    expect(m.avisos).toEqual([{ title: 'Cliente actualizado' }])
    expect(m.ligas).toEqual([])
  })
})

const EVA = { id: 'c7', firstName: 'Eva', lastName: 'Ruiz', email: 'eva@example.com', phone: '5511112222' }

const escribir = (valorActual: string, nuevo: string) =>
  fireEvent.change(screen.getByDisplayValue(valorActual), { target: { value: nuevo } })

describe('D4 · editar cliente desde un pago: borrar un dato no dice «Cliente actualizado»', () => {
  // `montar(true)` pone a Ana: aquí se fija el cliente que cada caso necesita.
  async function editar(cliente: any) {
    m.customer = cliente
    const vista = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: [cliente.firstName, cliente.lastName].filter(Boolean).join(' ') }))
    await screen.findByRole('heading', { name: 'Editar cliente' })
    return vista
  }

  it('🔴 borra el correo: se manda vacío, sale el motivo del SERVIDOR y la hoja sigue abierta', async () => {
    await editar(EVA)
    escribir('eva@example.com', '')
    tocar('Guardar')
    await waitFor(() =>
      expect(m.avisos).toEqual([
        {
          title: 'No se pudo guardar el cliente',
          description: 'El correo del cliente no se puede borrar; escribe uno nuevo o déjalo como estaba',
          variant: 'destructive',
        },
      ]),
    )
    expect(m.ediciones).toEqual([{ firstName: 'Eva', lastName: 'Ruiz', email: '', phone: '5511112222' }])
    expect(screen.getByRole('heading', { name: 'Editar cliente' })).toBeInTheDocument()
  })

  it('🔴 borra el apellido: tampoco dice «Cliente actualizado»', async () => {
    await editar(EVA)
    escribir('Ruiz', '  ')
    tocar('Guardar')
    await waitFor(() => expect(m.avisos).toHaveLength(1))
    expect(m.avisos[0].description).toBe('El nombre no puede quedar vacío')
    expect(m.ediciones[0].lastName).toBe('')
  })

  it('un cliente sin apellido ni correo se sigue editando: lo que nunca tuvo no se manda', async () => {
    await editar({ id: 'c8', ...ANA, lastName: null, email: null })
    escribir('Ana', 'Anita')
    tocar('Guardar')
    await waitFor(() => expect(m.avisos).toEqual([{ title: 'Cliente actualizado' }]))
    expect(m.ediciones).toEqual([{ firstName: 'Anita', phone: ANA.phone }])
  })

  it('🔴 un alta lenta que llega con «Editar cliente» abierto no dice «Cliente actualizado» ni cierra la hoja', async () => {
    let soltar = () => {}
    m.esperaAlta = new Promise(r => (soltar = r))
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>,
    )
    await abrirAlta()
    llenar(ANA)
    tocar('Guardar')
    await waitFor(() => expect(m.altas).toHaveLength(1))
    tocar('Cancelar')
    await waitFor(() => expect(alta()).not.toBeInTheDocument())
    // Otra persona asocia a Eva a este pago; el panel lo relee y la cajera abre «Editar cliente».
    m.customer = EVA
    await act(async () => cliente.invalidateQueries({ queryKey: ['payment', 'p1'] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Eva Ruiz' }))
    await screen.findByRole('heading', { name: 'Editar cliente' })
    await act(async () => soltar())
    await waitFor(() => expect(m.avisos).toEqual([CREADO]))
    expect(screen.getByRole('heading', { name: 'Editar cliente' })).toBeInTheDocument()
    expect(m.ligas).toEqual([])
  })
})

describe('D3 · asociar un cliente que ya existe', () => {
  async function elegirEva() {
    m.directorio = [EVA]
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>,
    )
    const menu = (await screen.findAllByRole('button')).find(b => b.getAttribute('aria-haspopup') === 'menu')!
    fireEvent.keyDown(menu, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Añadir cliente' }))
    fireEvent.click(await screen.findByRole('button', { name: /eva@example.com/ }))
  }
  const hoja = () => screen.queryByRole('heading', { name: 'Añadir cliente' })

  it('🔴 mientras se asocia el botón está ocupado; si falla avisa, la hoja sigue y se puede reintentar', async () => {
    let soltar = () => {}
    m.esperaLiga = new Promise(r => (soltar = r))
    m.fallaLiga = true
    await elegirEva()
    tocar('Añadir cliente')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled())
    await act(async () => soltar())
    await waitFor(() => expect(m.avisos).toEqual([NO_ASOCIADO]))
    expect(hoja()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Añadir cliente' })).toBeEnabled()
    m.fallaLiga = false
    m.esperaLiga = null
    tocar('Añadir cliente')
    await waitFor(() => expect(hoja()).not.toBeInTheDocument())
    expect(m.ligas).toEqual(Array(2).fill({ url: LIGA, customerId: 'c7' }))
  })
})

describe('contacto que esta persona no puede ver (hz:e255fb63:D1)', () => {
  const ROSA = { id: 'c7', firstName: 'Rosa', lastName: 'Lirio', email: null, phone: null }
  const oculto = { ...ROSA, contactoOculto: { telefono: false, correo: true } }
  async function pago(cliente: any) {
    m.customer = cliente
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>,
    )
    return screen.findByRole('button', { name: 'Rosa Lirio' })
  }

  it('🔴 guarda el apellido: el correo oculto sale apagado y no viaja; el teléfono que falta se puede escribir', async () => {
    fireEvent.click(await pago(oculto))
    await screen.findByRole('heading', { name: 'Editar cliente' })
    expect(screen.getByPlaceholderText('contactoOculto.correo')).toBeDisabled()
    expect(telefono()).toBeEnabled()
    fireEvent.change(screen.getByDisplayValue('Lirio'), { target: { value: 'Pérez' } })
    tocar('Guardar')
    await waitFor(() => expect(m.ediciones).toEqual([{ firstName: 'Rosa', lastName: 'Pérez' }]))
  })

  it('🔴 el ticket se manda al correo de su ficha', async () => {
    await pago(oculto)
    tocar('Enviar ticket digital')
    const correo = await screen.findByPlaceholderText('cliente@ejemplo.com')
    expect(correo).toHaveAccessibleDescription(/contactoOculto\.alCorreoDe/)
    tocar('Enviar')
    await waitFor(() => expect(m.altas).toEqual([{ recipientCustomerId: 'c7' }]))
  })

  it('otro correo escrito a mano gana', async () => {
    await pago(oculto)
    tocar('Enviar ticket digital')
    fireEvent.change(await screen.findByPlaceholderText('cliente@ejemplo.com'), { target: { value: 'otro@example.test' } })
    tocar('Enviar')
    await waitFor(() => expect(m.altas).toEqual([{ recipientEmail: 'otro@example.test' }]))
  })

  it('al elegir cliente: dice que está oculto y si hay otra persona con ese nombre', async () => {
    m.directorio = [
      { ...oculto, nombreRepetido: true },
      { ...ROSA, id: 'c8', firstName: 'Eva', email: 'eva@example.test' },
    ]
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>,
    )
    const menu = (await screen.findAllByRole('button')).find(b => b.getAttribute('aria-haspopup') === 'menu')!
    fireEvent.keyDown(menu, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Añadir cliente' }))
    expect(await screen.findByRole('button', { name: /Rosa Lirio.*contactoOculto\.correo.*contactoOculto\.nombreRepetido/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /^Eva Lirio\s*eva@example.test$/ })).toBeEnabled()
  })
})
