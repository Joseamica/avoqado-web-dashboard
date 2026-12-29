import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { journalKeys } from '@/services/fiscal/journalEntry.service'
import { closePeriod, getPeriodLocks, periodLockKeys, reopenPeriod, type PeriodLockResult, type PeriodLocksResponse } from '@/services/fiscal/periodLock.service'

/** Candados de periodo del venue activo. `enabled:false` desde el teaser (paywall). */
export function usePeriodLocks(options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery<PeriodLocksResponse>({
    queryKey: periodLockKeys.list(venueId),
    queryFn: () => getPeriodLocks(venueId!),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
  })
}

/** Sin RFC el SERVIDOR contesta 200 sin cerrar ni reabrir nada: es un error, no un «listo». */
function exigirRfc(r: PeriodLockResult, t: (key: string) => string): PeriodLockResult {
  if (r.needsFiscalSetup) throw new Error(t('periodLock.toast.needsFiscalSetup'))
  return r
}

/** Lo que contestó el SERVIDOR se ve al momento: si la relectura tarda o falla, la tarjeta no sigue ofreciendo lo que ya se hizo. */
function anotar(queryClient: QueryClient, venueId: string | null, { period, status }: PeriodLockResult, reason?: string) {
  if (!status) return
  queryClient.setQueryData<PeriodLocksResponse>(
    periodLockKeys.list(venueId),
    d =>
      d && {
        ...d,
        locks: [
          ...d.locks.filter(l => l.period !== period),
          { period, status, reason: reason ?? null, closedAt: new Date().toISOString(), reopenedAt: null },
        ],
      },
  )
}

/** Cierra un periodo. Permiso accounting:manage. Invalida candados + diario (las pólizas se bloquean dentro). */
export function useClosePeriod() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: ({ period, reason }: { period: string; reason?: string }) =>
      closePeriod(venueId!, period, reason).then(r => {
        anotar(queryClient, venueId, exigirRfc(r, t), reason)
        return r
      }),
    onSuccess: r => {
      queryClient.invalidateQueries({ queryKey: periodLockKeys.all })
      queryClient.invalidateQueries({ queryKey: journalKeys.all })
      toast({ title: t('periodLock.toast.closed', { period: r.period }) })
    },
    onError: (err: any) => {
      toast({ title: t('periodLock.toast.error'), description: err?.response?.data?.message ?? err?.message ?? '', variant: 'destructive' })
    },
  })
}

/** Reabre un periodo cerrado (permite correcciones). Permiso accounting:manage. */
export function useReopenPeriod() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: ({ period, reason }: { period: string; reason?: string }) =>
      reopenPeriod(venueId!, period, reason).then(r => {
        anotar(queryClient, venueId, exigirRfc(r, t), reason)
        return r
      }),
    onSuccess: r => {
      queryClient.invalidateQueries({ queryKey: periodLockKeys.all })
      queryClient.invalidateQueries({ queryKey: journalKeys.all })
      toast({ title: t('periodLock.toast.reopened', { period: r.period }) })
    },
    onError: (err: any) => {
      toast({ title: t('periodLock.toast.error'), description: err?.response?.data?.message ?? err?.message ?? '', variant: 'destructive' })
    },
  })
}
