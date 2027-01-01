/**
 * Planes libres B4 (hz:e5b93316:D6): la Bitácora dice el plan en español, también al abrir el renglón.
 *
 * En el ensayo, quien compraba su plan leía `HybridPurchase · cmx…` debajo del título y, al abrirlo, `planId PRO topeAntes 3`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createInstance } from 'i18next'
import type { ReactElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { CANCEL_REASONS } from '@/components/billing/CancelPlanDialog'
import billingEn from '@/locales/en/billing.json'
import en from '@/locales/en/organization.json'
import billingEs from '@/locales/es/billing.json'
import es from '@/locales/es/organization.json'

vi.mock('@/services/venueActivity.service', () => ({ getVenueActivityLog: vi.fn(), getVenueActivityLogActions: vi.fn() }))
vi.mock('@/services/organizationDashboard.service', () => ({ getOrgActivityLog: vi.fn(), getOrgActivityLogActions: vi.fn() }))
vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: vi.fn() }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('react-router-dom', () => ({ useParams: () => ({ orgId: 'org-1' }), useSearchParams: () => [new URLSearchParams(), () => {}] }))
const negocio = vi.hoisted(() => ({ id: 'v1', timezone: '' }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: negocio }) }))

import OrganizationActivityLog from '@/pages/Organization/OrganizationActivityLog'
import VenueActivityLog from '@/pages/Venue/VenueActivityLog'
import { getOrganizationVenues } from '@/services/organization.service'
import { getOrgActivityLog, getOrgActivityLogActions } from '@/services/organizationDashboard.service'
import { teamService } from '@/services/team.service'
import { getVenueActivityLog, getVenueActivityLogActions } from '@/services/venueActivity.service'

import { detailValueOf } from '../formatActivity'

// i18next de verdad: el `context` por entidad y el espacio `billing` se prueban como en el panel.
const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({
    lng: 'es',
    fallbackLng: false,
    interpolation: { escapeValue: false },
    resources: { es: { organization: es, billing: billingEs }, en: { organization: en, billing: billingEn } },
  })
})

/**
 * Entidad · acciones · claves de su `data` (también las de adentro). Salen de lo que escribe el SERVIDOR en
 * `src/services/{planesLibres,launchCampaigns,onboarding}` con negocio u organización (lo demás no sale en ninguna bitácora; el modo
 * demo del alta es LEGACY), más las clásicas del plan que salieron en el ensayo.
 */
