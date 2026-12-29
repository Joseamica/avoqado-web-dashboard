/**
 * A qué tasa se compró (hz:45f9fb9c:D1). Sin preguntarlo, una compra al 8 % de frontera entraba a la DIOT como la mitad al 16 %.
 * Los textos son los reales de `es`, para que la prueba lea lo mismo que el dueño.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import api from '@/api'
import Expenses from './Expenses'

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
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

type Usuario = ReturnType<typeof userEvent.setup>

// Radix abre su lista con el teclado; con el ratón pide `hasPointerCapture`, que jsdom no trae.
async function elegir(user: Usuario, campo: string, opcion: string | RegExp) {
  screen.getByRole('combobox', { name: campo }).focus()
  await user.keyboard('{Enter}')
  ;(await screen.findByRole('option', { name: opcion })).focus()
  await user.keyboard('{Enter}')
}
const campo = (nombre: string) => screen.getByLabelText(nombre, { selector: 'input' }) as HTMLInputElement
const guardar = () => screen.getByRole('button', { name: 'Guardar gasto' })
async function mandado() {
  await waitFor(() => expect(api.post).toHaveBeenCalled())
  return vi.mocked(api.post).mock.calls[0][1] as Record<string, unknown>
}

/** Abre «Registrar gasto» con un proveedor y un subtotal, pagado por transferencia. */
async function abrir(subtotal: string) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <Expenses />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Aún no registras gastos este periodo')
  const user = userEvent.setup()
  await user.click(screen.getAllByRole('button', { name: 'Registrar gasto' })[0])
  await user.type(screen.getByPlaceholderText('XAXX010101000'), 'AAA010101AAA')
  await user.type(screen.getByPlaceholderText('Ej. Café del Centro SA'), 'Abarrotes')
  await user.type(campo('Subtotal'), subtotal)
  await elegir(user, '¿Con qué lo pagaste?', 'Transferencia electrónica')
  return user
}

beforeEach(() => {
  vi.mocked(api.get).mockResolvedValue({
    data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', expenses: [], summary: { count: 0, totalCents: 0, ivaCents: 0, deducibleCents: 0 } },
  })
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: {} })
})

const asiViene = () => screen.getByRole('checkbox', { name: 'Así viene en mi factura' })

