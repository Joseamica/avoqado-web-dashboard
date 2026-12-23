import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'
import creditPackService from '@/services/creditPack.service'
import type { CreditPackPurchase } from '@/types/creditPack'
import { useVenueDateTime } from '@/utils/datetime'

import { palabrasDelPaquete, tiposDe } from './palabrasDelPaquete'

/**
 * hz:c222f6db:D2 · «Cambiar vencimiento» de un paquete ya comprado (Paquetes › Compras y ficha del cliente › Créditos). `purchase` es la
 * compra como se veía al abrir: si cambió después, el SERVIDOR lo rechaza en vez de pisarla. Repetir tras una duda no necesita llave: con la
 * fecha ya puesta contesta lo mismo.
 */
export function CambiarVencimiento({ venueId, purchase, onClose }: { venueId: string; purchase: CreditPackPurchase; onClose: () => void }) {
  const { t } = useTranslation('creditPacks')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { formatDate, formatDateISO } = useVenueDateTime()
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const [fecha, setFecha] = useState(() => (purchase.expiresAt ? formatDateISO(purchase.expiresAt) : ''))
  const [razon, setRazon] = useState('')
  const [enDuda, setEnDuda] = useState(false)
  const cliente = [purchase.customer?.firstName, purchase.customer?.lastName].filter(Boolean).join(' ')
  const hoy = formatDateISO(new Date())
  const tope = `${Number(hoy.slice(0, 4)) + 5}${hoy.slice(4)}`

  const guardar = useMutation({
    // Sin internet contesta al momento, en vez de quedarse «Guardando…» y salir solo al volver la red.
    networkMode: 'always',
    mutationFn: () =>
      creditPackService.changeExpiration(venueId, purchase.id, {
        expiresOn: fecha,
        reason: razon.trim(),
        lastSeenUpdatedAt: purchase.updatedAt!,
      }),
    onSuccess: ({ expiresAt, reservationsAfter }) => {
      toast({
        title: t('expiration.success', { date: formatDate(expiresAt) }),
        description: reservationsAfter > 0 ? t('expiration.reservationsAfter', { count: reservationsAfter }) : undefined,
      })
      onClose()
    },
    onError: (error: any) => {
      const sinSaber = sinRespuestaClara(error)
      setEnDuda(sinSaber)
      if (sinSaber) return
      const { code, message } = error.response?.data ?? {}
      toast({ title: tCommon('common.error'), description: message || t('toasts.error'), variant: 'destructive' })
      // La compra que enseña esta ventana ya no es la de ahora: se vuelve a abrir con la fecha nueva.
      if (code === 'CREDIT_PACK_EXPIRATION_CHANGED') onClose()
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customer-credits', venueId, purchase.customerId] })
    },
  })
  const enviar = () => conCandado(() => guardar.mutateAsync()).catch(() => undefined) // lo dice `onError`
  // En la duda se repite lo mismo aunque ya haya pasado la medianoche: el SERVIDOR lo reconoce si quedó, y si no, dice por qué no.
  const fechaSirve = enDuda || (fecha >= hoy && fecha <= tope)

  return (
    <Dialog open onOpenChange={() => !guardar.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('expiration.title')}</DialogTitle>
          <DialogDescription>{[cliente, purchase.creditPack.name].filter(Boolean).join(' · ')}</DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-3">
          <div>
            <Label htmlFor="vencimiento-fecha">{t('expiration.dateLabel')}</Label>
            <Input
              id="vencimiento-fecha"
              type="date"
              min={hoy}
              max={tope}
              value={fecha}
              onChange={e => setFecha(e.target.value)}
              disabled={guardar.isPending || enDuda}
              className="mt-1"
            />
            <p className="text-sm text-muted-foreground mt-1">
              {fecha && !fechaSirve ? t('expiration.outOfRange') : t('expiration.wholeDay')}
            </p>
            {purchase.daysFromFirstClass != null && (
              <p className="text-sm text-muted-foreground mt-1">
                {t('expiration.stopsFirstClass', palabrasDelPaquete(tiposDe(purchase.itemBalances)).reserva)}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="vencimiento-razon">{t('expiration.reasonLabel')}</Label>
            <Textarea
              id="vencimiento-razon"
              value={razon}
              maxLength={500}
              onChange={e => setRazon(e.target.value)}
              placeholder={t('expiration.reasonPlaceholder')}
              disabled={guardar.isPending || enDuda}
              className="mt-1"
            />
          </div>
          {enDuda && (
            <p role="status" className="text-sm font-medium">
              {t('expiration.enDuda')}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={guardar.isPending}>
            {t('expiration.cancel')}
          </Button>
          <Button onClick={enviar} disabled={guardar.isPending || !fechaSirve || !razon.trim()}>
            {guardar.isPending ? tCommon('common.saving') : t('expiration.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