const DEL_PLAN: [entidad: string, acciones: string, claves: string][] = [
  [
    'HybridPurchase',
    `HYBRID_PURCHASE_ACCEPTED HYBRID_PURCHASE_CANCELLED HYBRID_PURCHASE_EXPIRED HYBRID_PAYMENT_READY HYBRID_ACCESS_DELIVERED
     HYBRID_ACCESS_ENDED HYBRID_PAYMENT_REVERSED HYBRID_CONTRACT_ENDED_UNDER_CLOSED_PURCHASE TARJETA_DEL_PLAN_HEREDADA PLAN_V2_ENTREGADO
     PLAN_PAGAR_AHORA PLAN_PASO_A_GRATIS_CON_FUNCIONES`,
    `plan funciones quoteHash credit dueNow publicationIds providerClosed sinNadaEnStripe devuelta unknownStaffId subscriptionId invoiceId featureCodes
     fundedAmount contratoId contractIds reason fin disputed refunded transferredFundingLost contratos estadoDeLaCompra
     stripePaymentMethodId last4 stripeSubscriptionId deLaSuscripcion planId origenesTerminados pruebasTerminadas apuntesReemplazados
     apunteHecho revisionDeTarjeta topeAntes topeDespues recortados camino origen apunteId importeCents`,
  ],
  [
    'HybridContract',
    `HYBRID_RENEWAL_CANCELLED HYBRID_RENEWAL_RESUMED HYBRID_SELECTION_SCHEDULED HYBRID_SELECTION_WITHDRAWN HYBRID_PLAN_FEATURE_ADDED
     TARJETA_DEL_PLAN_SUSCRIPCION_CANCELADA`,
    `cancelAt desde reason comment voidedInvoiceId unknownStaffId featureCodes effectiveAt featureCode planTier selection grants purchaseId subscriptionId`,
  ],
  [
    'CobroAlVencer',
    `COBRO_AL_VENCER_COBRANDO COBRO_AL_VENCER_VENCIDO COBRO_AL_VENCER_FALLO COBRO_AL_VENCER_REEMPLAZADO COBRO_AL_VENCER_REVISAR
     COBRO_AL_VENCER_PENDIENTE TARJETA_DEL_PLAN_GUARDADA TARJETA_DEL_PLAN_QUITADA TARJETA_DEL_PLAN_COMPRA_CERRADA
     TARJETA_DEL_PLAN_INTERVALO_CAMBIADO`,
    `motivo antes planQueTermina code purchaseId importeCents stripePaymentMethodId planId publicationId intervalo tarjeta
     revisionDeTarjeta reemplazaA camino contratoId estado de a`,
  ],
  [
    'ContratoLocal',
    `PLAN_LOCAL_CREADO PLAN_LOCAL_TERMINADO PLAN_LOCAL_FIN_MOVIDO PLAN_LOCAL_CORTESIA PLAN_LOCAL_PRUEBA_EXTENDIDA PLAN_LOCAL_FIN_CORREGIDO`,
    `tipo planId ofertaNumero featureCodes seatCap startsAt endsAt prorrogaDe cuando recortadas revocadas antes despues revision fuente
     tope hasta dias motivo terminado pedido`,
  ],
  [
    'IntentoDePago',
    `PLAN_AVISO_OFERTA_ELEGIDA PLAN_AVISO_LIGADO PLAN_AVISO_SEPARADO PLAN_AVISO_NO_LLEGO PLAN_PAGO_AVISADO PLAN_PAGO_MANUAL_CONFIRMADO
     PLAN_PAGO_MANUAL_EN_DEVOLUCION PLAN_TRANSFERENCIA_INSTRUIDA`,
    `planId motivo opcion importeCents ofertaNumero ligadoAId folio folioDestino ligadosDeAntes desdeIntentoId desdeFolio comprobantes
     revision comprobanteId montoCents sinInstruccion deposito id bancoEmisor fechaOperacion clave aplicadoCents motivoDiferencia
     cotizacion cambio cotizadaEn contrato startsAt endsAt tope antes despues apuntesReemplazados importeDelBanco recibidoCents avisoNuevo
     motivoDeLaDevolucion`,
  ],
  [
    'Venue',
    `PLAN_PASO_A_GRATIS TARJETA_DEL_PLAN_ABIERTA TARJETA_DEL_PLAN_QUITADA PLAN_COMP_ASSIGNED PLAN_TRIAL_EXTENDED PLAN_RENEWAL_PAUSED
     PLAN_RENEWAL_RESUMED STRIPE_CUSTOMER_RELEASED_DELETED VENUE_CREATED_FROM_ONBOARDING VENUE_ONBOARDING_DATA_APPLIED`,
    `contratos hibridos fin planId publicationId intervalo importeCents revisionDeTarjeta camino purchaseId contratoId tier days
     subscriptionId stripePaymentMethodId stripeSubscriptionIds unknownStaffId customerId venueSlug venueName onboardingType venueStatus
     fields previousName previousSlug newName newSlug`,
  ],
  [
    'VenueFeature',
    `PLAN_CANCEL_SCHEDULED PLAN_REACTIVATED PLAN_PAYMENT_GRACE_STARTED PLAN_RETENTION_DISCOUNT`,
    `subscriptionId cancelAtPeriodEnd reason comment historial invoiceId featureCode cortaElAcceso gracePeriodEndsAt coupon`,
  ],
  [
    'OnboardingProgress',
    `PLAN_ACTIVATED_ONBOARDING LAUNCH_CAMPAIGN_REDEEMED LAUNCH_CAMPAIGN_CLAIMED ONBOARDING_COMPLETED`,
    `tier interval firstChargeCents subscriptionId trialModality sinTarjeta code offerVersion redemptionId offerNotApplied reason
     organizationId campaignId source via reparado`,
  ],
  ['Organization', 'PLAN_TRIAL_ENDED_ONBOARDING', 'subscriptionId offerVersion via'],
  ['Staff', 'LANDING_EMAIL_VERIFIED_BY_CODE LANDING_DIRECT_ENTRY', ''],
]
const partir = (texto: string) => texto.split(/\s+/).filter(Boolean)