describe('Registrar gasto · a qué tasa se compró', () => {
  it('sin tocar nada, todo es al 16 %', async () => {
    const user = await abrir('1000')
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 160_00, totalCents: 1160_00, iva16BaseCents: 1000_00, iva8BaseCents: 0 })
  })

  it('🔴 al 8 % de frontera: sugiere ese IVA y lo manda al 8 %', async () => {
    const user = await abrir('1000')
    await elegir(user, 'Tasa de IVA', '8 % (frontera)')
    expect(campo('IVA')).toHaveValue(80)
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 80_00, totalCents: 1080_00, iva16BaseCents: 0, iva8BaseCents: 1000_00 })
  })

  it.each([
    [/^0 %/, { iva0BaseCents: 1000_00, exentoBaseCents: 0, noObjetoBaseCents: 0 }],
    [/^Exento/, { iva0BaseCents: 0, exentoBaseCents: 1000_00, noObjetoBaseCents: 0 }],
    [/^No causa IVA/, { iva0BaseCents: 0, exentoBaseCents: 0, noObjetoBaseCents: 1000_00 }],
  ])('sin IVA dice por qué: %s', async (opcion, bases) => {
    const user = await abrir('1000')
    await elegir(user, 'Tasa de IVA', opcion)
    expect(campo('IVA')).toBeDisabled()
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 0, totalCents: 1000_00, iva16BaseCents: 0, iva8BaseCents: 0, ...bases })
  })

  it('el IVA sugerido cuenta el descuento y el IEPS', async () => {
    const user = await abrir('1000')
    await user.type(campo('Descuento'), '100')
    await user.type(campo('IEPS'), '50')
    expect(campo('IVA')).toHaveValue(152)
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ iva16BaseCents: 950_00, ivaCents: 152_00 })
  })

  it('🔴 si el IVA no es el de esa tasa, avisa, ofrece «Varias tasas» y sólo guarda si confirma que así viene', async () => {
    const user = await abrir('1000')
    expect(screen.queryByText(/Varias tasas»/)).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Así viene en mi factura' })).not.toBeInTheDocument()
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), '80')
    expect(screen.getByText(/Varias tasas»/)).toHaveTextContent('$160.00')
    expect(guardar()).toBeDisabled()
    await user.click(asiViene())
    expect(guardar()).toBeEnabled()
    // Lo confirmado vale para esos importes: si cambian, se vuelve a pedir.
    await user.type(campo('IVA'), '.50')
    expect(asiViene()).not.toBeChecked()
    expect(guardar()).toBeDisabled()
    await user.click(asiViene())
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 80_50, iva16BaseCents: 1000_00, ivaComoEnLaFactura: true })
  })

  it('si el IVA va con su tasa no manda nada confirmado', async () => {
    const user = await abrir('1000')
    await user.click(guardar())
    expect(await mandado()).not.toHaveProperty('ivaComoEnLaFactura')
  })

  it('🔴 varias tasas: manda cuánto a cada una, sin deducir nada', async () => {
    const user = await abrir('136.21')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    expect(guardar()).toBeDisabled() // todavía no dice cuánto a cada una
    await user.type(campo('Compra al 16 %'), '86.21')
    expect(campo('IVA')).toHaveValue(13.79)
    expect(screen.getByText(/por repartir/)).toHaveTextContent('$50.00')
    expect(guardar()).toBeDisabled() // no se supone que lo que falta no causa IVA: se dice
    await user.type(campo('Compra al 0 %'), '50')
    expect(screen.queryByText(/por repartir/)).not.toBeInTheDocument()
    await user.click(guardar())
    expect(await mandado()).toMatchObject({
      ivaCents: 13_79,
      totalCents: 150_00,
      iva16BaseCents: 86_21,
      iva8BaseCents: 0,
      iva0BaseCents: 50_00,
      exentoBaseCents: 0,
    })
  })

  it('🔴 con 16 % y 8 % en la misma factura pide también el IVA al 8 %, y no lo rellena solo', async () => {
    const user = await abrir('585')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '195')
    expect(screen.queryByLabelText('IVA al 8 %')).not.toBeInTheDocument()
    await user.type(campo('Compra al 8 %'), '390')
    expect(campo('IVA')).toHaveValue(62.4)
    expect(campo('IVA al 8 %')).toHaveValue(null)
    expect(screen.getByText('Copia también cuánto IVA fue al 8 %, como viene en tu factura.')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    await user.type(campo('IVA al 8 %'), '31.20')
    expect(screen.queryByText(/serían/)).not.toBeInTheDocument()
    // El total coincide y el reparto no: también lo dice.
    await user.clear(campo('IVA al 8 %'))
    await user.type(campo('IVA al 8 %'), '30')
    expect(screen.getByText('Con esas compras serían $31.20 al 16 % y $31.20 al 8 %.')).toBeInTheDocument()
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), '61.20')
    await user.click(asiViene())
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 61_20, iva8Cents: 30_00, iva16BaseCents: 195_00, iva8BaseCents: 390_00 })
  })

  it('🔴 el IVA de cada tasa se redondea por separado: $144.11 + $70.76, no $214.86', async () => {
    const user = await abrir('1785.14')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '900.67')
    await user.type(campo('Compra al 8 %'), '884.47')
    expect(campo('IVA')).toHaveValue(214.87)
  })

  it.each([
    ['un centavo de menos en cada tasa son dos en el total', '70.81', '214.80'],
    ['uno de más al 8 % y uno de menos en el total son dos al 16 %', '70.83', '214.81'],
  ])('🔴 también lo pide confirmar si %s', async (_caso, al8, total) => {
    const user = await abrir('1785.19')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '900')
    await user.type(campo('Compra al 8 %'), '885.19')
    await user.type(campo('IVA al 8 %'), al8)
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), total)
    expect(screen.getByText('Con esas compras serían $144.00 al 16 % y $70.82 al 8 %.')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })

  it('🔴 el IVA total sugerido usa el IVA al 8 % que ya copió de su factura', async () => {
    const user = await abrir('1785.19')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '900.01')
    await user.type(campo('Compra al 8 %'), '885.18')
    expect(campo('IVA')).toHaveValue(214.81)
    await user.type(campo('IVA al 8 %'), '70.82') // dos renglones de $442.59, cada uno con $35.41
    expect(campo('IVA')).toHaveValue(214.82)
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 214_82, iva8Cents: 70_82, totalCents: 2000_01 })
  })

  it('🔴 «Así viene en mi factura» no vale para otro reparto', async () => {
    const user = await abrir('1000')
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), '79.90')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '500')
    await user.type(campo('Compra al 0 %'), '500')
    await user.click(asiViene())
    expect(guardar()).toBeEnabled()
    // Mismo IVA calculado, otra compra: ya no es lo que confirmó.
    await user.clear(campo('Compra al 0 %'))
    await user.type(campo('Compra exenta'), '500')
    expect(asiViene()).not.toBeChecked()
    expect(guardar()).toBeDisabled()
  })

  it('🔴 si las partes no suman la compra por centavos (una factura en dólares), lo dice y pide confirmar', async () => {
    const user = await abrir('2000.20')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '1000.20')
    await user.type(campo('Compra al 0 %'), '1000.20')
    expect(screen.getByText(/de más/)).toHaveTextContent('$0.20')
    expect(guardar()).toBeDisabled()
    await user.click(asiViene())
    expect(guardar()).toBeEnabled()
    // Con otro subtotal, ya no es lo que confirmó.
    await user.clear(campo('Subtotal'))
    await user.type(campo('Subtotal'), '2000.10')
    expect(asiViene()).not.toBeChecked()
  })

  it('🔴 borrar 50¢ de una compra no pasa por redondeo', async () => {
    const user = await abrir('1724.21')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '1723.71')
    expect(screen.getByText(/por repartir/)).toHaveTextContent('$0.50')
    expect(guardar()).toBeDisabled()
  })

  it('🔴 si la compra al 16 % era al 0 %, no se pierde el IVA al 8 % que ya copió', async () => {
    const user = await abrir('890')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '500')
    await user.type(campo('Compra al 8 %'), '390')
    await user.type(campo('IVA al 8 %'), '30')
    await user.clear(campo('Compra al 16 %'))
    await user.type(campo('Compra al 0 %'), '500')
    expect(campo('IVA')).toHaveValue(30)
    expect(campo('IVA al 8 %')).toHaveValue(30)
    expect(screen.getByText('Con esas compras serían $31.20 de IVA.')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    await user.click(asiViene())
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 30_00, iva8Cents: 30_00, iva8BaseCents: 390_00, iva16BaseCents: 0 })
  })

  it('🔴 …y si también había escrito el IVA total, dice que no coinciden y no deja guardar', async () => {
    const user = await abrir('890')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '7.5')
    await user.type(campo('Compra al 8 %'), '390')
    await user.type(campo('Compra al 0 %'), '492.5')
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), '31.20')
    await user.type(campo('IVA al 8 %'), '30')
    await user.clear(campo('Compra al 16 %'))
    await user.clear(campo('Compra al 0 %'))
    await user.type(campo('Compra al 0 %'), '500')
    expect(campo('IVA al 8 %')).toHaveValue(30)
    expect(screen.getByText('Con esas compras serían $0.00 al 16 % y $31.20 al 8 %.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Así viene en mi factura' })).not.toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    await user.clear(campo('IVA al 8 %')) // ya no lo dice: todo el IVA es de su única tasa
    expect(guardar()).toBeEnabled()
  })

  it('🔴 lo escrito en «Varias tasas» no cuenta al elegir una sola', async () => {
    const user = await abrir('1851.86')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '0.06')
    await user.type(campo('Compra al 8 %'), '1851.80')
    await user.type(campo('IVA al 8 %'), '148.14')
    await elegir(user, 'Tasa de IVA', '8 % (frontera)')
    expect(campo('IVA')).toHaveValue(148.15)
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 148_15, totalCents: 2000_01, iva8BaseCents: 1851_86 })
  })

  it.each([
    ['1790.29', '1310.715', '479.574', 209.71], // $1,310.72 × 16 % daría $209.72
    ['1760', '1500.034', '259.966', 240.01], // $1,500.03 × 16 % daría $240.00
  ])('🔴 el IVA sugerido sale de lo que escribió, no de la compra ya redondeada: %s', async (subtotal, al16, al0, iva) => {
    const user = await abrir(subtotal)
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), al16)
    await user.type(campo('Compra al 0 %'), al0)
    expect(campo('IVA')).toHaveValue(iva)
    expect(guardar()).toBeEnabled()
  })

  it.each([
    ['16 %', '1500.034', 240.01],
    ['8 % (frontera)', '1000.064', 80.01],
  ])('🔴 …igual con una sola tasa: %s', async (tasa, subtotal, iva) => {
    const user = await abrir(subtotal)
    if (tasa !== '16 %') await elegir(user, 'Tasa de IVA', tasa)
    expect(campo('IVA')).toHaveValue(iva)
    expect(guardar()).toBeEnabled()
  })

  it.each([
    ['16 %', '2050.31625', '20', 283.23],
    ['8 % (frontera)', '2155.3475', '', 148.42],
  ])('🔴 …también con descuento e IEPS, sin el error de la resta: %s', async (tasa, subtotal, ieps, iva) => {
    const user = await abrir(subtotal)
    if (tasa !== '16 %') await elegir(user, 'Tasa de IVA', tasa)
    fireEvent.change(campo('Descuento'), { target: { value: '300.16' } })
    fireEvent.change(campo('IEPS'), { target: { value: ieps } })
    expect(campo('IVA')).toHaveValue(iva)
  })

  it('con más decimales que los seis de la factura, una sola tasa y «Varias tasas» sugieren lo mismo', async () => {
    const user = await abrir('2050.3162499')
    fireEvent.change(campo('Descuento'), { target: { value: '300.16' } })
    fireEvent.change(campo('IEPS'), { target: { value: '20' } })
    const una = campo('IVA').value
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    fireEvent.change(campo('Compra al 16 %'), { target: { value: '1770.1562499' } })
    expect(campo('IVA').value).toBe(una)
  })

  it('🔴 una base con tres decimales se redondea como en el XML', async () => {
    const user = await abrir('1993.48')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '40.785')
    await user.type(campo('Compra al 0 %'), '1952.695')
    expect(campo('IVA')).toHaveValue(6.53)
    expect(screen.getByText(/de más/)).toHaveTextContent('$0.01')
    expect(guardar()).toBeDisabled()
  })

  it('🔴 mientras guarda, nada de la ventana se puede tocar, tampoco las listas', async () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}))
    const user = await abrir('1000')
    const campos = campo('Subtotal').closest('fieldset')
    expect(campos).not.toHaveAttribute('inert')
    await user.click(guardar())
    await waitFor(() => expect(campos).toHaveAttribute('inert')) // una lista de Radix se abre con el ratón aunque el fieldset esté apagado
  })

  it('🔴 repartir de más tampoco deja guardar', async () => {
    const user = await abrir('100')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 0 %'), '60')
    await user.type(campo('Compra exenta'), '41')
    expect(screen.getByText(/de más/)).toHaveTextContent('$1.00')
    expect(guardar()).toBeDisabled()
  })

  it('🔴 seguir el consejo de «Varias tasas» no borra el IVA que copió de su factura', async () => {
    const user = await abrir('11716.70')
    await user.clear(campo('IVA'))
    await user.type(campo('IVA'), '1795.20')
    await elegir(user, 'Tasa de IVA', 'Varias tasas')
    await user.type(campo('Compra al 16 %'), '11216.70')
    await user.type(campo('Compra al 0 %'), '500')
    await user.click(asiViene())
    await user.click(guardar())
    expect(await mandado()).toMatchObject({ ivaCents: 1795_20, totalCents: 13511_90 })
  })

  it('🔴 gasolina: pide la base del IVA que trae la factura; el resto no causa IVA', async () => {
    const user = await abrir('1000')
    await elegir(user, 'Categoría', 'Combustible')
    await elegir(user, 'Tasa de IVA', '8 % (frontera)')
    expect(campo('IVA')).toHaveValue(null)
    expect(guardar()).toBeDisabled()
    await user.type(campo('Base del IVA'), '980.49')
    expect(campo('IVA')).toHaveValue(78.44)
    await user.click(guardar())
    expect(await mandado()).toMatchObject({
      ivaCents: 78_44,
      totalCents: 1078_44,
      iva16BaseCents: 0,
      iva8BaseCents: 980_49,
      noObjetoBaseCents: 19_51,
    })
  })

  it('gasolina: la base no puede pasar de lo que se compró', async () => {
    const user = await abrir('1000')
    await elegir(user, 'Categoría', 'Combustible')
    await user.type(campo('Base del IVA'), '1200')
    expect(screen.getByText(/de más/)).toHaveTextContent('$200.00')
    expect(guardar()).toBeDisabled()
  })

  it('🔴 mientras guarda no se puede cambiar la tasa ni cerrar; si falla, regresa con todo', async () => {
    let falla = (_: unknown) => {}
    vi.mocked(api.post).mockReturnValue(new Promise((_, no) => (falla = no)))
    const user = await abrir('1000')
    await elegir(user, 'Tasa de IVA', '8 % (frontera)')
    await user.click(guardar())
    await waitFor(() => expect(campo('Subtotal')).toBeDisabled())
    expect(screen.getByRole('combobox', { name: 'Tasa de IVA' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    falla({ response: { data: { message: 'Sin conexión' } } })
    await waitFor(() => expect(campo('Subtotal')).toBeEnabled())
    expect(campo('Subtotal')).toHaveValue(1000)
    expect(screen.getByRole('combobox', { name: 'Tasa de IVA' })).toHaveTextContent('8 % (frontera)')
  })
})
