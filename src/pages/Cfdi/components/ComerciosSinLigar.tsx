import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import type { ComerciosSinLigar as Datos } from '@/services/cfdi.service'

/** Qué se dice de los comercios sin ligar, según lo que el SERVIDOR haría hoy con sus ventas (es lo mismo para todos). */
function queUsan({ motivo, autofactura }: Datos) {
  if (motivo === 'VARIOS_RFC') return { etiqueta: 'badgeSeveralRfc', texto: 'severalRfc' }
  if (motivo === 'FACTURACION_APAGADA') return { etiqueta: 'badgeOff', texto: 'off' }
  return { etiqueta: 'badge', texto: autofactura ? 'withQr' : 'withoutQr' }
}

/**
 * hz:0e700fcf:D1: los comercios que nadie ha agregado en Facturación (una terminal nueva). Antes no salían por ningún lado y sus ventas
 * dejaban de facturarse sin aviso.
 */
export function ComerciosSinLigar({ datos, hayGlobal }: { datos: Datos; hayGlobal: boolean }) {
  const { t } = useTranslation('cfdi')
  const { etiqueta, texto } = queUsan(datos)
  return (
    <div
      data-testid="comercios-sin-ligar"
      className={`rounded-xl border p-5 ${datos.motivo === 'VARIOS_RFC' ? 'border-amber-500/30 bg-amber-500/10' : 'border-input bg-card'}`}
    >
      <div className="mb-2 flex flex-col-reverse items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
        <ul className="min-w-0 space-y-1">
          {datos.comercios.map(c => (
            <li key={`${c.kind}:${c.id}`} className="font-medium break-words">
              {c.nombre}
            </li>
          ))}
        </ul>
        <Badge variant="outline" className="shrink-0">
          {t(`merchants.unlinked.${etiqueta}`)}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">{t(`merchants.unlinked.${texto}`)}</p>
      {hayGlobal && datos.motivo === null && <p className="mt-1 text-sm text-muted-foreground">{t('merchants.unlinked.notInGlobal')}</p>}
    </div>
  )
}
