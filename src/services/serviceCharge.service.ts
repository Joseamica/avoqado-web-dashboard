import api from '@/api'

/** Catálogo de «Cobros por servicio» (descorche, servicio por grupo). El valor va en pesos o en %, con el IVA adentro. */
export interface ServiceCharge {
  id: string
  name: string
  type: 'PERCENTAGE' | 'FIXED_AMOUNT'
  value: number
  /** Desde cuántas personas se pone solo; `null` = sólo a mano. */
  autoApplyMinCovers: number | null
  active: boolean
  /** Se manda de vuelta al editar: si alguien más ya lo cambió, el SERVIDOR contesta 409. */
  updatedAt: string
}

export type ServiceChargeInput = Pick<ServiceCharge, 'name' | 'type' | 'value' | 'autoApplyMinCovers'>

export async function listServiceCharges(venueId: string): Promise<ServiceCharge[]> {
  const res = await api.get(`/api/v1/dashboard/venues/${venueId}/service-charges`)
  return res.data.serviceCharges
}

export async function createServiceCharge(venueId: string, input: ServiceChargeInput): Promise<ServiceCharge> {
  const res = await api.post(`/api/v1/dashboard/venues/${venueId}/service-charges`, input)
  return res.data.serviceCharge
}

export async function updateServiceCharge(
  venueId: string,
  id: string,
  input: Partial<ServiceChargeInput> & { active?: boolean; expectedUpdatedAt: string },
): Promise<ServiceCharge> {
  const res = await api.patch(`/api/v1/dashboard/venues/${venueId}/service-charges/${id}`, input)
  return res.data.serviceCharge
}
