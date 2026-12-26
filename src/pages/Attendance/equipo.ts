import { teamService, type TeamMember } from '@/services/team.service'

/**
 * Todo el equipo de la sucursal, para los turnos y «Agregar checada». El servidor limita `pageSize` a 100 (visto en
 * /full-testing: 200 daba 400): se pide por páginas hasta traerlo completo — una lista con la mitad del personal miente.
 */
export const equipoCompleto = (venueId: string) => ({
  queryKey: ['team', venueId, 'shift-planner'],
  queryFn: async (): Promise<{ data: TeamMember[] }> => {
    const first = await teamService.getTeamMembers(venueId, 1, 100)
    const all = [...first.data]
    const totalPages = first.meta?.totalPages ?? 1
    for (let page = 2; page <= totalPages; page++) {
      const next = await teamService.getTeamMembers(venueId, page, 100)
      all.push(...next.data)
    }
    return { data: all }
  },
})
