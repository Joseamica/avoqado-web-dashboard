// Planes libres D3b: las rutas de «Tu plan» que mueven dinero (plan B2–B4, «D3b · plan fino», T1). Todas piden
// `billing:subscriptions:manage` y contestan 409 PLANES_LIBRES_APAGADO con el interruptor apagado. Sólo `aceptar` y `pagarAhora` llevan
// llave: el cliente HTTP las repite solas tras un corte de red y el SERVIDOR devuelve la misma operación. Las demás no se repiten solas.
import api from '@/api'
import type { HybridPayment, HybridPurchase } from '@/services/hybridBilling.service'

export type Intervalo = 'MONTHLY' | 'YEARLY'
export type CotizacionDePlan = HybridPurchase & { aviso?: string }
export type TarjetaPreparada = { clientSecret: string; importeCents: number; revisionDeTarjeta: number; seCobraEl: string | null }
export type TarjetaAplicada = { aplicada: boolean; mensaje?: string }
export type PagoAhora = { tipo: 'FACTURA'; url: string } | { tipo: 'COMPRA'; quoteId: string; quoteHash: string }

const base = (venueId: string) => `/api/v1/dashboard/venues/${venueId}/plan`
const data = <T>(response: { data: { data: T } }) => response.data.data

/** El id del SetupIntent dentro de su `clientSecret` (`seti_…_secret_…`); null si no lo trae. */
export function setupIntentIdDe(clientSecret: string): string | null {
  const id = clientSecret.split('_secret_')[0]
  return /^seti_[A-Za-z0-9]+$/.test(id) && clientSecret.includes('_secret_') ? id : null
}

export const planesLibres = {
  cotizar: (
    venueId: string,
    body: { planId: string; intervalo: Intervalo; ligaToken?: string; keepStaffVenueIds?: string[]; dropFeatureCodes?: string[] },
  ) => api.post(`${base(venueId)}/compra/cotizar`, body).then(data<CotizacionDePlan>),
  aceptar: (venueId: string, id: string, body: { quoteHash: string; clientKey: string }) =>
    api.post(`${base(venueId)}/compra/${encodeURIComponent(id)}/aceptar`, body).then(data<HybridPayment>),
  prepararTarjeta: (venueId: string, body: { planId: string; intervalo: Intervalo }) =>
    api.post(`${base(venueId)}/tarjeta/preparar`, body).then(data<TarjetaPreparada>),
  /** `sola`: sale al abrir «Tu plan», sin que nadie la pida. */
  confirmarTarjeta: (venueId: string, setupIntentId: string, sola = false) =>
    api.post(`${base(venueId)}/tarjeta/confirmar`, { setupIntentId }, sola ? { repetible: false } : undefined).then(data<TarjetaAplicada>),
  cambiarIntervalo: (venueId: string, body: { intervalo: Intervalo; apunteId: string; revision: number }) =>
    api.post(`${base(venueId)}/tarjeta/intervalo`, body).then(data<{ mensaje?: string }>),
  // Su revisión haría que una repetición conteste 409 sobre una baja que sí se hizo: no se repite sola.
  quitarTarjeta: (venueId: string, body: { obligacionId: string; revision: number }) =>
    api.delete(`${base(venueId)}/tarjeta`, { data: body, repetible: false }).then(data<{ mensaje: string; quitada: boolean }>),
  pagarAhora: (venueId: string, clientKey: string) => api.post(`${base(venueId)}/pagar-ahora`, { clientKey }).then(data<PagoAhora>),
  // D5: alguien quiso usar una función que su plan no trae; con 3 en 30 días el SERVIDOR sugiere «Sube a…». Sólo pide ver la facturación.
  toqueCerrado: (venueId: string, featureCode: string) => api.post(`${base(venueId)}/toque-cerrado`, { featureCode }, { deFondo: true }),
}
