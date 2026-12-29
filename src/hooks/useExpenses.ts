import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import {
  createExpense,
  generateExpensePolicies,
  getDiot,
  getExpenses,
  importExpenseXml,
  markExpensePaid,
  porQueNoEsDeducible,
  expenseKeys,
  type DiotResponse,
  type ExpensePaymentStatus,
  type NewExpense,
} from '@/services/fiscal/expense.service'
import { ivaCashflowKeys } from '@/services/fiscal/ivaFlujo.service'

/**
 * Vuelve a pedir estos reportes. Primero se cancela lo que venía en camino, que traería lo de antes y quedaría como bueno. Va en
 * `onSettled`, también si falla: otra persona pudo guardarlo, o se perdió la respuesta (hz:5c5a6715:D1).
 */
export async function volverAPedir(queryClient: QueryClient, llaves: readonly QueryKey[]) {
  await Promise.all(llaves.map(queryKey => queryClient.cancelQueries({ queryKey })))
  llaves.forEach(queryKey => queryClient.invalidateQueries({ queryKey }))
}

/** Un gasto cambió: la lista, la DIOT y el IVA del mes, siempre juntos. */
const refrescarGastos = (queryClient: QueryClient) => volverAPedir(queryClient, [expenseKeys.all, ivaCashflowKeys.all])

/** Buzón de gastos del venue activo, por páginas. `enabled:false` desde el teaser (paywall). */
export function useExpenses(filters: { period?: string; paymentStatus?: ExpensePaymentStatus; proveedorRfc?: string } = {}, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useInfiniteQuery({
    queryKey: expenseKeys.list(venueId, filters as Record<string, string | undefined>),
    queryFn: ({ pageParam }) => getExpenses(venueId!, { ...filters, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ultima => ultima.nextCursor ?? undefined,
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
    retry: 1,
    refetchOnWindowFocus: false, // releería todas las páginas abiertas
  })
}

/** Registra un gasto / CFDI recibido. Permiso accounting:manage. */
export function useCreateExpense() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: (expense: NewExpense) => createExpense(venueId!, expense),
    onSettled: () => void refrescarGastos(queryClient),
    onSuccess: created => {
      toast({ title: t('expenses.toast.created') })
      // Sugerencia por monto (decisión: "sugerir, confirmar a mano"): parece inversión → invitar a Activos fijos.
      if (created.fixedAssetSuggestion) {
        toast({ title: t('expenses.toast.fixedAssetHintTitle'), description: t('expenses.toast.fixedAssetHint') })
      }
    },
    onError: (err: any) => {
      toast({ title: t('expenses.toast.createError'), description: err?.response?.data?.message ?? err?.message ?? '', variant: 'destructive' })
    },
  })
}

/** Importa un gasto desde el XML de un CFDI recibido. Permiso accounting:manage. */
export function useImportExpenseXml() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: (xml: string) => importExpenseXml(venueId!, xml),
    onSettled: () => void refrescarGastos(queryClient),
    onSuccess: gasto => {
      const porQue = porQueNoEsDeducible(gasto.formaPago ?? '', gasto.categoria, gasto.totalCents)
      const aviso =
        gasto.paymentStatus === 'PAID' ? porQue && `expenses.formaPago.${porQue}` : gasto.metodoPago === 'PUE' && 'expenses.toast.importedUnpaid'
      toast({ title: t('expenses.toast.imported'), description: aviso ? t(aviso) : undefined })
    },
    onError: (err: any) => {
      toast({
        title: t('expenses.toast.importError'),
        description: err?.response?.data?.message ?? err?.message ?? '',
        variant: 'destructive',
        duration: 20000, // trae datos que hay que copiar (el tipo de cambio de una factura en otra moneda)
      })
    },
  })
}

/** Postea las pólizas de gasto del periodo. Permiso accounting:manage. */
export function useGenerateExpensePolicies() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: (period?: string) => generateExpensePolicies(venueId!, period),
    onSuccess: r => {
      void refrescarGastos(queryClient)
      queryClient.invalidateQueries({ queryKey: ['journal'] })
      if (r.missingMappings.length > 0) {
        toast({ title: t('expenses.toast.generateMapping'), description: r.missingMappings.join(', '), variant: 'destructive' })
      } else if (r.posted === 0) {
        toast({ title: t('expenses.toast.generateNone', { already: r.alreadyPosted }) })
      } else {
        toast({ title: t('expenses.toast.generated', { posted: r.posted }) })
      }
    },
    onError: (err: any) => {
      // Unas pólizas pudieron salir y otras no.
      queryClient.invalidateQueries({ queryKey: expenseKeys.all })
      queryClient.invalidateQueries({ queryKey: ['journal'] })
      toast({ title: t('expenses.toast.generateError'), description: err?.response?.data?.message ?? err?.message ?? '', variant: 'destructive' })
    },
  })
}

/** Marca un gasto como pagado (cash-basis). Permiso accounting:manage. */
export function useMarkExpensePaid() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('reports')

  return useMutation({
    mutationFn: async ({ expenseId, fechaPago, formaPago }: { expenseId: string; fechaPago: string; formaPago: string }) => {
      const r = await markExpensePaid(venueId!, expenseId, fechaPago, formaPago)
      // El SERVIDOR contesta 200 aunque no lo haya marcado (falta la cuenta contable, o el gasto ya no está).
      if (!r.marked && !r.alreadyPaid) throw new Error(r.missingMappings.length > 0 ? t('expenses.toast.generateMapping') : '')
      return r
    },
    onSettled: () => void refrescarGastos(queryClient),
    onSuccess: r => {
      queryClient.invalidateQueries({ queryKey: ['journal'] })
      toast({ title: t(r.marked ? 'expenses.toast.markedPaid' : 'expenses.toast.alreadyPaid') })
    },
    onError: (err: any) => {
      toast({ title: t('expenses.toast.markPaidError'), description: err?.response?.data?.message ?? err?.message ?? '', variant: 'destructive' })
    },
  })
}

/** DIOT del periodo. `enabled:false` desde el teaser (paywall). */
export function useDiot(period: string, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery<DiotResponse>({
    queryKey: expenseKeys.diot(venueId, period),
    queryFn: () => getDiot(venueId!, period),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
  })
}
