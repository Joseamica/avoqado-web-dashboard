/**
 * hz:3d4be3d8:D3: «¿Dónde se pone solo?» en la página, el asistente y la ventana del cupón, con los campos y textos de verdad.
 * Lo que se cuida: la casilla nunca promete algo que el SERVIDOR rechaza, y nada se prende ni se manda sin que el dueño lo elija.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'
import type { Discount } from '@/types/discount'

const svc = vi.hoisted(() => ({ toast: vi.fn(), createDiscount: vi.fn(), updateDiscount: vi.fn(), getDiscountPosDevices: vi.fn() }))

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: svc.toast }) }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('../../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [], isLoading: false }),
}))
vi.mock('@/services/discount.service', () => ({ default: svc }))

import DiscountForm from '../../DiscountForm'
import { CreateDiscountDialog } from '../CreateDiscountDialog'
import { DiscountWizard } from '../DiscountWizard'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

const campos = es.discounts.form.fields
const ayuda = es.discounts.form.hints.autoApplyInPos
const razones = es.discounts.form.autoApply.reasons

const pintar = (ui: ReactNode) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

const caja = () => screen.getByRole('switch', { name: 'Caja' })
const enLinea = () => screen.getByRole('switch', { name: 'Tienda en línea' })
// Por su `name`: la etiqueta de los campos de dinero apunta a un <div>, no al campo.
const campo = (nombre: keyof Discount) => document.querySelector<HTMLInputElement>(`input[name="${nombre}"]`)!
const escribir = (nombre: keyof Discount, valor: string) => fireEvent.change(campo(nombre), { target: { value: valor } })

const GUARDADO: Discount = {
  id: 'd1',
  venueId: 'v1',
  name: 'Martes',
  type: 'PERCENTAGE',
  value: 20,
  scope: 'ITEM',
  targetItemIds: ['p1'],
  isAutomatic: false,
  autoApplyInPos: false,
  priority: 0,
  requiresApproval: false,
  currentUses: 0,
  applyBeforeTax: true,
  modifyTaxBasis: true,
  isStackable: false,
  stackPriority: 0,
  active: true,
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
}

/** Abre el asistente con un descuento guardado y llega al último paso, tocando lo que se pida en cada uno. */
const editar = async (
  cambio: Partial<Discount> = {},
  { enDatos, enAlcance, enReglas }: { enDatos?: () => unknown; enAlcance?: () => void; enReglas?: () => void } = {},
) => {
  pintar(<DiscountWizard open onOpenChange={vi.fn()} venueId="v1" editDiscount={{ ...GUARDADO, ...cambio }} />)
  await enDatos?.()
  await siguiente(es.discounts.wizard.step2.header)
  enAlcance?.()
  await siguiente(es.discounts.wizard.step3.header)
  enReglas?.()
  await siguiente(es.discounts.wizard.step4.header)
}
/** Las tarjetas de tipo y de alcance: su `id` es el valor. */
const elegir = (valor: string) => fireEvent.click(document.getElementById(valor)!)
const atras = async (titulo: string) => {
  fireEvent.click(screen.getByRole('button', { name: comunes.back }))
  await screen.findByText(titulo)
}
const siguiente = async (titulo: string) => {
  fireEvent.click(screen.getByRole('button', { name: comunes.next }))
  await screen.findByText(titulo)
}
const guardarEdicion = async () => {
  fireEvent.click(screen.getByRole('button', { name: comunes.save }))
  await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalled())
  // Como viaja: JSON quita lo que va undefined.
  return JSON.parse(JSON.stringify(svc.updateDiscount.mock.lastCall![2]))
}

/** La página de crear, ya con un descuento que la caja sí puede poner sola. */
const crearEnLaPagina = async () => {
  pintar(<DiscountForm />)
  escribir('name', 'Martes')
  escribir('value', '20')
  fireEvent.change(screen.getAllByRole('combobox', { name: 'select' })[1], { target: { value: 'ITEM' } })
  await waitFor(() => expect(caja()).toBeEnabled())
}
const guardarPagina = () => fireEvent.click(screen.getByRole('button', { name: es.discounts.actions.save }))

const rechazo = (status: number, code: string, message: string) => ({ response: { status, data: { code, message } } })

beforeEach(() => {
  vi.clearAllMocks()
  svc.createDiscount.mockResolvedValue({ id: 'nuevo' })
  svc.updateDiscount.mockResolvedValue({ id: 'd1' })
  svc.getDiscountPosDevices.mockResolvedValue({ supporting: 2, notSupporting: [] })
})
afterEach(cleanup)

