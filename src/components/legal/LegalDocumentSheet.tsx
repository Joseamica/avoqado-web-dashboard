/**
 * La hoja con el texto legal que se abre desde el enlace junto a la casilla del consentimiento.
 *
 * 🔴 SIN scroll forzado, a propósito (§4.1): el alta corta pide una casilla y ofrece el texto;
 * obligar a recorrer 4,000 palabras antes de poder marcarla no hace que nadie las lea, solo mete
 * fricción en el primer minuto del producto.
 */
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PrivacyDocument, TermsDocument } from './LegalDocumentContent'

export type LegalDocumentId = 'terms' | 'privacy'

interface LegalDocumentSheetProps {
  returnLabel?: string
  open: boolean
  document: LegalDocumentId
  onOpenChange: (open: boolean) => void
}

export function LegalDocumentSheet({ open, document, onOpenChange, returnLabel }: LegalDocumentSheetProps) {
  const { t } = useTranslation('setup')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hasTitle className="flex max-h-[85dvh] rounded-2xl w-[calc(100%-2rem)] max-w-2xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="px-5 sm:pl-0">
            {document === 'terms'
              ? t('consent.termsTitle', { defaultValue: 'Términos y Condiciones' })
              : t('consent.privacyTitle', { defaultValue: 'Aviso de Privacidad' })}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('consent.readOnly')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 max-h-[65dvh] overflow-y-auto pr-1 text-sm leading-relaxed text-muted-foreground">
          {document === 'terms' ? <TermsDocument /> : <PrivacyDocument />}
        </div>
        {returnLabel && (
          <DialogClose asChild>
            <Button type="button" className="h-12 w-full shrink-0 rounded-xl" data-tour="signup-return">
              {returnLabel}
            </Button>
          </DialogClose>
        )}
      </DialogContent>
    </Dialog>
  )
}
