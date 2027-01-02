import type { User } from '@/types'

/**
 * Los negocios de los que es DUEÑA: la misma regla que el SERVIDOR (`esDuenoDeLaOrganizacion`), su membresía de organización OWNER
 * (`user.organizationMemberships`, que trae sólo las vigentes). Ser OWNER de una sucursal manda en ESA sucursal: no abre las demás ni las
 * pantallas del negocio (founder, 2-ene-2027, hz:0817eb11:D2). Al SUPERADMIN, que entra a todos, lo aparta quien pregunta.
 */
export function negociosPropios(user: Pick<User, 'organizationMemberships'> | null | undefined): Set<string> {
  return new Set(user?.organizationMemberships?.filter(m => m.role === 'OWNER').map(m => m.organizationId))
}

/** ¿Esta persona abre y cambia lo de TODA la organización? Su dueña o un superadmin, como en el SERVIDOR (`requireOrgOwner`). */
export function isOrganizationOwner(
  user: Pick<User, 'role' | 'organizationMemberships'> | null | undefined,
  organizationId: string | null | undefined,
): boolean {
  if (user?.role === 'SUPERADMIN') return true
  return !!organizationId && negociosPropios(user).has(organizationId)
}

/**
 * ¿Esta persona del equipo es Propietario del NEGOCIO? (hz:4ee4657b:D1) No lo dice el rol que tenga en una sucursal. La invitada que
 * todavía no acepta ya trae su registro, pero con la cuenta apagada: no cuenta. Un SERVIDOR anterior no manda los campos: no.
 */
export function esPropietarioDelNegocio(persona: { orgRole?: string | null; accountActive?: boolean }): boolean {
  return persona.orgRole === 'OWNER' && persona.accountActive !== false
}