describe('«¿Dónde se pone solo?» al crear', () => {
  it('uno recién empezado (toda la cuenta) no deja marcar «Caja» y dice por qué; la tienda en línea sí', async () => {
    pintar(<DiscountForm />)
    escribir('value', '20')
    expect(screen.getByRole('group', { name: '¿Dónde se pone solo?' })).toHaveAccessibleDescription('Donde no lo marques, no se pone solo.')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.ALCANCE))
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()
    expect(enLinea()).toBeEnabled()
  })

  it('marcar «Caja» manda autoApplyInPos: true, sin prender la tienda en línea', async () => {
    await crearEnLaPagina()
    expect(caja()).toHaveAccessibleDescription(ayuda)
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ autoApplyInPos: true, isAutomatic: false })
  })

  it('sin tocarla manda false', async () => {
    await crearEnLaPagina()
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalled())
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ autoApplyInPos: false, isAutomatic: false })
  })

  it('poner compra mínima la apaga y enseña la razón; quitarla deja elegir otra vez, sin marcarla sola', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    expect(caja()).toBeChecked()

    escribir('minPurchaseAmount', '100')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.COMPRA_MINIMA))
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()

    escribir('minPurchaseAmount', '')
    await waitFor(() => expect(caja()).toBeEnabled())
    expect(caja()).toHaveAccessibleDescription(ayuda)
    expect(caja()).not.toBeChecked()
  })

  it('borrar el porcentaje para escribir otro no la apaga; dejarlo en 100 sí', async () => {
    await crearEnLaPagina()
    fireEvent.click(caja())
    escribir('value', '')
    expect(campo('value')).toHaveDisplayValue('')
    escribir('value', '15')
    await waitFor(() => expect(caja()).toBeChecked())

    escribir('value', '100')
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.PORCENTAJE))
    expect(caja()).not.toBeChecked()
    escribir('value', '15')
    await waitFor(() => expect(caja()).toBeEnabled())
    expect(caja()).not.toBeChecked()
  })

  it('un descuento para un cupón no puede ir solo en la caja: se pone con su código', async () => {
    pintar(<CreateDiscountDialog venueId="v1" open onOpenChange={vi.fn()} onSuccess={vi.fn()} />)
    expect(await screen.findByRole('switch', { name: 'Caja' })).toBeDisabled()
    expect(caja()).toHaveAccessibleDescription(razones.CUPON)
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
  })

  it('en la página, marcar «Caja» dice qué cajas ya lo hacen', async () => {
    await crearEnLaPagina()
    expect(svc.getDiscountPosDevices).not.toHaveBeenCalled()
    fireEvent.click(caja())
    expect(await screen.findByText('Listo en tus 2 cajas.')).toBeInTheDocument()
    expect(svc.getDiscountPosDevices).toHaveBeenCalledWith('v1')
  })
})

