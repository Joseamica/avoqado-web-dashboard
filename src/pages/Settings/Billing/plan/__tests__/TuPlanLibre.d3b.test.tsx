// Planes libres D3b (T6): cada botón de dinero de «Tu plan» pide la ventana correcta con lo que mandó el SERVIDOR (B2-S2): el plan de
// la tarjeta, la obligación y su revisión, el apunte, la vía de «Paga 12 meses». Sin el dato que necesita, el botón no se pinta.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { PlanState } from '@/services/features.service'
import { NO_ORIGIN } from '../planActions'
import { TuPlanLibre } from '../TuPlanLibre'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, params: Record<string, unknown> = {}) =>
        String(lookup(key) ?? params.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name])),
    }),
  }
})
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

const OB = {
  tipo: 'APUNTE' as const,
  id: 'ap1',
  revision: 7,
  planId: 'BASICO_2',
  planName: 'Básico',
  intervalo: 'MONTHLY' as const,
  importeCents: 57884,
  estado: 'AL_DIA' as const,
  seCobraEl: '2027-01-15T06:00:00.000Z',
  hasta: '2027-01-15T06:00:00.000Z',
}
const COBRO = {
  estado: 'PENDIENTE',
  planName: 'Básico',
  intervalo: 'MONTHLY',
  marca: 'visa',
  ultimos4: '4242',
  seCobraEl: '2027-01-15T06:00:00.000Z',
  importeCents: 57884,
  apunteId: 'ap1',
  revision: 7,
}
const base = (over: Partial<PlanState>): PlanState =>
  ({
    state: 'active',
    planTier: 'BASICO_2',
    planId: 'BASICO_2',
    planName: 'Básico',
    modoDelPlan: 'LIBRES',
    obligacion: OB,
    cobroAlVencer: COBRO,
    planDeLaTarjeta: { planId: 'BASICO_2', planName: 'Básico' },
    pagaDoce: null,
    subeA: null,
    ...over,
  }) as unknown as PlanState

const PLANES = { PRO: { price: 999, includedFeatureCodes: [] } }

