/**
 * hz:866db0a4:D5 · Reembolsar desde el panel un cobro de liga de Stripe: «A su tarjeta» manda el dinero (`…/card-refund`) o «Sólo anotarlo»
 * (`…/refund`, lo de D2). Las dos llevan los reembolsos que se veían AL ABRIR la ventana: el SERVIDOR rechaza si la lista ya cambió.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ComponentProps } from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import paymentEn from '@/locales/en/payment.json'
import paymentEs from '@/locales/es/payment.json'
import { olvidarDudas } from '@/pages/OnlineOrdering/lib/devolucionEnDuda'

const post = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: { post, get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { IssueRefundSheet } from '../IssueRefundSheet'

type Props = ComponentProps<typeof IssueRefundSheet>
const A_LA_TARJETA = '/api/v1/dashboard/venues/v1/payments/p1/card-refund'
const SOLO_ANOTAR = '/api/v1/dashboard/venues/v1/payments/p1/refund'
const TARJETA = /^A su tarjeta •••• 1234/
const ANOTAR = 'Sólo anotarlo: ya se lo devolví de otra forma'

const cardRefund = { available: true, last4: '1234', refunds: [] }
const contesta = (cardRefundStatus = 'RECORDED', extra = {}) => ({
  data: {
    success: true,
    data: { status: cardRefundStatus, cardRefundStatus, cardRefundId: 'cr1', refundId: null, replay: false, ...extra },
  },
})
const rechaza = (status: number, code: string, message: string, details?: unknown) =>
  Object.assign(new Error(String(status)), { response: { status, data: { success: false, code, message, details } } })
const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const cuerpo = (n: number) => post.mock.calls[n][1] as Record<string, any>
const ruta = (n: number) => post.mock.calls[n][0] as string

function montar(props: Partial<Props> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const onOpenChange = vi.fn()
  const onRefunded = vi.fn()
  const hoja = (otras: Partial<Props> = {}) => (
    <QueryClientProvider client={client}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={5000}
        methodLabel="Tarjeta de crédito"
        caso="STRIPE"
        cardRefund={cardRefund}
        reembolsosVistos={[]}
        open
        onOpenChange={onOpenChange}
        onRefunded={onRefunded}
        {...props}
        {...otras}
      />
    </QueryClientProvider>
  )
  const vista = render(hoja())
  return {
    user: userEvent.setup(),
    pintar: (otras: Partial<Props>) => vista.rerender(hoja(otras)),
    onOpenChange,
    onRefunded,
    desmontar: vista.unmount,
  }
}
type User = ReturnType<typeof userEvent.setup>

async function llenar(user: User, monto = '1,200') {
  const campo = screen.getByRole('textbox')
  await user.clear(campo)
  await user.type(campo, monto)
  await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
}
const tocar = (user: User, name: string | RegExp) => user.click(screen.getByRole('button', { name }))

const conProductos: Partial<Props> = {
  orderItems: [{ id: 'i1', productId: 'prod1', productName: 'Playera', quantity: 1, unitPrice: 1200, total: 1200, trackInventory: true }],
  remainingSaleAmount: 1200,
}
async function hastaConfirmarProductos(user: User) {
  await user.click(screen.getByText('Playera'))
  const pasos = screen.getAllByRole('button', { name: 'Reembolsar productos' })
  await user.click(pasos[pasos.length - 1])
  await tocar(user, 'Reabastecer existencias')
}

/** No manda pagar: puede que ya se lo hayan devuelto de otra forma. */
const YA_NO_A_ESA_TARJETA =
  'Stripe no pudo completar un reembolso anterior de este pago y no deja mandar otro a esa tarjeta. Revisa en el pago si ya se lo devolvieron de otra forma: aquí sólo se anota.'

