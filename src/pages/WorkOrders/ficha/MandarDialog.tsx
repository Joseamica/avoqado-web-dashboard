import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { FichaVista } from '@/types/workOrder'
import type { Mensaje } from '../acciones'

/** `wa.me` con el mensaje escrito. Diez dígitos solos son de México; con lada, van como están. Sin un número entero, WhatsApp pregunta a quién. */
function enlaceDeWhatsApp(telefono: string | null, mensaje: string) {
  const digitos = telefono?.replace(/\D/g, '') ?? ''
  const numero = digitos.length === 10 && !telefono!.trim().startsWith('+') ? `52${digitos}` : digitos.length > 10 ? digitos : ''
  return { numero, href: `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}` }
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
  const { numero, href } = enlaceDeWhatsApp(customer.phone, texto)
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
        {!numero && <p className="text-sm text-muted-foreground">{t('detail.share.noPhone')}</p>}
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
            <a href={href} target="_blank" rel="noopener noreferrer" data-tour="work-order-whatsapp">
              <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              {t('detail.share.whatsapp')}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
