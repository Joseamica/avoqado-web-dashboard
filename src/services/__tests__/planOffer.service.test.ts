import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: {}, publicApi: { get } }))

import { planOfferService } from '../planOffer.service'

const precio = { netCents: 100, grossCents: 116 }
const plan = (over: Record<string, unknown> = {}) => ({
  displayName: 'Pro',
  onSale: true,
  requiresCard: true,
  trialDays: 5,
  monthly: precio,
  annual: precio,
  ...over,
})
const cuerpo = (data: Record<string, unknown> = {}, success: unknown = true) => ({
  success,
  data: { offerVersion: 2, FREE: { displayName: 'Gratis' }, PRO: plan(), PREMIUM: plan({ displayName: 'Premium' }), ...data },
})

describe('planOfferService.get valida el 200', () => {
  beforeEach(() => get.mockReset())

  it('un cuerpo válido pasa', async () => {
    get.mockResolvedValue({ data: cuerpo() })
    await expect(planOfferService.get()).resolves.toMatchObject({ offerVersion: 2 })
  })

  it('v1 (offerVersion null) acepta nombres vacíos', async () => {
    get.mockResolvedValue({ data: cuerpo({ offerVersion: null, PRO: plan({ displayName: '' }) }) })
    await expect(planOfferService.get()).resolves.toBeTruthy()
  })

  it.each([
    ['success distinto de true', cuerpo({}, 'ok')],
    ['netCents null', cuerpo({ PRO: plan({ monthly: { netCents: null, grossCents: 116 } }) })],
    ['monto negativo', cuerpo({ PRO: plan({ annual: { netCents: -5, grossCents: 116 } }) })],
    ['monto cero', cuerpo({ PREMIUM: plan({ monthly: { netCents: 100, grossCents: 0 } }) })],
    ['monto con decimales', cuerpo({ PRO: plan({ monthly: { netCents: 10.5, grossCents: 116 } }) })],
    ['onSale no booleano', cuerpo({ PRO: plan({ onSale: 'yes' }) })],
    ['trialDays negativo', cuerpo({ PRO: plan({ trialDays: -1 }) })],
    ['offerVersion de texto', cuerpo({ offerVersion: '2' })],
    ['FREE sin nombre', cuerpo({ FREE: {} })],
    ['v2 con nombre vacío', cuerpo({ PRO: plan({ displayName: '  ' }) })],
  ])('%s: lanza', async (_n, body) => {
    get.mockResolvedValue({ data: body })
    await expect(planOfferService.get()).rejects.toThrow()
  })
})

// Planes libres (B2-D1): con una v2 vigente, el SERVIDOR agrega `planes` (`planesPublicos.ts`): los que se venden, ordenados por rango,
// más el oculto de la liga de quien abre la página.
const planLibre = (over: Record<string, unknown> = {}) => ({
  id: 'BASICO_2',
  displayName: 'Básico',
  rango: 1,
  features: ['CFDI'],
  usuarios: 3,
  monthly: { netCents: 49900, grossCents: 57884 },
  annual: { netCents: 499000, grossCents: 578840 },
  requiresCard: true,
  trialDays: null,
  ...over,
})
const gratis = planLibre({
  id: 'FREE',
  displayName: 'Gratis',
  rango: 0,
  features: [],
  usuarios: 2,
  monthly: null,
  annual: null,
  requiresCard: false,
  trialDays: null,
})

describe('planes libres: la lista de planes y la liga', () => {
  beforeEach(() => get.mockReset())

  it('con liga, la pide al SERVIDOR como `?liga=`; sin liga, como hoy', async () => {
    get.mockResolvedValue({ data: cuerpo() })
    await planOfferService.get('tok_abc')
    expect(get).toHaveBeenLastCalledWith('/api/v1/public/plan-offer', { params: { liga: 'tok_abc' } })
    await planOfferService.get()
    expect(get).toHaveBeenLastCalledWith('/api/v1/public/plan-offer')
  })

  it('conserva `planes` como vienen (Gratis sin precios incluido)', async () => {
    const planes = [
      gratis,
      planLibre(),
      planLibre({ id: 'PRO', displayName: 'Pro', rango: 2, usuarios: null, trialDays: 30, requiresCard: false }),
    ]
    get.mockResolvedValue({ data: cuerpo({ planes }) })
    await expect(planOfferService.get()).resolves.toMatchObject({ planes })
  })

  it.each([
    ['un precio en cero', planLibre({ monthly: { netCents: 49900, grossCents: 0 } })],
    ['funciones que no son lista', planLibre({ features: 'CFDI' })],
    ['un plan de pago con un solo precio', planLibre({ annual: null })],
    ['un id que no es de plan', planLibre({ id: 'básico' })],
    ['usuarios en cero', planLibre({ usuarios: 0 })],
    // Codex D1 código r1 #5: el SERVIDOR nunca manda un plan de pago sin precios; leerlo diría «fuera de venta» por un dato roto.
    ['un plan de pago sin ningún precio', planLibre({ monthly: null, annual: null })],
    ['Gratis con precio', { ...gratis, monthly: planLibre().monthly, annual: planLibre().annual }],
  ])('con un plan mal formado (%s) quita `planes` ENTERO y la oferta se lee como hoy', async (_n, malo) => {
    get.mockResolvedValue({ data: cuerpo({ planes: [gratis, malo] }) })
    const leida = await planOfferService.get()
    expect(leida).not.toHaveProperty('planes')
    expect(leida).toMatchObject({ offerVersion: 2, PRO: { displayName: 'Pro' } })
  })

  it('sin `planes` (v1 o interruptor apagado) la respuesta no gana la llave', async () => {
    get.mockResolvedValue({ data: cuerpo() })
    await expect(planOfferService.get()).resolves.not.toHaveProperty('planes')
  })
})