describe('IssueRefundSheet — «A su tarjeta» o «Sólo anotarlo»', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'es',
      resources: { es: { payment: paymentEs }, en: { payment: paymentEn } },
      interpolation: { escapeValue: false },
    })
  })
  afterAll(async () => {
    await i18next.changeLanguage('es')
  })
  beforeEach(async () => {
    await i18next.changeLanguage('es')
    olvidarDudas()
    post.mockReset().mockResolvedValue(contesta())
    toast.mockReset()
  })

  describe('qué se ve y qué se manda', () => {
    it('🔴 por importe: «A su tarjeta •••• 1234» viene elegida, sin el aviso de «sólo se anota», y manda el dinero', async () => {
      const { user, onRefunded } = montar({ reembolsosVistos: ['r1', 'r2'] })
      expect(screen.getByRole('radio', { name: TARJETA })).toBeChecked()
      expect(screen.getByText('Le llega en 5 a 10 días hábiles, según su banco')).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: ANOTAR })).not.toBeChecked()
      expect(screen.queryByRole('note')).not.toBeInTheDocument()

      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')

      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reembolsado a la tarjeta' })))
      expect(ruta(0)).toBe(A_LA_TARJETA)
      expect(cuerpo(0)).toEqual({
        amount: 120000,
        reason: 'OTHER',
        idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/),
        devolucionesVistas: ['r1', 'r2'],
      })
      expect(onRefunded).toHaveBeenCalled()
    })

    it('🔴 «Sólo anotarlo»: sale el aviso de D2, el botón dice «Anotar reembolso de…» y va a la ruta de siempre, con lo que se veía', async () => {
      const { user } = montar({ reembolsosVistos: ['r1'] })
      await user.click(screen.getByRole('radio', { name: ANOTAR }))
      expect(screen.getByRole('note')).toHaveTextContent('Aquí sólo se anota el reembolso: a tu cliente no le llega dinero.')
      expect(screen.getByText('Se cobró con')).toBeInTheDocument()

      await llenar(user)
      await tocar(user, 'Anotar reembolso de $1,200.00')

      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso anotado' }))
      expect(ruta(0)).toBe(SOLO_ANOTAR)
      expect(cuerpo(0)).toMatchObject({ amount: 120000, devolucionesVistas: ['r1'] })
    })

    it('🔴 por productos: las mismas dos opciones en el último paso, con sus renglones y su reposición', async () => {
      const { user } = montar(conProductos)
      expect(screen.queryByRole('note')).not.toBeInTheDocument()
      await hastaConfirmarProductos(user)
      expect(screen.getByRole('radio', { name: TARJETA })).toBeChecked()
      await user.selectOptions(screen.getByRole('combobox'), 'RETURNED_GOODS')
      await tocar(user, 'Reembolsar $1,200.00')

      await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
      expect(ruta(0)).toBe(A_LA_TARJETA)
      expect(cuerpo(0)).toMatchObject({
        reason: 'RETURNED_GOODS',
        items: [{ orderItemId: 'i1', quantity: 1 }],
        restockItemIds: ['i1'],
        devolucionesVistas: [],
      })
    })

    it('sin los 4 dígitos dice «A su tarjeta»; en inglés también se entiende', async () => {
      montar({ cardRefund: { ...cardRefund, last4: null } })
      expect(screen.getByRole('radio', { name: /^A su tarjeta Le llega/ })).toBeChecked()
    })

    it('en inglés', async () => {
      await i18next.changeLanguage('en')
      montar()
      expect(screen.getByRole('radio', { name: /^To their card •••• 1234/ })).toBeChecked()
      expect(screen.getByRole('radio', { name: 'Just record it: I already refunded them another way' })).toBeInTheDocument()
    })

    it.each([
      ['un SERVIDOR que todavía no manda `cardRefund`', undefined, undefined],
      ['un cobro que no puede ir a la tarjeta', { ...cardRefund, available: false }, ['r1']],
    ])('🔴 %s: la ventana queda como estaba', async (_caso, sin, vistas) => {
      const { user } = montar({ cardRefund: sin, reembolsosVistos: ['r1'] })
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
      expect(screen.getByRole('note')).toBeInTheDocument()
      await llenar(user)
      await tocar(user, 'Anotar reembolso de $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
      expect(ruta(0)).toBe(SOLO_ANOTAR)
      expect(cuerpo(0).devolucionesVistas).toEqual(vistas)
    })
  })

  describe('en qué quedó', () => {
    it.each(['PENDING', 'SENDING', 'SUCCEEDED'])('🔴 %s no dice que ya se reembolsó: «Reembolso en camino»', async estado => {
      post.mockResolvedValue(contesta(estado))
      const { user, onRefunded } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reembolso en camino' })))
      expect(onRefunded).toHaveBeenCalled()
    })

    it('🔴 el banco lo rechazó en el momento: lo dice, la ventana sigue llena y el siguiente intento lleva llave nueva', async () => {
      post.mockResolvedValueOnce(contesta('FAILED'))
      const { user, onRefunded } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se hizo el reembolso', variant: 'destructive' })),
      )
      expect(onRefunded).not.toHaveBeenCalled()
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
    })

    it('si la persona lo mandó una vez y el panel lo repitió solo (corte de red), no le habla de «otro»', async () => {
      post.mockResolvedValue(contesta('RECORDED', { replay: true }))
      const { user } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Le llega en 5 a 10 días hábiles, según su banco' })),
      )
    })

    it('🔴 la repetición de uno que ya se había hecho lo dice: no se mandó otro', async () => {
      post.mockRejectedValueOnce(sinRespuesta()).mockResolvedValue(contesta('RECORDED', { replay: true }))
      const { user } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Reembolsado a la tarjeta',
            description: 'Ese reembolso ya se había mandado; no se mandó otro.',
          }),
        ),
      )
    })
  })

  describe('nunca dos reembolsos', () => {
    it('🔴 lo que se veía se congela al abrir: si el detalle se relee con la ventana abierta, se manda lo de antes', async () => {
      const { user, pintar } = montar({ reembolsosVistos: ['r1'] })
      await llenar(user)
      pintar({ reembolsosVistos: ['r1', 'r2'] })
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
      expect(cuerpo(0).devolucionesVistas).toEqual(['r1'])
    })

    it('al volver a abrirla se congela lo de ahora, con llave nueva', async () => {
      const { user, pintar } = montar({ reembolsosVistos: ['r1'] })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      pintar({ open: false })
      pintar({ reembolsosVistos: ['r1', 'r2'] })
      await llenar(user, '50')
      await tocar(user, 'Reembolsar $50.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1).devolucionesVistas).toEqual(['r1', 'r2'])
      expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
    })

    it('🔴 doble toque: un solo envío', async () => {
      post.mockImplementation(() => new Promise(() => {}))
      const { user } = montar()
      await llenar(user)
      const boton = screen.getByRole('button', { name: 'Reembolsar $1,200.00' })
      act(() => {
        boton.click()
        boton.click()
      })
      await waitFor(() => expect(post).toHaveBeenCalled())
      expect(post).toHaveBeenCalledTimes(1)
    })

    it('🔴 respuesta perdida y otra vez en la misma ventana: la misma llave y la misma lista', async () => {
      post.mockRejectedValueOnce(sinRespuesta())
      const { user, pintar } = montar({ reembolsosVistos: ['r1'] })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reembolso sin confirmar' })))
      pintar({ reembolsosVistos: ['r1', 'r2'] }) // el detalle se releyó y ya lo trae
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toEqual(cuerpo(0))
    })

    it('🔴 respuesta perdida y el reembolso ya aparece en el pago: no invita a mandarlo otra vez con el botón apagado', async () => {
      post.mockRejectedValueOnce(sinRespuesta())
      const { user, pintar } = montar({ maxRefundable: 1200 })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      expect(await screen.findByRole('status')).toHaveTextContent('Todavía no sabemos si quedó')
      pintar({ maxRefundable: 0, reembolsosVistos: ['r1'] })
      expect(screen.getByRole('status')).toHaveTextContent('Ya aparece un reembolso nuevo en este pago')
      expect(screen.getByRole('status')).not.toHaveTextContent('Si lo mandas otra vez')
    })

    it('🔴 respuesta perdida, cerrar y reabrir (también el detalle): la misma llave y la misma lista, y lo dice', async () => {
      post.mockRejectedValueOnce(sinRespuesta())
      const primera = montar({ reembolsosVistos: ['r1'] })
      await llenar(primera.user)
      await tocar(primera.user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      primera.desmontar()

      const { user } = montar({ reembolsosVistos: ['r1', 'r2'] })
      expect(screen.getByText(/Ya aparece un reembolso nuevo en este pago: puede ser el que mandaste desde aquí/)).toBeInTheDocument()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toEqual(cuerpo(0))
    })

    it('🔴 cerrada mientras decía «Procesando...»: al reabrir sigue siendo el mismo envío', async () => {
      post.mockImplementationOnce(() => new Promise(() => {}))
      const primera = montar()
      await llenar(primera.user)
      await tocar(primera.user, 'Reembolsar $1,200.00')
      primera.desmontar()
      const { user } = montar({ reembolsosVistos: ['r2'] })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toEqual(cuerpo(0))
    })

    it('mientras dice «Procesando...» no se puede cambiar nada, pero la ✕ sigue cerrando (hz:3558a552:D2)', async () => {
      post.mockImplementationOnce(() => new Promise(() => {}))
      const { user, onOpenChange } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      expect(screen.getByRole('radio', { name: ANOTAR, hidden: true }).closest('[inert]')).not.toBeNull()
      const equis = document.querySelector<HTMLButtonElement>('button[data-cierra-ventana].h-9')!
      expect(equis.closest('[inert]')).toBeNull()
      await user.click(equis)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('🔴 cambiar a «Sólo anotarlo» tras perder la respuesta: lleva la lista de antes, y el rechazo cierra la ventana para revisar', async () => {
      post
        .mockRejectedValueOnce(sinRespuesta())
        .mockRejectedValueOnce(rechaza(409, 'CARD_REFUND_IN_PROGRESS', 'Ya hay un reembolso de $1,200.00 en camino a su tarjeta.'))
      const { user, pintar, onOpenChange } = montar({ reembolsosVistos: [] })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      pintar({ reembolsosVistos: ['r9'] })
      await user.click(screen.getByRole('radio', { name: ANOTAR }))
      await tocar(user, 'Anotar reembolso de $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenLastCalledWith(
          expect.objectContaining({ description: 'Ya hay un reembolso de $1,200.00 en camino a su tarjeta.', variant: 'destructive' }),
        ),
      )
      expect(ruta(1)).toBe(SOLO_ANOTAR)
      expect(cuerpo(1).devolucionesVistas).toEqual([])
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('🔴 la lista cambió (409): no se reenvía solo; se cierra para revisar y al reabrir va con lo de ahora y llave nueva', async () => {
      post.mockRejectedValueOnce(rechaza(409, 'PACK_NEW_REFUND', 'Mientras capturabas se registró otra devolución: revísala.'))
      const { user, pintar, onOpenChange } = montar({ reembolsosVistos: [] })
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
      expect(post).toHaveBeenCalledTimes(1)
      pintar({ open: false })
      pintar({ reembolsosVistos: ['r1'] })
      await llenar(user, '50')
      await tocar(user, 'Reembolsar $50.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1).devolucionesVistas).toEqual(['r1'])
      expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
    })

    it('🔴 un rechazo después de una respuesta perdida no la olvida: al reabrir sigue la misma llave', async () => {
      post
        .mockRejectedValueOnce(sinRespuesta())
        .mockRejectedValueOnce(rechaza(503, 'STRIPE_UNAVAILABLE', 'Stripe no contestó. No se movió dinero.'))
      const { user, pintar } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledTimes(2))
      pintar({ open: false })
      pintar({})
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(post).toHaveBeenCalledTimes(3))
      expect(cuerpo(2).idempotencyKey).toBe(cuerpo(0).idempotencyKey)
    })
  })

  describe('lo que contesta el SERVIDOR', () => {
    it.each([
      ['EXTERNAL_REFUND_DETECTED', 'Ya reembolsaste $1,200.00 desde tu Stripe. Sólo falta anotarlo.'],
      ['CHARGED_WITH_OTHER_STRIPE_ACCOUNT', 'Se cobró con otra cuenta de Stripe: devuélvelo allá y aquí sólo anótalo.'],
      ['NOT_REFUNDABLE_TO_CARD', 'Este cobro no se puede devolver a la tarjeta.'],
    ])('🔴 %s: se queda en la ventana y pasa a «Sólo anotarlo» sin volver a escribir', async (code, texto) => {
      post.mockRejectedValueOnce(rechaza(409, code, texto)).mockResolvedValueOnce({ data: { success: true } })
      const { user, onOpenChange } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      expect(await screen.findByRole('alert')).toHaveTextContent(texto)
      expect(onOpenChange).not.toHaveBeenCalled()

      await tocar(user, 'Sólo anotarlo')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByRole('radio', { name: ANOTAR })).toBeChecked()
      await tocar(user, 'Anotar reembolso de $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso anotado' }))
      expect(ruta(1)).toBe(SOLO_ANOTAR)
      expect(cuerpo(1)).toMatchObject({ amount: 120000, reason: 'OTHER' })
    })

    // Devolvió $400 en su Stripe y la ventana tenía $1,200: anotar los $1,200 le quitaría de más a sus reportes.
    describe.each([
      ['el botón', (u: User) => tocar(u, 'Anotar $400.00')],
      ['la opción de arriba', (u: User) => u.click(screen.getByRole('radio', { name: ANOTAR }))],
    ])('🔴 ya devolvió una parte en su Stripe, con %s', (_, pasar) => {
      const faltan400 = () =>
        rechaza(409, 'EXTERNAL_REFUND_DETECTED', 'Ya reembolsaste $400.00 desde tu Stripe. Sólo falta anotarlo.', { sinAnotarCents: 40000 })

      it('por importe: anota sólo lo que falta', async () => {
        post.mockRejectedValueOnce(faltan400()).mockResolvedValueOnce({ data: { success: true } })
        const { user } = montar()
        await llenar(user)
        await tocar(user, 'Reembolsar $1,200.00')
        await screen.findByRole('alert')
        await pasar(user)
        await tocar(user, 'Anotar reembolso de $400.00')
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
        expect(ruta(1)).toBe(SOLO_ANOTAR)
        expect(cuerpo(1)).toMatchObject({ amount: 40000, reason: 'OTHER' })
      })

      it('por productos: pasa a importe, no anota la playera completa', async () => {
        post.mockRejectedValueOnce(faltan400()).mockResolvedValueOnce({ data: { success: true } })
        const { user } = montar(conProductos)
        await hastaConfirmarProductos(user)
        await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
        await tocar(user, 'Reembolsar $1,200.00')
        await screen.findByRole('alert')
        await pasar(user)
        await tocar(user, 'Anotar reembolso de $400.00')
        await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
        expect(cuerpo(1)).toMatchObject({ amount: 40000, reason: 'OTHER' })
        expect(cuerpo(1)).not.toHaveProperty('items')
      })
    })

    it('🔴 si la respuesta llega con el detalle ya cerrado, sale en un aviso', async () => {
      let rechazar: (e: unknown) => void = () => {}
      post.mockImplementationOnce(() => new Promise((_, r) => (rechazar = r)))
      const { user, desmontar } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      desmontar()
      rechazar(rechaza(409, 'EXTERNAL_REFUND_DETECTED', 'Ya reembolsaste $1,200.00 desde tu Stripe.'))
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Ya reembolsaste $1,200.00 desde tu Stripe.' })),
      )
    })

    it('🔴 Stripe no contestó (503): dice que no se movió dinero, no «sin confirmar»', async () => {
      post.mockRejectedValueOnce(rechaza(503, 'STRIPE_UNAVAILABLE', 'Stripe no contestó. No se movió dinero.'))
      const { user, onOpenChange } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'No se pudo emitir el reembolso', description: 'Stripe no contestó. No se movió dinero.' }),
        ),
      )
      expect(onOpenChange).not.toHaveBeenCalled()
      expect(screen.queryByText(/Todavía no sabemos/)).not.toBeInTheDocument()
    })

    it('🔴 el banco acaba de regresar otro y no se ha cerrado: lo dice y cierra la ventana para decir primero cómo se lo devolvió', async () => {
      const texto = 'El banco regresó un reembolso de $500.00 de este cobro. Registra primero, en el pago, cómo se lo vas a devolver.'
      post.mockRejectedValueOnce(rechaza(409, 'CARD_REFUND_REVERSAL_OPEN', texto))
      const { user, onOpenChange } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: texto, variant: 'destructive' })))
      expect(onOpenChange).toHaveBeenCalledWith(false)
      expect(post).toHaveBeenCalledTimes(1)
    })

    it('🔴 con uno regresado sin cerrar sólo se puede anotar, y dice por qué', async () => {
      const reversal = {
        failureReason: null,
        detectedAt: '2026-12-25T18:00:00Z',
        resolvedMethod: null,
        resolvedAt: null,
        resolvedNote: null,
      }
      const { user } = montar({
        cardRefund: { ...cardRefund, available: false, refunds: [{ id: 'cr1', status: 'REVERSED', amount: '500.00', reversal } as never] },
      })
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
      expect(screen.getByRole('note')).toHaveTextContent('El banco regresó un reembolso de este pago. Registra primero cómo se lo vas a devolver')
      expect(screen.getByRole('note')).not.toHaveTextContent('podrás reembolsar a su tarjeta')
      await llenar(user)
      await tocar(user, 'Anotar reembolso de $1,200.00')
      expect(ruta(0)).toBe(SOLO_ANOTAR)
    })

    it('🔴 el banco regresa otro mientras la ventana está abierta: no se cambia sola a «Anotar» con el mismo botón', async () => {
      const { user, pintar } = montar()
      await llenar(user)
      const conRebote = { ...cardRefund, available: false, refunds: [{ id: 'cr1', status: 'REVERSED', amount: '500.00' } as never] }
      pintar({ cardRefund: conRebote })
      expect(screen.getByRole('button', { name: 'Reembolsar $1,200.00' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: /^Anotar/ })).not.toBeInTheDocument()
      // Al volver a abrirla, ya dice lo de ahora.
      pintar({ open: false, cardRefund: conRebote })
      pintar({ cardRefund: conRebote })
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    })

    it('🔴 con uno que Stripe no pudo completar tampoco se ofrece la tarjeta', () => {
      montar({ cardRefund: { ...cardRefund, available: false, refunds: [{ id: 'cr1', status: 'FAILED', amount: '500.00' } as never] } })
      expect(screen.getByRole('note')).toHaveTextContent(YA_NO_A_ESA_TARJETA)
    })

    it('🔴 con uno regresado y ya cerrado tampoco se ofrece la tarjeta (Stripe no la deja), y dice por qué', () => {
      montar({ cardRefund: { ...cardRefund, available: false, refunds: [{ id: 'cr1', status: 'RESOLVED', amount: '500.00' } as never] } })
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
      expect(screen.getByRole('note')).toHaveTextContent(YA_NO_A_ESA_TARJETA)
    })

    it('🔴 la llave ya era de otro con otros datos: no dice que «sí entró», manda a ver en qué quedó', async () => {
      post.mockRejectedValueOnce(rechaza(409, 'IDEMPOTENCY_KEY_REUSED', 'Esa llave ya se usó con otros datos.'))
      const { user } = montar()
      await llenar(user)
      await tocar(user, 'Reembolsar $1,200.00')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'Ya se había mandado otro reembolso', description: expect.stringContaining('en qué quedó') }),
        ),
      )
    })

    it('🔴 aunque la cuenta tenga otros cobros, desde la liga no se reparte: va a la tarjeta, sin preguntar de cuáles sale', async () => {
      post.mockResolvedValue(contesta())
      const { user } = montar({ ...conProductos, repartible: 'siempre' })
      await hastaConfirmarProductos(user)
      expect(screen.getByRole('radio', { name: TARJETA })).toBeChecked()
      await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
      await tocar(user, 'Reembolsar $1,200.00')
      expect(post).toHaveBeenCalledTimes(1)
      expect(ruta(0)).toBe(A_LA_TARJETA)
      expect(cuerpo(0)).not.toHaveProperty('parts')
    })

    it('en inglés, los errores de tarjeta salen en inglés', async () => {
      await i18next.changeLanguage('en')
      post.mockRejectedValueOnce(rechaza(409, 'EXTERNAL_REFUND_DETECTED', 'Ya reembolsaste $1,200.00 desde tu Stripe.'))
      const { user } = montar()
      await llenar(user)
      await tocar(user, 'Refund $1,200.00')
      expect(await screen.findByRole('alert')).toHaveTextContent(/already refunded.*from your Stripe/i)
    })
  })
})
