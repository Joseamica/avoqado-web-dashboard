import api from '@/api'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'
import { StaffRole } from '@/types'
import type { Asignacion } from '@/types/rh'

// Team Member interfaces
export interface TeamMember {
  id: string
  staffId: string // The Staff table ID (for order references like servedById, createdById)
  firstName: string
  lastName: string
  email: string
  role: StaffRole
  active: boolean
  startDate: string
  endDate: string | null
  pin: string | null
  totalSales: number
  totalTips: number
  totalOrders: number
  averageRating: number
  permissionSetId: string | null
  permissionSetName: string | null
  /** Puestos vigentes (RH 1a). Opcional: servidores anteriores a RH no lo mandan. */
  currentAssignments?: Asignacion[]
  /** El rango con que cuenta: OWNER si es la dueña de la organización aunque su puesto aquí sea menor (hz:4f44541a:D3). Opcional. */
  effectiveRole?: StaffRole
}

/** Huella registrada de la persona en esta sucursal (hz:45c542ef:D1). `revision` es la que se manda al quitarla. */
export interface HuellaDactilar {
  revision: string
  registradaAt: string
  /** null si el SERVIDOR no encontró a quien autorizó el registro. */
  registradaPorNombre: string | null
}

export interface TeamMemberDetails extends TeamMember {
  /** Servidores anteriores a la huella no lo mandan; `null` = sin huella. */
  huellaDactilar?: HuellaDactilar | null
  venue: {
    id: string
    name: string
    organization: {
      name: string
    }
  }
}

export interface PaginatedTeamResponse {
  data: TeamMember[]
  meta: {
    totalCount: number
    pageSize: number
    currentPage: number
    totalPages: number
    hasNextPage: boolean
    hasPrevPage: boolean
  }
}

export interface Invitation {
  id: string
  email: string
  role: StaffRole
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED'
  expiresAt: string
  createdAt: string
  message?: string
  isExpired?: boolean
  invitedBy: {
    name: string
  }
}

// Request DTOs
export type InviteType = 'email' | 'tpv-only'

export interface InviteTeamMemberRequest {
  email?: string // Optional for TPV-only
  firstName: string
  lastName: string
  role: StaffRole
  message?: string
  type?: InviteType // 'email' (default) or 'tpv-only'
  pin?: string // Required for TPV-only
  inviteToAllVenues?: boolean // When true, creates StaffVenue for all org venues (OWNER role only)
  requirePin?: boolean // When true, PIN is required when accepting the invitation
  allowFakeEmail?: boolean // SUPERADMIN-only test mode
  generateTestCredentials?: boolean // Ask backend for temporary login credentials
  testInvite?: boolean // Marks invitation as test-only
}

export interface UpdateTeamMemberRequest {
  role?: StaffRole
  active?: boolean
  pin?: string | null
}

export interface DeactivationImpact {
  staffName: string
  serializedItemsInCustody: number
  pendingSaleVerifications: number
}

export interface PinConflict {
  venueId: string
  venueName: string
  staffVenueId: string
  conflictWith: string
}

export interface InviteTeamMemberResponse {
  message: string
  invitation: {
    id: string
    email: string
    role: StaffRole
    status: string
    expiresAt: string
    createdAt: string
  }
  emailSent: boolean
  isTPVOnly: boolean
  inviteLink?: string
  pinConflicts?: PinConflict[]
  venuesAssigned?: number
  temporaryPassword?: string
  username?: string
  userId?: string
  staffId?: string
  testCredentials?: {
    username?: string
    email?: string
    password?: string
    temporaryPassword?: string
  }
}

// Team Management Service
export const teamService = {
  // Get team members with pagination and search
  // `search` (4º argumento) es texto de búsqueda — AjusteManualModal lo usa así —; `positionId` (5º) filtra por puesto (RH 1a).
  async getTeamMembers(
    venueId: string,
    page: number = 1,
    pageSize: number = 10,
    search?: string,
    positionId?: string,
  ): Promise<PaginatedTeamResponse> {
    const params = new URLSearchParams({
      page: page.toString(),
      pageSize: pageSize.toString(),
    })

    if (search) {
      params.append('search', search)
    }

    if (positionId) {
      params.append('positionId', positionId)
    }

    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/team?${params}`)
    return response.data
  },

  // Get specific team member details
  async getTeamMember(venueId: string, teamMemberId: string, config?: ConfigDeLectura): Promise<TeamMemberDetails> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}`, config)
    return response.data
  },

  // Invite new team member
  async inviteTeamMember(venueId: string, invitation: InviteTeamMemberRequest): Promise<InviteTeamMemberResponse> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/team`, invitation)
    return response.data
  },

  // Update team member
  async updateTeamMember(
    venueId: string,
    teamMemberId: string,
    updates: UpdateTeamMemberRequest,
  ): Promise<{ message: string; data: TeamMember }> {
    const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}`, updates)
    return response.data
  },

  // Remove team member (soft delete - deactivate)
  async removeTeamMember(venueId: string, teamMemberId: string): Promise<{ message: string }> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}`)
    return response.data
  },

  // Quita la huella de la persona. Sólo si la `revision` sigue siendo la que se vio: si cambió o ya no estaba,
  // el SERVIDOR contesta quitada: false y no borra nada. Un 503 `HUELLA_REINTENTA` es que no se escribió nada.
  async quitarHuella(
    venueId: string,
    teamMemberId: string,
    revision: string,
  ): Promise<{ quitada: true } | { quitada: false; motivo: 'ya-no-estaba' | 'cambio' }> {
    const response = await api.delete(
      `/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}/dactilar?revision=${encodeURIComponent(revision)}`,
    )
    return response.data
  },

  // Preview the impact of deactivating a team member (read-only, does not deactivate).
  // Warns about serialized inventory still in custody and pending sale verifications.
  async getDeactivationImpact(venueId: string, teamMemberId: string): Promise<DeactivationImpact> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}/deactivation-impact`)
    return response.data.data
  },

  // Hard delete team member (SUPERADMIN only - permanently deletes all data)
  async hardDeleteTeamMember(venueId: string, teamMemberId: string): Promise<{ message: string; deletedRecords: Record<string, number> }> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}/hard-delete`, {
      data: { confirmDeletion: true },
    })
    return response.data
  },

  // Get pending invitations
  async getPendingInvitations(venueId: string): Promise<{ data: Invitation[] }> {
    // Con plazo: «Reenviar» busca aquí la invitación con la ventana sin poder cerrarse (hz:fefe1a4f:D4).
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/team/invitations`, { timeout: 15_000 })
    return response.data
  },

  // Cancel invitation
  async cancelInvitation(venueId: string, invitationId: string): Promise<{ message: string }> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/team/invitations/${invitationId}`)
    return response.data
  },

  // Resend invitation
  async resendInvitation(venueId: string, invitationId: string): Promise<{ message: string }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/team/invitations/${invitationId}/resend`)
    return response.data
  },
}

export default teamService
