import type { EnlaceDeRestablecimientoEnviado } from './storesAnalysis.service'
/**
 * Organization Config Service
 * API calls for org-level configuration using orgId directly.
 * Used by the Organization Dashboard (/organizations/:orgId) pages.
 */
import api from '@/api'

// ===== ORG GOALS =====

export interface OrgGoal {
  id: string
  organizationId: string
  goal: number
  goalType: 'AMOUNT' | 'QUANTITY'
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY'
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateOrgGoalInput {
  goal: number
  goalType: 'AMOUNT' | 'QUANTITY'
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY'
}

export interface UpdateOrgGoalInput {
  goal?: number
  goalType?: 'AMOUNT' | 'QUANTITY'
  period?: 'DAILY' | 'WEEKLY' | 'MONTHLY'
  active?: boolean
}

export const getOrgGoals = async (orgId: string): Promise<OrgGoal[]> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/org-goals`)
  return response.data.data
}

export const createOrgGoal = async (orgId: string, data: CreateOrgGoalInput): Promise<OrgGoal> => {
  const response = await api.post(`/api/v1/dashboard/organizations/${orgId}/org-goals`, data)
  return response.data.data
}

export const updateOrgGoal = async (orgId: string, goalId: string, data: UpdateOrgGoalInput): Promise<OrgGoal> => {
  const response = await api.patch(`/api/v1/dashboard/organizations/${orgId}/org-goals/${goalId}`, data)
  return response.data.data
}

export const deleteOrgGoal = async (orgId: string, goalId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/organizations/${orgId}/org-goals/${goalId}`)
}

// ===== ORG ATTENDANCE / TPV CONFIG =====

export interface OrgAttendanceConfig {
  id: string
  organizationId: string
  expectedCheckInTime: string
  latenessThresholdMinutes: number
  geofenceRadiusMeters: number
  attendanceTracking: boolean
  requireFacadePhoto: boolean
  requireDepositPhoto: boolean
  enableCashPayments: boolean
  enableCardPayments: boolean
  enableBarcodeScanner: boolean
  trackPromoterLocation: boolean
  promoterLocationStartHour: number
  promoterLocationEndHour: number
  /** «Registro de comida» de la app de campo. `undefined` con un servidor viejo. */
  registrarComida?: boolean
  settings: Record<string, unknown> | null
}

export const getOrgAttendanceConfig = async (orgId: string): Promise<OrgAttendanceConfig | null> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/org-attendance-config`)
  return response.data.data
}

export const upsertOrgAttendanceConfig = async (orgId: string, data: Partial<OrgAttendanceConfig>): Promise<OrgAttendanceConfig> => {
  const response = await api.put(`/api/v1/dashboard/organizations/${orgId}/org-attendance-config`, data)
  return response.data.data
}

export const deleteOrgAttendanceConfig = async (orgId: string): Promise<void> => {
  await api.delete(`/api/v1/dashboard/organizations/${orgId}/org-attendance-config`)
}

export const getOrgTpvDefaults = async (orgId: string): Promise<Record<string, unknown> | null> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/org-tpv-defaults`)
  return response.data.data
}

export const upsertOrgTpvDefaults = async (orgId: string, settings: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const response = await api.put(`/api/v1/dashboard/organizations/${orgId}/org-tpv-defaults`, { settings })
  return response.data.data
}

export const getOrgTpvStats = async (orgId: string): Promise<Record<string, unknown>> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/org-tpv-defaults/stats`)
  return response.data.data
}

// ===== ORG PROMOTER LOCATION SETTINGS (per-venue) =====

export interface VenuePromoterLocationSettings {
  venueId: string
  name: string
  trackPromoterLocation: boolean
  promoterLocationStartHour: number
  promoterLocationEndHour: number
}

export const getOrgPromoterLocationSettings = async (orgId: string): Promise<VenuePromoterLocationSettings[]> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/promoter-location-settings`)
  return response.data.data.venues
}

export interface UpdateVenuePromoterLocationSettingsInput {
  trackPromoterLocation?: boolean
  promoterLocationStartHour?: number
  promoterLocationEndHour?: number
}

export const updateVenuePromoterLocationSettings = async (
  orgId: string,
  venueId: string,
  data: UpdateVenuePromoterLocationSettingsInput,
): Promise<VenuePromoterLocationSettings> => {
  const response = await api.put(`/api/v1/dashboard/organizations/${orgId}/venues/${venueId}/promoter-location-settings`, data)
  return response.data.data
}

// ===== ORG ITEM CATEGORIES =====

export interface ItemCategory {
  id: string
  name: string
  description: string | null
  color: string | null
  sortOrder: number
  requiresPreRegistration: boolean
  suggestedPrice: number | null
  barcodePattern: string | null
  active: boolean
  createdAt: string
  updatedAt: string
  source?: 'venue' | 'organization'
  organizationId?: string
  totalItems?: number
  availableItems?: number
  soldItems?: number
}

export interface CreateItemCategoryDto {
  name: string
  description?: string
  color?: string
  sortOrder?: number
  requiresPreRegistration?: boolean
  suggestedPrice?: number
  barcodePattern?: string
}

export interface UpdateItemCategoryDto {
  name?: string
  description?: string
  color?: string
  sortOrder?: number
  requiresPreRegistration?: boolean
  suggestedPrice?: number
  barcodePattern?: string
  active?: boolean
}

