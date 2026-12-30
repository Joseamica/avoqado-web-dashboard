import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import {
  createJournalEntry,
  generatePolicies,
  getJournal,
  journalKeys,
  type JournalResponse,
  type NewEntry,
} from '@/services/fiscal/journalEntry.service'

/** Libro diario del venue activo. `enabled:false` desde el teaser (paywall). */
export function useJournal(period?: string, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery<JournalResponse>({
    queryKey: journalKeys.list(venueId, period),
    queryFn: () => getJournal(venueId!, period),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
  })
}

/** Crea una póliza manual. Permiso accounting:manage. */
export function useCreateJournalEntry() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: (entry: NewEntry) => createJournalEntry(venueId!, entry),
    onSuccess: data => {
      queryClient.invalidateQueries({ queryKey: journalKeys.all })
      toast({ title: t('journal.toast.created', { folio: data.folio }) })
    },
    onError: (err: any) => {
      toast({
        title: t('journal.toast.createError'),
        description: err?.response?.data?.message ?? err?.message ?? '',
        variant: 'destructive',
      })
    },
  })
}

/** Posteo automático: genera las pólizas del periodo desde los pagos. Permiso accounting:manage. */
export function useGeneratePolicies() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: (period?: string) => generatePolicies(venueId!, period),
    onSuccess: r => {
      queryClient.invalidateQueries({ queryKey: journalKeys.all })
      // D24: lo que espera su comisión no se postea todavía; se dice para que nadie lo dé por perdido.
      const pendientes = r.pendientesDeCosto ?? 0
      const detenidos = r.costoSinCalcular ?? 0
      const esperan =
        pendientes > 0
          ? [
              t('journal.toast.generateWaitingFee', { count: pendientes }),
              ...(detenidos > 0 ? [t('journal.toast.generateStuckFee', { count: detenidos })] : []),
            ].join(' ')
          : undefined
      // D16: un pedido cancelado cuya póliza usa una cuenta ya inactiva no se anula (se anula con las mismas cuentas): se dice cuál.
      // El catálogo no tiene botón para reactivarla, así que el texto pide a soporte; al volver a generar se anula solo.
      const sinAnular = r.espejosPendientesPorCuentaInactiva
      const descripcion =
        [
          esperan,
          sinAnular && t('journal.toast.generateInactiveAccount', { count: sinAnular.pendientes, cuentas: sinAnular.cuentas.join(', ') }),
        ]
          .filter(Boolean)
          .join(' ') || undefined
      if (r.missingMappings.length > 0) {
        toast({ title: t('journal.toast.generateMapping'), description: t('accountMapping.comoAsignar'), variant: 'destructive' })
      } else if (r.posted === 0) {
        toast({ title: t('journal.toast.generateNone', { already: r.alreadyPosted }), description: descripcion })
      } else {
        toast({ title: t('journal.toast.generated', { posted: r.posted }), description: descripcion })
      }
    },
    onError: (err: any, period) => {
      const data = err?.response?.data
      toast({
        title: t('journal.toast.generateError'),
        // D14: el mes cerrado se dice en el idioma del panel (el servidor lo manda en español).
        description:
          data?.code === 'CONTABILIDAD_PERIODO_CERRADO' && period
            ? t('journal.toast.generatePeriodClosed', { period })
            : (data?.message ?? err?.message ?? ''),
        variant: 'destructive',
      })
    },
  })
}