describe('«¿Dónde se pone solo?» al editar (asistente)', () => {
  it('uno que ya tiene «Caja» enseña al llegar qué cajas lo hacen', async () => {
    await editar({ autoApplyInPos: true })
    expect(await screen.findByText('Listo en tus 2 cajas.')).toBeInTheDocument()
  })

  it('uno automático de antes sale con «Tienda en línea» y sin «Caja»; guardarlo igual no manda ninguno', async () => {
    await editar({ isAutomatic: true })
    expect(enLinea()).toBeChecked()
    expect(caja()).not.toBeChecked()
    expect(caja()).toBeEnabled()
    const enviado = await guardarEdicion()
    expect(enviado).not.toHaveProperty('autoApplyInPos')
    expect(enviado).not.toHaveProperty('isAutomatic')
  })

  it('uno ya marcado sale marcado, y marcarlo o desmarcarlo manda sólo eso', async () => {
    await editar({ autoApplyInPos: true })
    expect(caja()).toBeChecked()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false })
  })

  it('ponerle compra mínima la apaga antes de guardar y manda las dos cosas', async () => {
    await editar({ autoApplyInPos: true }, { enReglas: () => escribir('minPurchaseAmount', '100') })
    expect(caja()).not.toBeChecked()
    expect(caja()).toHaveAccessibleDescription(razones.COMPRA_MINIMA)
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false, minPurchaseAmount: 100 })
  })

  it.each([
    ['la compra mínima', 'minPurchaseAmount'],
    ['el máximo en pesos', 'maxDiscountAmount'],
    ['el tope de usos', 'maxTotalUses'],
    ['el tope por cliente', 'maxUsesPerCustomer'],
  ] as const)('quitarle %s que ya tenía deja marcarla y manda el campo vacío (null)', async (_que, tope) => {
    await editar(
      { [tope]: 50 },
      {
        enReglas: () => {
          escribir(tope, '')
          // Se queda vacío: antes volvía a enseñar el 50 ya borrado.
          expect(campo(tope)).toHaveDisplayValue('')
        },
      },
    )
    expect(caja()).toBeEnabled()
    expect(caja()).not.toBeChecked()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: true, [tope]: null })
  })

  it.each(['maxDiscountAmount', 'minPurchaseAmount'] as const)('%s guardado en 0: guardar sin tocarlo no lo quita', async tope => {
    await editar({ [tope]: 0 })
    expect(await guardarEdicion()).toEqual({})
  })

  it('bajar el máximo a 0 manda 0 (no rebaja nada), no «sin máximo»', async () => {
    await editar({ maxDiscountAmount: 50 }, { enReglas: () => escribir('maxDiscountAmount', '0') })
    expect(await guardarEdicion()).toEqual({ maxDiscountAmount: 0 })
  })

  it('pasarlo de un grupo de clientes a productos le quita el grupo y deja marcar «Caja»', async () => {
    await editar({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' }, { enAlcance: () => elegir('ITEM') })
    expect(caja()).toBeEnabled()
    fireEvent.click(caja())
    expect(await guardarEdicion()).toEqual({ scope: 'ITEM', customerGroupId: null, autoApplyInPos: true })
  })

  it('si se arrepiente y vuelve al grupo de clientes, el grupo se queda y «Caja» se apaga', async () => {
    await editar({ scope: 'CUSTOMER_GROUP', customerGroupId: 'g1' }, { enAlcance: () => elegir('ITEM') })
    fireEvent.click(caja())
    expect(caja()).toBeChecked()
    await atras(es.discounts.wizard.step3.header)
    await atras(es.discounts.wizard.step2.header)
    elegir('CUSTOMER_GROUP')
    await siguiente(es.discounts.wizard.step3.header)
    await siguiente(es.discounts.wizard.step4.header)
    await waitFor(() => expect(caja()).not.toBeChecked())
    expect(caja()).toHaveAccessibleDescription(razones.ALCANCE)
    expect(await guardarEdicion()).toEqual({})
  })

  it('borrar el porcentaje se queda vacío y no deja seguir hasta escribir otro', async () => {
    await editar(
      {},
      {
        enDatos: async () => {
          escribir('value', '')
          expect(campo('value')).toHaveDisplayValue('')
          fireEvent.click(screen.getByRole('button', { name: comunes.next }))
          expect(await screen.findByText(es.discounts.form.validation.valueRequired)).toBeInTheDocument()
          escribir('value', '15')
        },
      },
    )
    expect(await guardarEdicion()).toEqual({ type: 'PERCENTAGE', value: 15 })
  })

  it('borrar el porcentaje y volverlo cortesía no manda un número vacío, que el SERVIDOR rechaza', async () => {
    await editar(
      {},
      {
        enDatos: () => {
          escribir('value', '')
          elegir('COMP')
        },
      },
    )
    const enviado = await guardarEdicion()
    expect(enviado).toMatchObject({ type: 'COMP' })
    expect(enviado).not.toHaveProperty('value')
  })

  it('pedir aprobación en el mismo paso la apaga con su razón', async () => {
    await editar({ autoApplyInPos: true })
    fireEvent.click(screen.getByRole('switch', { name: campos.requiresApproval }))
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(razones.APROBACION))
    expect(caja()).not.toBeChecked()
  })

  it.each([
    ['con cupón activo', { hasActiveCoupon: true }, razones.CUPON],
    ['asignado a clientes', { hasAssignedCustomers: true }, razones.CLIENTES],
    ['con cantidad mínima guardada', { minQuantity: 3 }, razones.CANTIDAD_MINIMA],
    ['de un grupo de clientes', { customerGroupId: 'g1' }, razones.GRUPO],
  ])('%s: sale apagada con su razón, que sólo sabe el SERVIDOR, y guardar no manda nada', async (_caso, guardado, razon) => {
    await editar(guardado)
    expect(caja()).toBeDisabled()
    expect(caja()).toHaveAccessibleDescription(razon)
    expect(await guardarEdicion()).toEqual({})
  })

  it('uno que llega marcado y ya no puede (tiene cupón) sale sin marcar, con su razón, y al guardar se quita', async () => {
    await editar({ autoApplyInPos: true, hasActiveCoupon: true })
    expect(caja()).toBeDisabled()
    expect(caja()).not.toBeChecked()
    expect(caja()).toHaveAccessibleDescription(razones.CUPON)
    expect(await guardarEdicion()).toEqual({ autoApplyInPos: false })
  })

  it('un descuento apagado puede seguir marcado', async () => {
    await editar({ autoApplyInPos: true, active: false })
    expect(caja()).toBeEnabled()
    expect(caja()).toBeChecked()
    expect(await guardarEdicion()).toEqual({})
  })

  it('con un SERVIDOR que todavía no manda el campo no sale «Caja» ni se manda nada de ella', async () => {
    await editar({ autoApplyInPos: undefined })
    expect(screen.queryByRole('switch', { name: 'Caja' })).toBeNull()
    expect(enLinea()).toBeEnabled()
    expect(await guardarEdicion()).toEqual({})
  })

  it('la prioridad sale con cualquiera de las dos marcada', async () => {
    await editar()
    expect(screen.queryByLabelText(campos.priority)).toBeNull()
    fireEvent.click(caja())
    expect(await screen.findByLabelText(campos.priority)).toBeInTheDocument()
    fireEvent.click(caja())
    await waitFor(() => expect(screen.queryByLabelText(campos.priority)).toBeNull())
    fireEvent.click(enLinea())
    expect(await screen.findByLabelText(campos.priority)).toBeInTheDocument()
  })
})

