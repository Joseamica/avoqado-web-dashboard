import api from '@/api'
import { VenueStatus } from '@/types'

// Types matching backend response

export interface OrganizationVenue {
  id: string
  name: string
  slug: string
  logo: string | null
  address: string | null
  city: string | null
  state: string | null
  status: VenueStatus
  /** CEDIS = almacén: sigue en la lista para navegar a él, pero no cuenta como tienda (hz:ddfcd1d0:D5). Opcional: un SERVIDOR viejo no lo manda. */
  operationalRole?: 'STORE' | 'CEDIS' | string
  /** Ventas apagadas: no cuenta como «tienda activa». Opcional: un SERVIDOR viejo no lo manda. */
  salesEnabled?: boolean
  createdAt: string
  metrics: {
    revenue: number
    orderCount: number
    paymentCount: number
    staffCount: number
    growth: number
  }
}

export interface OrganizationTeamMember {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  // Free-text identifier the org owner sets per staff. Surfaced only on
  // white-label orgs (e.g. PlayTelecom internal employee numbers).
  employeeCode: string | null
  // Su registro en el negocio y si su cuenta está viva (hz:4ee4657b:D1). Opcionales: un SERVIDOR anterior no los manda.
  orgRole?: string
  accountActive?: boolean
  venues: Array<{
    venueId: string
    venueName: string
    venueSlug: string
    role: string
    // La asignación (StaffVenue.id) y si está activa ahí. Opcionales: un SERVIDOR anterior no los manda (hz:279511ec:D1).
    staffVenueId?: string
    active?: boolean
    // Lo que QUIEN MIRA puede hacer con esta persona en esa sucursal, calculado por el SERVIDOR con las reglas del guardado
    // (hz:720bed89:D4). Opcionales: un SERVIDOR anterior no los manda y la pantalla usa su regla de siempre.
    puedeCambiarPuesto?: boolean
    puedeDesactivar?: boolean
    puedeActivar?: boolean
    puestosAsignables?: string[]
  }>
  createdAt: string
}

export interface OrganizationStats {
  id: string
  name: string
  venueCount: number
  staffCount: number
}

export interface OrganizationInfo {
  id: string
  name: string
  email: string
  phone: string
  taxId: string | null
  type: string
  billingEmail: string | null
  billingAddress: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
}

export type TimeRange = '7d' | '30d' | '90d' | 'ytd' | 'all'

export interface DateRangeFilter {
  timeRange?: TimeRange
  from?: string
  to?: string
}

/**
 * Get organization basic info
 */
export async function getOrganization(orgId: string): Promise<OrganizationInfo> {
  const response = await api.get(`/api/v1/organizations/${orgId}`)
  return response.data
}

/**
 * Get all venues with detailed metrics
 */
export async function getOrganizationVenues(orgId: string, filter?: DateRangeFilter): Promise<OrganizationVenue[]> {
  const params = new URLSearchParams()
  if (filter?.timeRange) params.append('timeRange', filter.timeRange)
  if (filter?.from) params.append('from', filter.from)
  if (filter?.to) params.append('to', filter.to)

  const queryString = params.toString()
  const url = `/api/v1/organizations/${orgId}/venues${queryString ? `?${queryString}` : ''}`

  const response = await api.get(url)
  return response.data
}

/**
 * Get all team members across all venues
 */
export async function getOrganizationTeam(orgId: string): Promise<OrganizationTeamMember[]> {
  const response = await api.get(`/api/v1/organizations/${orgId}/team`)
  return response.data
}

/**
 * Lookup: staff with role WAITER or CASHIER in any venue of the org.
 *
 * Used by the SIM custody "Assign to Promoter" dropdown. Accessible to any
 * staff member of the org (including MANAGER, the "Supervisor" role in
 * PlayTelecom terminology) — unlike `getOrganizationTeam` which is OWNER-only.
 */
export async function getOrganizationPromoters(orgId: string): Promise<OrganizationTeamMember[]> {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/promoters`)
  return response.data?.data ?? []
}

/**
 * Lookup: staff with role MANAGER active in any venue of the org — the
 * "Supervisor" of the SIM custody chain.
 *
 * Used by the "Asignar SIMs" and "Reasignar a otro Supervisor" dropdowns.
 * Accessible to any staff member of the org — unlike `getOrganizationTeam`,
 * which is OWNER-only and left ADMIN (who DOES hold
 * `sim-custody:assign-to-supervisor` / `:reassign-supervisor`) with a silently
 * empty dropdown.
 */
export async function getOrganizationSupervisors(orgId: string): Promise<OrganizationTeamMember[]> {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/supervisors`)
  return response.data?.data ?? []
}

/**
 * Get lightweight organization stats (for header/nav)
 */
export async function getOrganizationStats(orgId: string): Promise<OrganizationStats> {
  const response = await api.get(`/api/v1/organizations/${orgId}/stats`)
  return response.data
}

/**
 * Update organization details
 */
export async function updateOrganization(
  orgId: string,
  data: {
    name?: string
    email?: string
    phone?: string
    taxId?: string | null
    billingEmail?: string | null
    billingAddress?: Record<string, unknown> | null
  },
): Promise<OrganizationInfo> {
  const response = await api.put(`/api/v1/organizations/${orgId}`, data)
  return response.data
}

/**
 * «Duplicar tienda» (sólo el dueño de la organización). `enabled:false` = el módulo está apagado para la organización.
 */
export interface VenueDuplicationOptions {
  enabled: boolean
  templates: { id: string; name: string; city: string | null }[]
  supervisors: { staffId: string; name: string }[]
}

export interface DuplicateVenueBody {
  idempotencyKey: string
  templateVenueId: string
  name: string
  address: { address: string; city: string; state: string; zipCode: string; country?: string; latitude: number; longitude: number }
  supervisorStaffId: string
}

export interface DuplicatedVenue {
  venueId: string
  slug: string
  name: string
  /** Personas que el tope de usuarios del plan copió apagadas. Un servidor anterior no lo manda. */
  seatCapSuspended?: number
}

export async function getVenueDuplicationOptions(orgId: string): Promise<VenueDuplicationOptions> {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/venue-duplication/options`)
  return response.data.data
}

export async function duplicateVenue(orgId: string, body: DuplicateVenueBody): Promise<DuplicatedVenue> {
  const response = await api.post(`/api/v1/dashboard/organizations/${orgId}/venue-duplication`, body)
  return response.data.data
}