function pinta(plan: PlanState, can: (permiso: string) => boolean = () => true, planesDeLaOferta: Record<string, unknown> = PLANES) {
  const onAccion = vi.fn()
  // La ruta real de la página (venueRoutes: settings/billing/{subscriptions/(index), payment-methods}), para seguir las ligas.
  render(
    <MemoryRouter initialEntries={['/venues/demo/settings/billing/subscriptions']}>
      <Routes>
        <Route path="venues/:slug/settings/billing">
          <Route path="subscriptions">
            <Route
              index
              element={
                <TuPlanLibre
                  plan={plan}
                  grid={{ entries: [], planesDeLaOferta } as never}
                  escalera={[
                    { id: 'FREE', nombre: 'Inicial', rango: 0 },
                    { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
                    { id: 'PRO', nombre: 'Pro', rango: 2 },
                  ]}
                  planesPublicos={[]}
                  can={can}
                  onAccion={onAccion}
                  canCard
                  busy={false}
                  onCancel={vi.fn()}
                  onReactivate={vi.fn()}
                  onUpdatePayment={vi.fn()}
                />
              }
            />
          </Route>
          <Route path="payment-methods" element={<p>pestaña Métodos de pago</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return onAccion
}

describe('TuPlanLibre · botones de D3b', () => {
  it('«Cambiar tarjeta» y «Quitar tarjeta» llevan el plan de la tarjeta, la obligación y su revisión', async () => {
    const onAccion = pinta(base({ botones: ['CAMBIAR_TARJETA', 'QUITAR_TARJETA'] }))
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar tarjeta' }))
    expect(onAccion).toHaveBeenLastCalledWith({ tipo: 'TARJETA', plan: { planId: 'BASICO_2', planName: 'Básico', intervalo: 'MONTHLY' } })
    await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
    expect(onAccion).toHaveBeenLastCalledWith({
      tipo: 'CAMBIO',
      cambio: {
        tipo: 'QUITAR',
        obligacionId: 'ap1',
        revision: 7,
        planName: 'Básico',
        ultimos4: '4242',
        sigueHasta: null,
        enLaGracia: false,
        pasaAGratis: true,
        gratis: 'Inicial',
      },
    })
  })

  const CON_SUSCRIPCION = { ...OB, tipo: 'SUSCRIPCION' as const, id: 'sub1' }

  it('con la suscripción al día, «Cambiar tarjeta» es una liga a «Métodos de pago», en el orden del SERVIDOR', async () => {
    const onAccion = pinta(base({ botones: ['HABLAR', 'QUITAR_TARJETA', 'CAMBIAR_TARJETA'], obligacion: CON_SUSCRIPCION }))
    const liga = screen.getByRole('link', { name: 'Cambiar tarjeta' })
    expect(liga).toHaveAttribute('data-tour', 'tu-plan-cambiar-tarjeta')
    const quitar = screen.getByRole('button', { name: 'Quitar tarjeta' })
    expect(quitar.compareDocumentPosition(liga) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(liga)
    expect(screen.getByText('pestaña Métodos de pago')).toBeInTheDocument()
    expect(onAccion).not.toHaveBeenCalled()
  })

  it('sin «Gestionar métodos de pago» no sale «Cambiar tarjeta»; «Quitar tarjeta» sí', () => {
    pinta(
      base({ botones: ['QUITAR_TARJETA', 'CAMBIAR_TARJETA'], obligacion: CON_SUSCRIPCION }),
      permiso => permiso !== 'billing:payment-methods:manage',
    )
    expect(screen.queryByRole('link', { name: 'Cambiar tarjeta' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cambiar tarjeta' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Quitar tarjeta' })).toBeInTheDocument()
  })

  it('«Quitar tarjeta» manda hasta cuándo llega lo pagado (`sigueHasta`), no el día del cobro', async () => {
    const onAccion = pinta(base({ botones: ['QUITAR_TARJETA'], obligacion: { ...OB, sigueHasta: '2027-01-10T06:00:00.000Z' } }))
    await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
    expect(onAccion.mock.lastCall?.[0].cambio.sigueHasta).toBe('2027-01-10T06:00:00.000Z')
  })

  // `planLocal` no siempre es un regalo encima: la prueba con la tarjeta guardada sigue llegando ahí los 3 días después de terminar.
  const FALLO = { estado: 'FALLO' as const, hasta: '2027-01-18T06:00:00.000Z' }
  it.each<[string, Partial<PlanState>, boolean]>([
    ['sin otro acceso', {}, true],
    [
      'con la prueba que terminó ese día',
      {
        obligacion: { ...OB, ...FALLO },
        planLocal: { tipo: 'PRUEBA', planId: 'BASICO_2', planName: 'Básico', hasta: OB.seCobraEl, finDeGracia: FALLO.hasta },
      },
      true,
    ],
    [
      'con un regalo que sigue después',
      {
        planLocal: {
          tipo: 'CORTESIA',
          planId: 'PREMIUM',
          planName: 'Premium',
          hasta: '2027-02-20T06:00:00.000Z',
          finDeGracia: '2027-02-23T06:00:00.000Z',
        },
      },
      false,
    ],
    ['con una cortesía de hoy', { origin: { ...NO_ORIGIN, kind: 'COMP', tier: 'PREMIUM' } }, false],
  ])('el cobro falló, %s: «Quitar tarjeta» dice si pasa a Gratis', async (_caso, over, pasaAGratis) => {
    const onAccion = pinta(base({ botones: ['QUITAR_TARJETA'], obligacion: { ...CON_SUSCRIPCION, ...FALLO }, ...over }))
    await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
    expect(onAccion.mock.lastCall?.[0].cambio).toMatchObject({ enLaGracia: true, pasaAGratis, gratis: 'Inicial' })
  })

  it.each([
    [57884, 'Tu suscripción: Básico, se cobra el 2027-01-15 · $578.84'],
    [null, 'Tu suscripción: Básico, se cobra el 2027-01-15'],
  ])('al día (importe %s) dice cuándo se cobra', (importeCents, renglon) => {
    pinta(base({ botones: [], obligacion: { ...OB, importeCents } }))
    expect(screen.getByText(renglon)).toBeInTheDocument()
  })

  it.each([
    ['MONTHLY', 57884, 'Tu suscripción: Básico, $578.84 al mes. Se renueva el 2027-01-15'],
    ['YEARLY', 578840, 'Tu suscripción: Básico, $5,788.40 al año. Se renueva el 2027-01-15'],
    ['MONTHLY', null, 'Tu suscripción: Básico, se cobra el 2027-01-15'],
    [null, 57884, 'Tu suscripción: Básico, se cobra el 2027-01-15'],
  ] as const)('suscripción al día (%s, %s) dice cuánto cuesta y cuándo se renueva', (intervalo, importeCents, renglon) => {
    pinta(base({ botones: [], obligacion: { ...CON_SUSCRIPCION, intervalo, importeCents } }))
    expect(screen.getByText(renglon)).toBeInTheDocument()
  })

  describe.each([OB, CON_SUSCRIPCION])('con el cobro de su $tipo sin hacer', obligacion => {
    it.each(['COBRANDO', 'FALLO', 'REVISAR'] as const)('en %s no promete fecha ni importe', estado => {
      pinta(base({ botones: [], obligacion: { ...obligacion, estado } }))
      expect(screen.getByText('Tu suscripción: Básico')).toBeInTheDocument()
      expect(screen.queryByText(/se cobra el|Se renueva el/)).toBeNull()
    })

    it.each(['FALLO', 'REVISAR'] as const)('en %s, «Pagar ahora» lleva lo que se debe y quitar dice que ya no se intenta', async estado => {
      const onAccion = pinta(base({ botones: ['PAGAR_AHORA', 'QUITAR_TARJETA'], obligacion: { ...obligacion, estado } }))
      await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
      expect(onAccion).toHaveBeenLastCalledWith({ tipo: 'PAGAR_AHORA', deuda: { planName: 'Básico' } })
      await userEvent.click(screen.getByRole('button', { name: 'Quitar tarjeta' }))
      expect(onAccion.mock.lastCall?.[0].cambio.enLaGracia).toBe(true)
    })
  })

  it('sin plan (Gratis) con su suscripción viva: el plan, lo que se cobrará y «Quitar tarjeta»', () => {
    pinta(base({ planId: 'FREE', planTier: 'GRATIS', planName: 'Inicial', botones: ['QUITAR_TARJETA'], obligacion: CON_SUSCRIPCION }))
    expect(screen.getByRole('heading', { name: 'Tu plan: Inicial' })).toBeInTheDocument()
    expect(screen.getByText('Tu suscripción: Básico, $578.84 al mes. Se renueva el 2027-01-15')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quitar tarjeta' })).toBeInTheDocument()
  })

  it('«Paga 12 meses» va por su vía: APUNTE con el apunte, COMPRA y PAGAR_HOY compran el anual, GUARDAR guarda la tarjeta anual', async () => {
    const apunte = pinta(
      base({ botones: ['PAGA_12_MESES'], pagaDoce: { via: 'APUNTE', planId: 'BASICO_2', planName: 'Básico', importeCents: 578840 } }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Paga 12 meses' }))
    expect(apunte).toHaveBeenLastCalledWith({
      tipo: 'CAMBIO',
      cambio: { tipo: 'ANUAL', apunteId: 'ap1', revision: 7, planName: 'Básico', importeCents: 578840, desde: '2027-01-15T06:00:00.000Z' },
    })
    for (const [via, tipo] of [
      ['COMPRA', 'COMPRAR'],
      ['PAGAR_HOY', 'COMPRAR'],
      ['GUARDAR', 'TARJETA'],
    ] as const) {
      document.body.innerHTML = ''
      const onAccion = pinta(
        base({ botones: ['PAGA_12_MESES'], pagaDoce: { via, planId: 'BASICO_2', planName: 'Básico', importeCents: null } }),
      )
      await userEvent.click(screen.getByRole('button', { name: 'Paga 12 meses' }))
      expect(onAccion).toHaveBeenLastCalledWith({ tipo, plan: { planId: 'BASICO_2', planName: 'Básico', intervalo: 'YEARLY' } })
    }
  })

  it('sin el dato que necesita no se pinta: «Quitar» sin obligación, «Paga 12 meses» APUNTE sin importe', () => {
    pinta(
      base({
        botones: ['QUITAR_TARJETA', 'PAGA_12_MESES'],
        obligacion: null,
        pagaDoce: { via: 'APUNTE', planId: 'BASICO_2', planName: 'Básico', importeCents: null },
      }),
    )
    expect(screen.queryByRole('button', { name: 'Quitar tarjeta' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Paga 12 meses' })).toBeNull()
  })

  // Su último cobro sigue abierto: el SERVIDOR no le vende otro plan, pero ella lo resuelve sola. Ni WhatsApp ni una compra que chocaría.
  it.each([
    [
      'no pasó',
      'FALLO',
      ['PAGAR_AHORA', 'HABLAR', 'QUITAR_TARJETA'],
      'Primero resuelve el cobro que no pasó: págalo con «Pagar ahora» o, si no quieres pagarlo, toca «Quitar tarjeta». Después eliges Pro aquí mismo.',
    ],
    [
      'no pasó y no puede quitar la tarjeta',
      'FALLO',
      ['PAGAR_AHORA', 'HABLAR'],
      'Primero resuelve el cobro que no pasó: págalo con «Pagar ahora». Después eliges Pro aquí mismo.',
    ],
    [
      'se está cobrando',
      'COBRANDO',
      ['HABLAR', 'QUITAR_TARJETA'],
      'Estamos cobrando tu plan; puede tardar cerca de una hora. Después eliges Pro aquí mismo.',
    ],
  ] as const)('su renovación %s: «Elegir» dice qué hacer, sin WhatsApp ni compra', async (_caso, estado, botones, title) => {
    toast.mockClear()
    const obligacion = { ...CON_SUSCRIPCION, estado }
    const onAccion = pinta(base({ botones: [...botones], puedeElegirOtroPlan: false, obligacion }))
    await userEvent.click(screen.getByRole('button', { name: 'Elegir' }))
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title }))
    expect(onAccion).not.toHaveBeenCalled()
  })

  // Su suscripción sigue viva con su último cobro devuelto: hoy no le da ningún plan, y hasta quitarla no se le vende otro.
  const CON_COBRO_PROGRAMADO = { botones: ['HABLAR', 'QUITAR_TARJETA'], puedeElegirOtroPlan: false, obligacion: CON_SUSCRIPCION }

  it('ya en Gratis con un cobro de su plan anterior: «Elegir» dice que primero lo quite, sin WhatsApp ni compra', async () => {
    toast.mockClear()
    const onAccion = pinta(base({ ...CON_COBRO_PROGRAMADO, planId: 'FREE', planTier: 'GRATIS', planName: 'Inicial' }))
    await userEvent.click(screen.getByRole('button', { name: 'Elegir' }))
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Primero toca «Quitar tarjeta»: todavía tienes un cobro programado de tu plan anterior. Después eliges Pro aquí mismo.',
      }),
    )
    expect(onAccion).not.toHaveBeenCalled()
  })

  it.each<[string, Partial<PlanState>]>([
    ['uno nuevo', {}],
    ['una cortesía de hoy', { planId: 'PREMIUM', planName: 'Premium', origin: { ...NO_ORIGIN, kind: 'COMP', tier: 'PREMIUM' } }],
    ['el Básico de antes', { planId: null, basicPlan: { active: true, name: 'Básico' } as PlanState['basicPlan'] }],
  ])('con un plan en uso (%s) y su tarjeta, «Elegir» sigue por «Hablar»: quitarla no destraba la compra', (_caso, over) => {
    pinta(base({ ...CON_COBRO_PROGRAMADO, ...over }))
    expect(screen.getByRole('link', { name: 'Elegir' })).toHaveAttribute('href', expect.stringContaining('wa.me'))
  })

  it('sin permiso para gestionar suscripciones, ningún botón de dinero', () => {
    pinta(base({ botones: ['PAGAR_AHORA', 'QUITAR_TARJETA', 'CAMBIAR_TARJETA'] }), () => false)
    // La comparación de planes no es un botón de dinero.
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Ver todo lo que incluye cada plan'])
  })

  // R3-2: debajo de una cortesía mayor sigue pagando Básico; el SERVIDOR no se lo vuelve a vender (`PLAN_YA_CONTRATADO`).
  const BASICO_Y_PRO = Object.fromEntries(
    ['BASICO_2', 'BASICO_2:YEARLY', 'PRO', 'PRO:YEARLY'].map(id => [id, { price: 499, includedFeatureCodes: [] }]),
  )
  const conCortesiaEncima = (obligacion: unknown) =>
    base({ planId: 'PREMIUM', planName: 'Premium', botones: [], puedeElegirOtroPlan: true, obligacion } as Partial<PlanState>)
  const columna = (id: string) => within(document.getElementById(`tu-plan-${id}`)!)

  it('en el plan que ya paga dice «Ya lo pagas» en vez de «Elegir», sólo en el intervalo que paga', async () => {
    pinta(conCortesiaEncima(CON_SUSCRIPCION), () => true, BASICO_Y_PRO)
    expect(columna('BASICO_2').getByText('Ya lo pagas')).toBeInTheDocument()
    expect(document.getElementById('tu-plan-PRO')).toHaveAttribute('tabindex', '-1') // «Ver Plan X» le pasa el foco
    expect(columna('BASICO_2').queryByRole('button', { name: 'Elegir' })).toBeNull()
    expect(columna('PRO').getByRole('button', { name: 'Elegir' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Anual' }))
    expect(columna('BASICO_2').getByRole('button', { name: 'Elegir' })).toBeInTheDocument()
    expect(columna('BASICO_2').queryByText('Ya lo pagas')).toBeNull()
  })

  it.each([
    ['su cobro rechazado', { ...CON_SUSCRIPCION, estado: 'FALLO' }],
    ['sólo su tarjeta guardada (todavía no paga nada)', OB],
  ])('con %s, «Elegir» sigue igual', (_caso, obligacion) => {
    pinta(conCortesiaEncima(obligacion), () => true, BASICO_Y_PRO)
    expect(columna('BASICO_2').getByRole('button', { name: 'Elegir' })).toBeInTheDocument()
    expect(screen.queryByText('Ya lo pagas')).toBeNull()
  })

  // R4-2: en Gratis con su suscripción viva (se le devolvió el cobro) no «ya lo paga»: la columna dice cómo recuperarlo.
  it('en Gratis con un cobro programado, el plan que perdió trae «Elegir», que pide primero quitar la tarjeta', async () => {
    toast.mockClear()
    const onAccion = pinta(
      base({ ...CON_COBRO_PROGRAMADO, planId: 'FREE', planTier: 'GRATIS', planName: 'Inicial' }),
      () => true,
      BASICO_Y_PRO,
    )
    expect(columna('PRO').getByRole('button', { name: 'Elegir' })).toBeInTheDocument()
    expect(screen.queryByText('Ya lo pagas')).toBeNull()
    await userEvent.click(columna('BASICO_2').getByRole('button', { name: 'Elegir' }))
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Primero toca «Quitar tarjeta»: todavía tienes un cobro programado de tu plan anterior. Después eliges Básico aquí mismo.',
      }),
    )
    expect(onAccion).not.toHaveBeenCalled()
  })
})