describe('Si el SERVIDOR la rechaza, lo dice junto a la casilla', () => {
  const NO_APLICA = [400, 'AUTO_POS_NO_APLICA', razones.CUPON] as const
  const TOPE = [409, 'AUTO_POS_TOPE', 'Ya tienes 200 descuentos que se ponen solos: apaga uno.'] as const

  it.each([NO_APLICA, TOPE])('página, %s %s: conserva lo escrito y deja guardar otra vez', async (status, code, mensaje) => {
    svc.createDiscount.mockRejectedValueOnce(rechazo(status, code, mensaje))
    await crearEnLaPagina()
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${mensaje}`))
    expect(caja()).toBeChecked()
    expect(campo('name')).toHaveDisplayValue('Martes')

    fireEvent.click(caja())
    await waitFor(() => expect(screen.queryByText(mensaje)).toBeNull())
    guardarPagina()
    await waitFor(() => expect(svc.createDiscount).toHaveBeenCalledTimes(2))
    expect(svc.createDiscount.mock.lastCall![1]).toMatchObject({ name: 'Martes', autoApplyInPos: false })
  })

  it.each([NO_APLICA, TOPE])(
    'asistente, %s %s: se queda en el paso, conserva la casilla y deja guardar otra vez',
    async (status, code, mensaje) => {
      svc.updateDiscount.mockRejectedValueOnce(rechazo(status, code, mensaje))
      await editar()
      fireEvent.click(caja())
      await guardarEdicion()
      await waitFor(() => expect(caja()).toHaveAccessibleDescription(`${ayuda} ${mensaje}`))
      expect(caja()).toBeChecked()

      fireEvent.click(caja())
      await waitFor(() => expect(screen.queryByText(mensaje)).toBeNull())
      fireEvent.click(caja())
      fireEvent.click(screen.getByRole('button', { name: comunes.save }))
      await waitFor(() => expect(svc.updateDiscount).toHaveBeenCalledTimes(2))
    },
  )

  it('si después una edición la apaga, el rechazo viejo ya no sale junto a ella', async () => {
    svc.updateDiscount.mockRejectedValueOnce(rechazo(...TOPE))
    await editar()
    fireEvent.click(caja())
    await guardarEdicion()
    expect(await screen.findByText(TOPE[2])).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: campos.requiresApproval }))
    await waitFor(() => expect(caja()).not.toBeChecked())
    expect(caja()).toHaveAccessibleDescription(razones.APROBACION)
    expect(screen.queryByText(TOPE[2])).toBeNull()
  })

  it('otro error no se le achaca a la casilla', async () => {
    svc.createDiscount.mockRejectedValueOnce(rechazo(400, 'OTRO', 'Elige al menos una categoría'))
    await crearEnLaPagina()
    fireEvent.click(caja())
    guardarPagina()
    await waitFor(() => expect(svc.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Elige al menos una categoría' })))
    expect(caja()).toHaveAccessibleDescription(ayuda)
  })
})