/** Los valores que se leen con nombre: cada lista es la del tipo o del código que la escribe en el SERVIDOR. */
const VALORES: Record<string, string> = {
  planId: 'FREE BASICO PRO PREMIUM ENTERPRISE',
  tier: 'FREE PRO PREMIUM ENTERPRISE',
  intervalo: 'MONTHLY YEARLY',
  tipo: 'PRUEBA PREPAGO CORTESIA PRORROGA',
  camino: 'APUNTE COMPRA CONTRATO CONTRATO_EN_GRACIA FACTURA NADA',
  origen: 'RENOVACION APUNTE',
  desde: 'STRIPE',
  fuente: 'LOCAL HIBRIDO CLASICO NINGUNO',
  via: 'cobro navegador aviso-stripe barrido plan-regalado prueba-local compra-del-alta',
  unknownStaffId: 'system',
  motivo: `OTRO_PLAN SUCURSAL_SUSPENDIDA TARJETA_NO_LIGADA COTIZACION ERROR_PERSISTENTE CORTE COMPRA_CANCELADA COMPRA_DEVUELTA
     COMPRA_SIN_ENTREGAR FUERA_DEL_PLAZO IMPORTE_DISTINTO SIN_COBRAR_EN_SU_VENTANA COBERTURA_ALARGADA RECHAZO_DEL_BANCO`,
  historial: 'RECURRENTE TRAS_PRUEBA NUEVO',
  featureCode: 'PLAN_PRO PLAN_PREMIUM',
  estadoDeLaCompra: 'CANCELLED EXPIRED',
  coupon: 'RETENTION_30_3M',
}

/** Los que sólo se nombran en su entidad: `NUEVO`, `CAMBIO` o `PENDIENTE` quieren decir otra cosa en otras acciones. */
const VALORES_DE_SU_ENTIDAD: [entidad: string, clave: string, valores: string][] = [
  ['VenueFeature', 'motivo', 'GRACIA_VENCIDA PRIMER_COBRO CUARTO_INTENTO'],
  ['IntentoDePago', 'motivo', 'NUEVO RENOVAR CAMBIO SIN_INSTRUCCION'],
  ['CobroAlVencer', 'antes', 'PENDIENTE COBRANDO REVISAR FALLO'],
  ['CobroAlVencer', 'estado', 'QUITADO'],
  ['CobroAlVencer', 'code', 'HYBRID_OFFER_INELIGIBLE ERROR'],
  ['HybridPurchase', 'reason', 'RENEWAL_CANCELLED'],
  ['OnboardingProgress', 'reason', 'RECOVERED_WITHOUT_COUPON'],
]

