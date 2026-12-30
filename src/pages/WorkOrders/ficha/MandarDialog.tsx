import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { FichaVista } from '@/types/workOrder'
import type { Mensaje } from '../acciones'

/**
 * El número para `wa.me`, sólo si se sabe de quién es. De México: 10 dígitos, con su 52 o con el 521 de antes; también «+» y 10, como quedaron guardados
 * algunos sin su 52. De otro país, sólo con su «+». Lo demás no está completo, y vale más elegir el chat que escribirle a un desconocido.
 */
function numeroDe(telefono: string) {
  const digitos = telefono.replace(/\D/g, '')
  const mexico = /^(?:521?)?([2-9]\d{9})$/.exec(digitos)?.[1]
  if (mexico) return { numero: `52${mexico}`, dicho: `+52 ${mexico.replace(/(\d{2})(\d{4})/, '$1 $2 ')}` }
  if (/^\+[\d\s().-]+$/.test(telefono) && !digitos.startsWith('52') && digitos.length >= 8) return { numero: digitos, dicho: `+${digitos}` }
  return null
}

interface Props {
  ficha: FichaVista
  mensaje: Mensaje
  abierta: boolean
  onCerrar: () => void
}

/** La liga para el cliente: abre WhatsApp con el mensaje escrito o la copia. De aquí no sale nada solo. */
export function MandarDialog({ ficha: { customer, folio, link }, mensaje, abierta, onCerrar }: Props) {
  const { t } = useTranslation('workOrders')
  const [copiada, setCopiada] = useState<boolean | null>(null)
  if (!link) return null
  const texto = t(`detail.share.message.${mensaje}`, { name: customer.name, folio, link })
  const telefono = customer.phone?.trim()
  const destino = telefono ? numeroDe(telefono) : null
  const sinDestino = customer.contactoOculto?.telefono ? 'hiddenPhone' : telefono ? 'incompletePhone' : 'noPhone'
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopiada(true)
    } catch {
      setCopiada(false)
    }
  }
  return (
    <Dialog open={abierta} onOpenChange={abrir => !abrir && onCerrar()}>
      <DialogContent hasTitle>
        <DialogHeader>
          <DialogTitle>{t(mensaje === 'ready' ? 'detail.share.titleReady' : 'detail.share.title', { name: customer.name })}</DialogTitle>
          <DialogDescription>{t('detail.share.description')}</DialogDescription>
        </DialogHeader>
        <p className="break-words rounded-lg border border-input bg-muted/50 p-3 text-sm">{texto}</p>
        <p className="text-sm text-muted-foreground">
          {destino ? t('detail.share.to', { phone: destino.dicho }) : t(`detail.share.${sinDestino}`)}
        </p>
        {copiada === false && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="work-order-link">{t('detail.share.copyFailed')}</Label>
            <Input id="work-order-link" readOnly autoFocus value={link} onFocus={e => e.target.select()} />
          </div>
        )}
        <p role="status" className="text-sm font-medium">
          {copiada && t('detail.share.copied')}
        </p>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={() => void copiar()} data-tour="work-order-copy-link">
            {copiada ? <Check className="mr-2 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-2 h-4 w-4" aria-hidden="true" />}
            {t('detail.share.copy')}
          </Button>
          <Button asChild>
            <a
              href={`https://wa.me/${destino?.numero ?? ''}?text=${encodeURIComponent(texto)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ph-no-capture" // su dirección trae la liga, el nombre y el teléfono
              data-tour="work-order-whatsapp"
            >
              <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              {t('detail.share.whatsapp')}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
