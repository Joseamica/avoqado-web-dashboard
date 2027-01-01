/**
 * Con qué se pagó un gasto (hz:57ef22f9:D3). Sin preguntarlo, todo salía del banco y era deducible, aunque fuera efectivo.
 * Los textos son los reales de `es`, para que la prueba lea lo mismo que el dueño.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import type { ExpenseDTO } from '@/services/fiscal/expense.service'
import Expenses from './Expenses'

const m = vi.hoisted(() => ({ toast: [] as Array<Record<string, unknown>> }))

vi.mock('react-i18next', async () => {
  const textos = {
    reports: (await import('@/locales/es/reports.json')).default,
    tenderTypes: (await import('@/locales/es/tenderTypes.json')).default,
  } as Record<string, unknown>
  const t = (llave: string, datos: Record<string, unknown> = {}) => {
    const [ns, ruta] = llave.split(':')
    if (!textos[ns]) return llave
    const texto = ruta.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], textos[ns])
    if (typeof texto !== 'string') throw new Error(`Falta el texto ${ns}:${ruta}`)
    return texto.replace(/{{(\w+)}}/g, (_, k) => String(datos[k]))
  }
  const de = (ns: string) => (llave: string, datos?: Record<string, unknown>) => t(llave.includes(':') ? llave : `${ns}:${llave}`, datos)
  return { useTranslation: (ns = 'common') => ({ t: de(ns), i18n: { language: 'es' } }) }
})
vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: Record<string, unknown>) => m.toast.push(a) }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

const GASTO = {
  id: 'e1',
  proveedorNombre: 'Taller Ruiz',
  proveedorRfc: 'AAA010101AAA',
  fechaEmision: '2026-12-10',
  metodoPago: 'PPD',
  formaPago: null,
  categoria: 'GASTO_GENERAL',
  ivaCents: 400_00,
  totalCents: 2900_00,
  deducible: true,
  ivaAcreditable: true,
  paymentStatus: 'UNPAID',
  posted: false,
} as unknown as ExpenseDTO

const NO_DEDUCIBLE = /no es deducible/i

async function abrir(gastos: ExpenseDTO[] = []) {
  vi.mocked(api.get).mockResolvedValue({
    data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', expenses: gastos, summary: { count: gastos.length, totalCents: 0, ivaCents: 0, deducibleCents: 0 } },
  })
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <Expenses />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText(gastos.length ? 'Taller Ruiz' : 'Aún no registras gastos este periodo')
  return userEvent.setup()
}

type Usuario = Awaited<ReturnType<typeof abrir>>

// Radix abre su lista con el teclado; con el ratón pide `hasPointerCapture`, que jsdom no trae.
async function elegir(user: Usuario, campo: string, opcion: string) {
  screen.getByRole('combobox', { name: campo }).focus()
  await user.keyboard('{Enter}')
  ;(await screen.findByRole('option', { name: opcion })).focus()
  await user.keyboard('{Enter}')
}
const FORMA = '¿Con qué lo pagaste?'

async function llenarAlta(user: Usuario, subtotal: string) {
  await user.click(screen.getAllByRole('button', { name: 'Registrar gasto' })[0])
  await user.type(screen.getByPlaceholderText('XAXX010101000'), 'AAA010101AAA')
  await user.type(screen.getByPlaceholderText('Ej. Café del Centro SA'), 'Taller Ruiz')
  await user.type(screen.getAllByPlaceholderText('0.00')[0], subtotal)
}
const guardar = () => screen.getByRole('button', { name: 'Guardar gasto' })
const mandado = () => vi.mocked(api.post).mock.calls[0][1] as Record<string, unknown>

beforeEach(() => {
  m.toast.length = 0
  vi.mocked(api.post).mockResolvedValue({ data: {} })
})

describe('Registrar gasto · con qué se pagó', () => {
  it('no deja guardar un gasto pagado sin decir con qué, y manda la clave del SAT', async () => {
    const user = await abrir()
    await llenarAlta(user, '1000')
    expect(guardar()).toBeDisabled()

    await elegir(user, FORMA, 'Efectivo')
    await user.click(guardar())

    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(mandado()).toMatchObject({ formaPago: '01', paid: true, totalCents: 1160_00 })
  })

  it('efectivo de más de $2,000 avisa antes de guardar; por transferencia, no', async () => {
    const user = await abrir()
    await llenarAlta(user, '2500')
    await elegir(user, FORMA, 'Efectivo')
    expect(screen.getByText(NO_DEDUCIBLE)).toHaveTextContent('$2,000')

    await elegir(user, FORMA, 'Transferencia electrónica')
    expect(screen.queryByText(NO_DEDUCIBLE)).not.toBeInTheDocument()
  })

  it('combustible en efectivo avisa aunque sea poco', async () => {
    const user = await abrir()
    await llenarAlta(user, '100')
    await elegir(user, FORMA, 'Efectivo')
    expect(screen.queryByText(NO_DEDUCIBLE)).not.toBeInTheDocument()

    await elegir(user, 'Categoría', 'Combustible')
    expect(screen.getByText(NO_DEDUCIBLE)).toHaveTextContent(/combustible/i)
  })

  it('si todavía no lo paga, no pregunta con qué', async () => {
    const user = await abrir()
    await llenarAlta(user, '2500')
    await elegir(user, FORMA, 'Efectivo')
    await user.click(screen.getByRole('checkbox', { name: 'Ya lo pagué' }))
    expect(screen.queryByRole('combobox', { name: FORMA })).not.toBeInTheDocument()

    await user.click(guardar())
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(mandado()).toMatchObject({ paid: false, formaPago: null })
  })
})

describe('Marcar pagado · con qué se pagó', () => {
  const confirmar = () => screen.getByRole('button', { name: 'Confirmar pago' })

  it.each([
    ['🔴 si su IVA no se acredita, no lo promete (hz:f2a864fc:D2, Codex código r3 #2)', { ivaAcreditable: false }, 'El IVA de este gasto no se acredita.'],
    ['si se acredita, dice en qué mes', {}, 'la parte que le hayas retenido, en el siguiente.'],
  ])('%s', async (_caso, cambios, texto) => {
    const user = await abrir([{ ...GASTO, ...cambios }])
    await user.click(screen.getByRole('button', { name: 'Marcar pagado' }))
    expect(screen.getByText(/^Registra el pago a Taller Ruiz\./)).toHaveTextContent(texto)
  })

  it('pregunta con qué, avisa si ya no es deducible y lo manda', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { marked: true, missingMappings: [], deducible: false } })
    const user = await abrir([GASTO])
    await user.click(screen.getByRole('button', { name: 'Marcar pagado' }))
    expect(confirmar()).toBeDisabled()

    await elegir(user, FORMA, 'Efectivo')
    expect(screen.getByText(NO_DEDUCIBLE)).toBeInTheDocument()
    await user.click(confirmar())

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(mandado()).toMatchObject({ formaPago: '01' })
  })

  it('si le falta una cuenta contable, lo dice y NO se hace pasar por pagado', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { marked: false, missingMappings: ['CASH_RECEIPT'] } })
    const user = await abrir([GASTO])
    await user.click(screen.getByRole('button', { name: 'Marcar pagado' }))
    await elegir(user, FORMA, 'Efectivo')
    await user.click(confirmar())

    await waitFor(() => expect(m.toast).toHaveLength(1))
    expect(m.toast[0]).toMatchObject({ title: 'No se pudo marcar el gasto como pagado', variant: 'destructive' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('Marcar pagado · cuando otra persona llegó antes', () => {
  const pagarEnEfectivo = async () => {
    const user = await abrir([GASTO])
    await user.click(screen.getByRole('button', { name: 'Marcar pagado' }))
    await elegir(user, FORMA, 'Efectivo')
    vi.mocked(api.get).mockClear()
    await user.click(screen.getByRole('button', { name: 'Confirmar pago' }))
    await waitFor(() => expect(m.toast).toHaveLength(1))
  }

  it('ya estaba pagado (o se perdió la respuesta del primer intento): lo dice, cierra y vuelve a leer la lista', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { marked: false, alreadyPaid: true, missingMappings: [] } })
    await pagarEnEfectivo()
    expect(m.toast[0].title).toBe('Este gasto ya estaba marcado como pagado')
    expect(m.toast[0].variant).toBeUndefined()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.get).toHaveBeenCalled()
  })

  it('cambió mientras tanto (409): no dice que quedó y vuelve a leer la lista', async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { message: 'Alguien más acaba de cambiar este gasto.' } } })
    await pagarEnEfectivo()
    expect(m.toast[0]).toMatchObject({ variant: 'destructive', description: 'Alguien más acaba de cambiar este gasto.' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalled()
  })
})

describe('Importar XML: la factura ya dice con qué se pagó', () => {
  async function importar(quedo: Partial<ExpenseDTO>) {
    m.toast.length = 0
    vi.mocked(api.post).mockResolvedValue({ data: { ...GASTO, metodoPago: 'PUE', paymentStatus: 'PAID', ...quedo } })
    const user = await abrir()
    const archivo = Object.assign(new File(['<x/>'], 'f.xml', { type: 'text/xml' }), { text: async () => '<x/>' }) // jsdom no trae File.text
    await user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, archivo)
    await waitFor(() => expect(m.toast).toHaveLength(1))
    expect(m.toast[0].title).toBe('Gasto importado del CFDI')
    return m.toast[0].description
  }

  it('gasolina en efectivo: dice que no es deducible', async () => {
    expect(await importar({ formaPago: '01', categoria: 'COMBUSTIBLE', totalCents: 348_00, deducible: false })).toMatch(/combustible.*no es deducible/i)
  })

  it('no dice con qué se pagó: avisa que quedó pendiente', async () => {
    expect(await importar({ formaPago: '99', paymentStatus: 'UNPAID' })).toMatch(/quedó «Pendiente»/)
  })

  it('por transferencia: sin aviso', async () => {
    expect(await importar({ formaPago: '03' })).toBeUndefined()
  })

  it('a crédito (PPD): lo normal es que quede pendiente, sin aviso', async () => {
    expect(await importar({ metodoPago: 'PPD', formaPago: '99', paymentStatus: 'UNPAID' })).toBeUndefined()
  })
})

it('la tabla dice con qué se pagó y si no es deducible', async () => {
  await abrir([{ ...GASTO, paymentStatus: 'PAID', formaPago: '01', deducible: false, ivaAcreditable: false }])
  const fila = screen.getByText('Taller Ruiz').closest('tr')!
  expect(within(fila).getByText('Efectivo')).toBeInTheDocument()
  expect(within(fila).getByText('No deducible')).toBeInTheDocument()
})