describe('cada acción del plan se lee completa', () => {
  it.each(['es', 'en'])('%s: ninguna entidad, acción ni clave se queda sin texto', lng => {
    const t = i18n.getFixedT(lng, 'organization')
    const sinTexto = DEL_PLAN.flatMap(([entidad, acciones, claves]) =>
      [`entities.${entidad}`, ...partir(acciones).map(a => `actions.${a}`), ...partir(claves).map(c => `detailKeys.${c}`)].filter(clave => {
        const llave = `activityLog.${clave}`
        const texto = t(llave, { context: entidad })
        return texto === llave || !texto.trim()
      }),
    )
    expect(sinTexto).toEqual([])
  })

  it.each(['es', 'en'])('%s: cada valor de las listas del SERVIDOR tiene nombre', lng => {
    const nombreDe = detailValueOf(i18n.getFixedT(lng, 'organization'))
    expect(Object.entries(VALORES).flatMap(([clave, valores]) => partir(valores).filter(v => !nombreDe(clave, v)))).toEqual([])
  })

  // El SERVIDOR guarda la clave del plan, no su nombre: `BASICO_2` es otro «Básico» (la clave ya estaba usada). Un año es parte del nombre.
  it.each(['planId', 'planTier', 'planQueTermina'])('%s: la clave de un plan se lee como nombre', clave => {
    const nombreDe = detailValueOf(i18n.getFixedT('es', 'organization'), 'CobroAlVencer')
    expect(['BASICO_2', 'PRO_ESPECIAL', 'CLASICO_2025', 'FREE', 'PREMIUM_3'].map(id => nombreDe(clave, id))).toEqual([
      'Básico',
      'Pro Especial',
      'Clasico 2025',
      'Gratis',
      'Premium',
    ])
    // Lo que no es la clave de un plan se queda como viene.
    expect(nombreDe(clave, ID)).toBeNull()
  })

  it('otra lista que no trae ese valor no se toca: «TIER_2» de los referidos conserva su número', () => {
    expect(detailValueOf(i18n.getFixedT('es', 'organization'), 'Customer')('tier', 'TIER_2')).toBeNull()
  })

  it.each(['es', 'en'])('%s: los de una sola entidad tienen nombre en ella y en las demás siguen como vienen', lng => {
    const t = i18n.getFixedT(lng, 'organization')
    const [conNombre, enOtra] = [true, false].map(suya =>
      VALORES_DE_SU_ENTIDAD.flatMap(([entidad, clave, valores]) =>
        partir(valores).filter(v => detailValueOf(t, suya ? entidad : 'Order')(clave, v)),
      ),
    )
    expect(conNombre).toEqual(VALORES_DE_SU_ENTIDAD.flatMap(([, , valores]) => partir(valores)))
    expect(enOtra).toEqual([])
  })

  // Las tres entidades en las que el SERVIDOR guarda por qué se canceló el plan.
  it.each(['es', 'en'].flatMap(lng => ['VenueFeature', 'HybridContract', 'Venue'].map(entidad => [lng, entidad])))(
    '%s, %s: el motivo de cancelar se lee con las palabras de la ventana de cancelar',
    (lng, entidad) => {
      const nombreDe = detailValueOf(i18n.getFixedT(lng, 'organization'), entidad)
      const ventana = i18n.getFixedT(lng, 'billing')
      expect(CANCEL_REASONS.map(([, valor]) => nombreDe('reason', valor))).toEqual(
        CANCEL_REASONS.map(([id]) => ventana(`plan.cancel.reason.options.${id}`)),
      )
    },
  )
})

const ID = 'cmplandeprueba00000000001'
const { featureNames } = billingEs.hybrid

