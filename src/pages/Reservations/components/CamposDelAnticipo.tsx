import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { MONTO_VALIDO } from '@/pages/StaffPay/rangos'
import { Currency } from '@/utils/currency'

export const ANTICIPO_EN_BLANCO = { importe: '', revisado: false, porWhatsApp: true }
export type AnticipoCapturado = typeof ANTICIPO_EN_BLANCO

export const importeValido = (importe: string, minimo: number, maximo: number) =>
  MONTO_VALIDO.test(importe) && Number(importe) >= minimo && Number(importe) <= maximo

interface CamposDelAnticipoProps {
  capturado: AnticipoCapturado
  onCambio: (capturado: AnticipoCapturado) => void
  minimo: number
  maximo: number
  conTelefono: boolean
  ocupado: boolean
  importeRef?: Ref<HTMLInputElement>
}

/** hz:0e9fdf20:D1: cuánto se pide y cómo se manda. Es lo mismo en la ficha y al crear la cita. */
export function CamposDelAnticipo({ capturado, onCambio, minimo, maximo, conTelefono, ocupado, importeRef }: CamposDelAnticipoProps) {
  const { t } = useTranslation('reservations')
  const { importe, revisado, porWhatsApp } = capturado
  const mal = revisado && !importeValido(importe, minimo, maximo)
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="anticipo-importe">{t('detail.prepayment.amount')}</Label>
        <Input
          id="anticipo-importe"
          ref={importeRef}
          className="h-12 text-base"
          inputMode="decimal"
          autoComplete="off"
          value={importe}
          onChange={e => onCambio({ ...capturado, importe: e.target.value.trim(), revisado: false })}
          onBlur={() => onCambio({ ...capturado, revisado: importe !== '' })}
          disabled={ocupado}
          aria-invalid={mal}
          aria-describedby="anticipo-importe-ayuda"
          data-tour="reservation-prepayment-amount"
        />
        <div id="anticipo-importe-ayuda" className="text-xs">
          {mal ? (
            <p role="alert" className="text-destructive">
              {t('detail.prepayment.invalidAmount', { min: Currency(minimo), max: Currency(maximo) })}
            </p>
          ) : (
            <p className="text-muted-foreground">{t('detail.prepayment.max', { amount: Currency(maximo) })}</p>
          )}
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="anticipo-whatsapp">{t('detail.prepayment.sendWhatsApp')}</Label>
          <Switch
            id="anticipo-whatsapp"
            checked={porWhatsApp && conTelefono}
            onCheckedChange={valor => onCambio({ ...capturado, porWhatsApp: valor })}
            disabled={!conTelefono || ocupado}
            data-tour="reservation-prepayment-whatsapp"
          />
        </div>
        {!conTelefono && <p className="text-xs text-muted-foreground">{t('detail.prepayment.noPhone')}</p>}
      </div>
    </>
  )
}
