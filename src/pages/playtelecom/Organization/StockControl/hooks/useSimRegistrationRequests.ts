import { useQuery, useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { toast } from '@/hooks/use-toast'
import api from '@/api'

export interface SimRegRequestItem {
  id: string
  serialNumber: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DUPLICATE'
  rejectionReason: string | null
}
export interface SimRegRequest {
  id: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PARTIAL'
  createdAt: string
  items: SimRegRequestItem[]
  requestedBy: { id: string; firstName: string | null; lastName: string | null } | null
  registeredFromVenue: { id: string; name: string } | null
  proposedCategory: { id: string; name: string } | null
  /** Totales de la solicitud completa; `items` trae sólo las SIMs ya cargadas. */
  totalSims?: number
  pendingSims?: number
}

// Un SERVIDOR que aún no pagina contesta la lista completa: se toma como una sola página.
type RequestsPage = SimRegRequest[] | { requests: SimRegRequest[]; nextCursor: string | null }

/** Una solicitud grande llega repartida en varias páginas: se junta por `id`. */
function joinPages({ pages }: InfiniteData<RequestsPage>): SimRegRequest[] {
  const byId = new Map<string, SimRegRequest>()
  for (const request of pages.flatMap(p => (Array.isArray(p) ? p : p.requests))) {
    byId.set(request.id, { ...request, items: [...(byId.get(request.id)?.items ?? []), ...request.items] })
  }
  return [...byId.values()]
}

export function useSimRegistrationRequests(orgId: string | undefined) {
  return useInfiniteQuery({
    queryKey: ['sim-registration-requests', orgId],
    queryFn: async ({ pageParam }) => {
      const { data } = await api.get(`/api/v1/dashboard/organizations/${orgId}/sim-registration-requests`, {
        params: { cursor: pageParam, limit: 50 },
      })
      return data.data as RequestsPage
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: RequestsPage) => (Array.isArray(last) ? undefined : (last.nextCursor ?? undefined)),
    select: joinPages,
    enabled: !!orgId,
    // Recargar cuesta una petición por página cargada y la ruta topa en 60 por minuto.
    staleTime: 30_000,
    // Con una sola página sí se recarga al volver a la ventana (es una petición).
    refetchOnWindowFocus: query => (query.state.data?.pages.length ?? 0) <= 1,
    retry: 1,
  })
}

export function useSimRegistrationRequestsCount(orgId: string | undefined) {
  return useQuery({
    queryKey: ['sim-registration-requests-count', orgId],
    queryFn: async () => {
      const { data } = await api.get(`/api/v1/dashboard/organizations/${orgId}/sim-registration-requests/count`)
      return (data.data?.count ?? 0) as number
    },
    enabled: !!orgId,
    staleTime: 15_000,
  })
}

export function useApproveSimRegistration(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (vars: { requestId: string; categoryId: string; serialNumbers?: string[] }) => {
      const { data } = await api.post(`/api/v1/dashboard/organizations/${orgId}/sim-registration-requests/${vars.requestId}/approve`, {
        categoryId: vars.categoryId,
        serialNumbers: vars.serialNumbers,
      })
      return data.data
    },
    onSuccess: () => {
      toast({ title: 'Solicitud aprobada' })
      qc.invalidateQueries({ queryKey: ['org-stock-control', orgId] })
      // Se devuelve la promesa: la fila sigue apagada hasta que la lista esté al día.
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['sim-registration-requests', orgId] }),
        qc.invalidateQueries({ queryKey: ['sim-registration-requests-count', orgId] }),
      ])
    },
    onError: (err: any) => toast({ title: err?.response?.data?.message ?? 'Error al aprobar', variant: 'destructive' }),
  })
}

export function useRejectSimRegistration(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (vars: { requestId: string; reason: string; serialNumbers?: string[] }) => {
      const { data } = await api.post(`/api/v1/dashboard/organizations/${orgId}/sim-registration-requests/${vars.requestId}/reject`, {
        reason: vars.reason,
        serialNumbers: vars.serialNumbers,
      })
      return data.data
    },
    onSuccess: () => {
      toast({ title: 'Solicitud rechazada' })
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['sim-registration-requests', orgId] }),
        qc.invalidateQueries({ queryKey: ['sim-registration-requests-count', orgId] }),
      ])
    },
    onError: (err: any) => toast({ title: err?.response?.data?.message ?? 'Error al rechazar', variant: 'destructive' }),
  })
}