/** Lo que se leyó en el ensayo, con ids inventados: acción, entidad, `data` y cómo se lee el renglón abierto. */
const RENGLONES: [accion: string, entidad: string, titulo: string, data: Record<string, unknown>, abierto: string[]][] = [
  [
    'HYBRID_PURCHASE_ACCEPTED',
    'HybridPurchase',
    'Compra de un plan o de funciones',
    { credit: 575.92, dueNow: 350.92, quoteHash: 'abc123', publicationIds: [ID] },
    ['Crédito aplicado (MXN): 575.92', 'Se cobra hoy (MXN): 350.92', 'Huella de la cotización: abc123', 'Versión del precio: 1'],
  ],
  ['HYBRID_PURCHASE_CANCELLED', 'HybridPurchase', 'Compra de un plan o de funciones', { providerClosed: true }, ['Cerrada en Stripe: Sí']],
  [
    'HYBRID_ACCESS_DELIVERED',
    'HybridPurchase',
    'Compra de un plan o de funciones',
    { invoiceId: 'in_prueba', featureCodes: ['ADVANCED_REPORTS', 'AREA_TICKETS', 'FUNCION_NUEVA'] },
    ['Factura de Stripe: in_prueba', `Funciones: ${featureNames.ADVANCED_REPORTS}, ${featureNames.AREA_TICKETS}, FUNCION_NUEVA`],
  ],
  [
    'PLAN_V2_ENTREGADO',
    'HybridPurchase',
    'Compra de un plan o de funciones',
    { planId: 'PRO', topeAntes: 3, recortados: 0, apunteHecho: false, topeDespues: null, revisionDeTarjeta: 2, origenesTerminados: 0 },
    [
      'Plan: Pro',
      'Tope de usuarios antes: 3',
      'Usuarios apagados por el tope: 0',
      'Cobró la tarjeta guardada: No',
      'Tope de usuarios ahora: —',
      'Cambio de tarjeta n.º: 2',
      'Planes anteriores terminados: 0',
    ],
  ],
  [
    'PLAN_PASO_A_GRATIS_CON_FUNCIONES',
    'HybridPurchase',
    'Compra de un plan o de funciones',
    { plan: 'Plan Pro', funciones: ['Reservas y citas', 'Programa de lealtad'] },
    ['Plan: Plan Pro', 'Funciones: Reservas y citas, Programa de lealtad'],
  ],
  [
    'PLAN_PAGAR_AHORA',
    'HybridPurchase',
    'Compra de un plan o de funciones',
    { camino: 'FACTURA', origen: 'RENOVACION', invoiceId: 'in_prueba' },
    ['Desde: Factura de Stripe', 'Origen: Renovación', 'Factura de Stripe: in_prueba'],
  ],
  [
    'HYBRID_RENEWAL_CANCELLED',
    'HybridContract',
    'Contrato',
    { cancelAt: '2027-01-23T08:40:29.000Z', desde: 'STRIPE' },
    ['Termina: 23 ene 2027, 2:40 a.m.', 'Desde: El panel de Stripe'],
  ],
  [
    'TARJETA_DEL_PLAN_GUARDADA',
    'CobroAlVencer',
    'Tarjeta del plan',
    { planId: 'PRO', tarjeta: 'visa ••4242', intervalo: 'MONTHLY', reemplazaA: null, importeCents: 92684, publicationId: ID },
    ['Plan: Pro', 'Tarjeta: visa ••4242', 'Se cobra: Cada mes', 'Reemplaza a: —', 'Importe (MXN): 926.84', `Versión del precio: ${ID}`],
  ],
  [
    'TARJETA_DEL_PLAN_INTERVALO_CAMBIADO',
    'CobroAlVencer',
    'Tarjeta del plan',
    { a: { intervalo: 'YEARLY', importeCents: 694840 }, de: { intervalo: 'MONTHLY', importeCents: 69484 } },
    ['Después: Se cobra: Cada año · Importe (MXN): 6948.40', 'Antes: Se cobra: Cada mes · Importe (MXN): 694.84'],
  ],
  [
    'PLAN_LOCAL_CREADO',
    'ContratoLocal',
    'Acceso al plan',
    { tipo: 'PRUEBA', endsAt: '2027-01-12T07:43:41.062Z', planId: 'PRO_ESPECIAL', seatCap: null },
    ['Tipo: Prueba', 'Termina: 12 ene 2027, 1:43 a.m.', 'Plan: Pro Especial', 'Tope de usuarios: —'],
  ],
  [
    'PLAN_LOCAL_CORTESIA',
    'ContratoLocal',
    'Acceso al plan',
    {
      antes: { tope: null, fuente: 'CLASICO', planId: 'PREMIUM' },
      despues: { tope: null, hasta: '2026-12-23T06:00:00.000Z', planId: 'PREMIUM' },
    },
    ['Antes: Tope: — · De dónde venía: Plan clásico · Plan: Premium', 'Después: Tope: — · Hasta: 23 dic 2026, 12:00 a.m. · Plan: Premium'],
  ],
  [
    'PLAN_LOCAL_FIN_CORREGIDO',
    'ContratoLocal',
    'Acceso al plan',
    { despues: { terminado: true, pedido: '2026-12-20T06:00:00.000Z', tope: 3 } },
    ['Después: Terminado: Sí · Fecha pedida: 20 dic 2026, 12:00 a.m. · Tope: 3'],
  ],
  [
    'PLAN_PAGO_MANUAL_CONFIRMADO',
    'IntentoDePago',
    'Pago por transferencia',
    { tope: { antes: 3, despues: null }, deposito: { fechaOperacion: '2026-12-20', montoCents: 99900 } },
    ['Tope: Antes: 3 · Después: —', 'Depósito: Fecha del depósito: 2026-12-20 · Monto cobrado (MXN): 999.00'],
  ],
  [
    'ONBOARDING_COMPLETED',
    'OnboardingProgress',
    'Alta del negocio',
    { via: 'compra-del-alta', reparado: true },
    ['Cómo terminó: Al comprar su plan en el alta', 'Se completó lo que faltaba: Sí'],
  ],
  ['VENUE_SUSPENDED', 'Venue', 'Sucursal', { unknownStaffId: 'system' }, ['Persona: Sistema']],
  [
    'COBRO_AL_VENCER_FALLO',
    'CobroAlVencer',
    'Tarjeta del plan',
    { motivo: 'TARJETA_NO_LIGADA' },
    ['Motivo: La tarjeta ya no está guardada'],
  ],
  [
    'PLAN_CANCEL_SCHEDULED',
    'VenueFeature',
    'Función de la sucursal',
    { reason: 'TOO_EXPENSIVE', subscriptionId: 'sub_prueba', cancelAtPeriodEnd: true },
    ['Motivo: Es muy caro', 'Suscripción: sub_prueba', 'Se cancela al terminar el periodo: Sí'],
  ],
  ['PLAN_CANCEL_SCHEDULED', 'VenueFeature', 'Función de la sucursal', { reason: 'OTHER' }, ['Motivo: Otro']],
  [
    'PLAN_PAYMENT_GRACE_STARTED',
    'VenueFeature',
    'Función de la sucursal',
    { historial: 'RECURRENTE', invoiceId: 'in_prueba', featureCode: 'PLAN_PRO' },
    ['Historial: Ya había pagado su plan', 'Factura de Stripe: in_prueba', 'Función: Plan Pro'],
  ],
  [
    'PLAN_SUSPENDED_FOR_NONPAYMENT',
    'VenueFeature',
    'Función de la sucursal',
    { motivo: 'GRACIA_VENCIDA', featureCode: 'PLAN_PRO' },
    ['Motivo: Se acabaron los días de gracia', 'Función: Plan Pro'],
  ],
  ['PLAN_AVISO_NO_LLEGO', 'IntentoDePago', 'Pago por transferencia', { motivo: 'RENOVAR' }, ['Motivo: Renovación']],
  [
    'COBRO_AL_VENCER_VENCIDO',
    'CobroAlVencer',
    'Tarjeta del plan',
    { motivo: 'CORTE', antes: 'FALLO' },
    ['Motivo: El plan terminó sin este cobro', 'Antes: No se pudo cobrar'],
  ],
  // Las mismas claves en otras acciones quieren decir otra cosa: cada una con su nombre, y un valor ajeno sigue como viene.
  ['REFERRAL_TIER_UNLOCKED', 'Customer', 'Cliente', { tier: 'TIER_1' }, ['Nivel: TIER_1']],
  ['SUPPLIER_CREATED', 'Supplier', 'Proveedor', { invoiceId: 'factura-1' }, ['Factura del proveedor: factura-1']],
  ['CASH_MACHINE_PAIRED', 'CashMachineBinding', 'CashMachineBinding', { revocadas: 1 }, ['Enlaces anteriores quitados: 1']],
  ['STAFF_PASSWORD_CHANGED', 'Staff', 'Empleado', { via: 'perfil' }, ['Cómo se hizo: perfil']],
  ['REFUND_CREATED', 'Payment', 'Pago', { reason: 'OTHER' }, ['Motivo: OTHER']],
]