export const getOrgCategories = async (orgId: string): Promise<ItemCategory[]> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/org-categories`)
  return response.data.data.categories
}

export const createOrgCategory = async (orgId: string, data: CreateItemCategoryDto): Promise<ItemCategory> => {
  const response = await api.post(`/api/v1/dashboard/organizations/${orgId}/org-categories`, data)
  return response.data.data
}

export const updateOrgCategory = async (orgId: string, categoryId: string, data: UpdateItemCategoryDto): Promise<ItemCategory> => {
  const response = await api.put(`/api/v1/dashboard/organizations/${orgId}/org-categories/${categoryId}`, data)
  return response.data.data
}

export const deleteOrgCategory = async (orgId: string, categoryId: string): Promise<{ deleted: boolean; message: string }> => {
  const response = await api.delete(`/api/v1/dashboard/organizations/${orgId}/org-categories/${categoryId}`)
  return response.data.data
}

// ===== ORG TEAM MANAGEMENT =====

export interface OrgTeamMember {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string
  photoUrl?: string
  // Free-text identifier the org owner sets per staff. Surfaced only on
  // white-label orgs (e.g. PlayTelecom internal employee numbers).
  employeeCode?: string | null
  // Fecha de alta de la persona (ISO). Opcional: el SERVIDOR la manda desde hz:f65dda20:D6; uno anterior no.
  createdAt?: string
  // 🔴 El estado de la CUENTA, distinto de tener membresías activas. Iniciar sesión en
  // una terminal exige las dos cosas: con la cuenta apagada la TPV responde «Pin
  // Incorrecto» aunque el PIN sea correcto y la sucursal esté asignada. Derivar el
  // estado sólo de `venues[].active` pintaba "Activo" en verde sobre una cuenta muerta
  // (Asana 1218125347443126: dos días persiguiendo el PIN equivocado).
  // Opcional para no romper una respuesta de un backend anterior al campo.
  accountActive?: boolean
  // Su registro en el NEGOCIO (OWNER entra a todas las tiendas, tenga el rol que tenga en cada una): `esPropietarioDelNegocio`.
  orgRole?: string
  status?: 'ACTIVE' | 'INACTIVE'
  venues: Array<{
    staffVenueId: string
    id: string
    venueName: string
    role: string
    active: boolean
    // Nombre de la tienda tal como lo manda el SERVIDOR (`venueName` no viene en esta lista).
    name?: string
    // «••••» si tiene PIN, null si no: el número ya no viaja en la lista (hz:4f44541a:D2). Se pide con «Mostrar».
    pin?: string | null
  }>
}

export const getOrgTeam = async (orgId: string): Promise<{ team: OrgTeamMember[]; meta: { total: number } }> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/team`)
  const data = response.data.data
  // Backend returns array directly — normalize to { team, meta }
  if (Array.isArray(data)) {
    return { team: data, meta: { total: data.length } }
  }
  return data
}

export const updateOrgTeamMemberRole = async (orgId: string, staffId: string, role: string): Promise<void> => {
  // Con plazo: la ventana de «Cambiar rol» no se deja cerrar mientras guarda. Repetirla deja lo mismo (hz:4ee4657b:D1).
  await api.patch(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/role`, { role }, { timeout: 15_000 })
}

// 🔴 Estas tres mutaciones responden 200 en casos donde el usuario AÚN no puede entrar a
// la terminal (cuenta apagada, PIN aplicado en cero sucursales, sucursal asignada sin PIN).
// El backend ya lo dice en `warning`; devolverlo es lo que permite enseñarlo en vez de
// dejar al operador con un "listo" que no lo es.
export const updateOrgTeamMemberStatus = async (
  orgId: string,
  staffId: string,
  active: boolean,
): Promise<{ warning?: string | null; accountActive?: boolean | null }> => {
  const response = await api.patch(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/status`, { active })
  return response.data?.data ?? {}
}

export const syncOrgTeamMemberVenues = async (
  orgId: string,
  staffId: string,
  venueIds: string[],
): Promise<{
  added: number
  removed: number
  addedWithoutPin?: Array<{ venueId: string; venueName: string }>
  warning?: string | null
}> => {
  const response = await api.patch(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/venues`, { venueIds })
  return response.data.data
}

export const updateOrgTeamMemberPin = async (
  orgId: string,
  staffId: string,
  pin: string,
): Promise<{ venuesUpdated?: number; warning?: string | null }> => {
  const response = await api.patch(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/pin`, { pin })
  return response.data?.data ?? {}
}

/**
 * «Mostrar» el PIN de una persona en UNA tienda (hz:4f44541a:D2). El SERVIDOR lo deja en la bitácora antes de entregarlo;
 * `null` si en esa tienda no tiene PIN.
 */
export const revealOrgTeamMemberPin = async (orgId: string, staffId: string, venueId: string): Promise<string | null> => {
  // Con plazo: con la conexión colgada «Mostrar» se quedaba girando sin decir nada (Codex r3 #3).
  const response = await api.post(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/venues/${venueId}/pin/mostrar`, undefined, {
    timeout: 15_000,
  })
  return response.data?.data?.pin ?? null
}

export const updateOrgTeamMemberEmployeeCode = async (
  orgId: string,
  staffId: string,
  employeeCode: string | null,
): Promise<{ employeeCode: string | null }> => {
  const response = await api.patch(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/employee-code`, { employeeCode })
  return response.data.data
}

export const resetOrgTeamMemberPassword = async (orgId: string, staffId: string): Promise<EnlaceDeRestablecimientoEnviado> => {
  const response = await api.post(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/reset-password`)
  return response.data.data
}

export const getOrgTeamMemberActivity = async (orgId: string, staffId: string): Promise<any[]> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/team/${staffId}/activity`)
  return response.data.data
}

export const getOrgZones = async (orgId: string): Promise<any[]> => {
  const response = await api.get(`/api/v1/dashboard/organizations/${orgId}/zones`)
  return response.data.data
}
