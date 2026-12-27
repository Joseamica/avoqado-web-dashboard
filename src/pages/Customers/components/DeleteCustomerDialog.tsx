/**
 * «Eliminar cliente» (hz:575c6f3a:D1). Como Square: dice qué pasa y qué pierde (con sus números) y pide marcar que se entiende antes
 * de eliminar. Como Toast y Lightspeed: si trae algo suyo pendiente (saldo a favor, paquete, cuenta abierta, reserva), no deja y
 * dice qué resolver. El SERVIDOR vuelve a revisar todo al confirmar: si algo cambió en medio, contesta con los frenos y se pintan aquí.
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Loader2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useToast } from '@/hooks/use-toast'
import customerService, { type FrenoDeEliminacion } from '@/services/customer.service'

interface Props {
  venueId: string
  customerId: string
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}

export function DeleteCustomerDialog({ venueId, customerId, name, open, onOpenChange, onDeleted }: Props) {
  const { t } = useTranslation('customers')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [entendido, setEntendido] = useState(false)
  const [frenosDelServidor, setFrenosDelServidor] = useState<FrenoDeEliminacion[] | null>(null)

  useEffect(() => {
    if (!open) {
      setEntendido(false)
      setFrenosDelServidor(null)
    }
  }, [open])

  const preview = useQuery({
    queryKey: ['customer-deletion-preview', venueId, customerId],
    queryFn: () => customerService.getDeletionPreview(venueId, customerId),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    // Sin red la consulta no se queda «pausada» con el reloj girando: falla y la ventana lo dice (Codex código r1 #9).
    networkMode: 'always',
  })

  const borrar = useMutation({
    mutationFn: () => customerService.deleteCustomer(venueId, customerId),
    onSuccess: () => {
      toast({ title: t('toasts.deleteSuccess') })
      queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customer-stats', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customer', venueId, customerId] })
      queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customers-awaiting-approval', venueId] })
      // Los buscadores que la ofrecen en otras pantallas (reservas, grupos): Codex código r2 #4.
      queryClient.invalidateQueries({ queryKey: ['customers-search', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customers-for-group', venueId] })
      queryClient.invalidateQueries({ queryKey: ['group-customers', venueId] })
      onOpenChange(false)
      onDeleted()
    },
    onError: (error: any) => {
      const frenos = error?.response?.data?.details?.frenos
      if (error?.response?.data?.code === 'CUSTOMER_HAS_PENDING' && Array.isArray(frenos)) {
        setFrenosDelServidor(frenos)
        return
      }
      toast({ title: t('delete.error'), description: error?.response?.data?.message || t('toasts.error'), variant: 'destructive' })
    },
  })

  const frenos = frenosDelServidor ?? preview.data?.frenos ?? []
  const perdidas = preview.data
    ? [
        preview.data.puntos > 0 && t('delete.losesPoints', { count: preview.data.puntos }),
        preview.data.sellos > 0 && t('delete.losesStamps', { count: preview.data.sellos }),
        preview.data.premios > 0 && t('delete.losesRewards', { count: preview.data.premios }),
      ].filter(Boolean)
    : []

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{frenos.length > 0 ? t('delete.blockedTitle', { name }) : t('delete.title')}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              {preview.isLoading && (
                <p className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t('delete.checking')}
                </p>
              )}
              {preview.isError && !frenosDelServidor && <p className="text-destructive">{t('delete.previewError')}</p>}
              {frenos.length > 0 && (
                <>
                  <p>{t('delete.blockedIntro')}</p>
                  <ul className="space-y-2">
                    {frenos.map(f => (
                      <li key={f.texto} className="flex gap-2 text-foreground">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        <span>{f.texto}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {preview.data && frenos.length === 0 && (
                <>
                  <p>{t('delete.question', { name })}</p>
                  <ul className="list-disc space-y-1 pl-5">
                    <li>{t('delete.consequenceList')}</li>
                    <li>{t('delete.consequenceContact')}</li>
                    {perdidas.length > 0 && (
                      <li className="text-foreground">{t('delete.consequenceLoyalty', { list: perdidas.join(', ') })}</li>
                    )}
                    <li>{t('delete.consequenceHistory')}</li>
                  </ul>
                  <label className="flex cursor-pointer items-start gap-2 pt-1 text-foreground">
                    <Checkbox checked={entendido} onCheckedChange={v => setEntendido(v === true)} className="mt-0.5" />
                    <span>{t('delete.understand')}</span>
                  </label>
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{frenos.length > 0 ? t('delete.close') : t('delete.cancel')}</AlertDialogCancel>
          {frenos.length === 0 && (
            <Button variant="destructive" onClick={() => borrar.mutate()} disabled={!preview.data || !entendido || borrar.isPending}>
              {borrar.isPending ? t('delete.deleting') : t('delete.confirm')}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