const respuesta = {
  logs: RENGLONES.map(([action, entity, , data], i) => ({
    id: `log-${i}`,
    action,
    entity,
    entityId: 'folio-1',
    data,
    ipAddress: null,
    createdAt: '2026-12-23T18:00:00.000Z',
    staff: null,
    venueName: 'Sucursal de prueba',
  })),
  pagination: { page: 1, pageSize: 25, total: RENGLONES.length, totalPages: 1 },
}
// «2:40 a. m.» trae espacios duros: se comparan como espacios.
const texto = (e: Element) => (e.textContent ?? '').replace(/\s/g, ' ')

describe.each([
  ['sucursal', VenueActivityLog, () => document.querySelectorAll('button[aria-expanded="false"].w-full')],
  ['organización', OrganizationActivityLog, () => screen.getAllByRole('button', { name: es.activityLog.showDetails })],
])('bitácora de la %s: el renglón del plan', (_nombre, Pantalla, botones) => {
  beforeEach(() => {
    negocio.timezone = 'America/Mexico_City'
    vi.mocked(getVenueActivityLog).mockResolvedValue(respuesta as any)
    vi.mocked(getVenueActivityLogActions).mockResolvedValue([])
    vi.mocked(teamService.getTeamMembers).mockResolvedValue({ data: [] } as any)
    vi.mocked(getOrgActivityLog).mockResolvedValue(respuesta as any)
    vi.mocked(getOrgActivityLogActions).mockResolvedValue([])
    vi.mocked(getOrganizationVenues).mockResolvedValue([])
  })

  /** Pinta la pantalla y abre todos los renglones: cómo se leían cerrados y cómo volver a pintarla. */
  const abrir = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const arbol = () => (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <Pantalla />
        </QueryClientProvider>
      </I18nextProvider>
    )
    const { rerender } = render(arbol())
    await waitFor(() => expect(botones()).toHaveLength(RENGLONES.length), { timeout: 10_000 })
    const porAbrir = [...botones()]
    const cerrados = porAbrir.map(b => texto(b.closest('li, tr')!))
    porAbrir.forEach(b => fireEvent.click(b))
    return { cerrados, repintar: () => rerender(arbol()) }
  }
  const abiertos = () =>
    [...document.querySelectorAll('dl')].map(dl =>
      [...dl.querySelectorAll('dt')].map(dt => `${texto(dt)}: ${texto(dt.nextElementSibling!)}`),
    )

  it('dice qué es y, abierto, se lee en español con la hora del negocio', async () => {
    const { cerrados } = await abrir()
    RENGLONES.forEach(([, , titulo], i) => expect(cerrados[i]).toContain(`${titulo} · folio-1`))
    // La compra de un plan escribe las mismas acciones que la de funciones.
    expect(cerrados[0]).toMatch(/^Compra aceptada/)
    expect(cerrados[1]).toMatch(/^Compra cancelada/)
    expect(abiertos()).toEqual(RENGLONES.map(([, , , , abierto]) => abierto))
  })

  it('si cambia la zona del negocio, la hora del detalle cambia con ella', async () => {
    const { repintar } = await abrir()
    negocio.timezone = 'America/Tijuana'
    repintar()
    expect(abiertos().flat()).toContain('Termina: 23 ene 2027, 12:40 a.m.')
  })
})
