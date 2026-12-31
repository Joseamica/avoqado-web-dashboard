import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import type { ComercioSinLigar } from '@/services/cfdi.service'

/**
 * hz:0e700fcf:D1: los comercios que nadie ha agregado en Facturación (una terminal nueva). Antes no salían por ningún lado y sus ventas
 * dejaban de facturarse sin aviso.
 *
 * A propósito NO dice si hoy facturan o si su ticket ofrece el QR: eso lo decide el SERVIDOR en cada venta (sello, mes, interruptores), y
 * una segunda versión de esa regla aquí acababa contradiciéndolo (Codex código r2). Dice que van igual que el negocio, y pide lo único
 * que el dueño tiene que hacer: elegir el RFC cuando hay varios.
 */
export function ComerciosSinLigar({
  comercios,
  variosRfc,
  hayLigados,
  hayGlobal,
}: {
  comercios: ComercioSinLigar[]
  variosRfc: boolean
  hayLigados: boolean
  hayGlobal: boolean
}) {
  const { t } = useTranslation('cfdi')
  const porSoporte = comercios.filter(c => !c.seAgrega).map(c => c.nombre)
  const lineas = [
    t(`merchants.unlinked.${variosRfc ? 'severalRfc' : 'sameAsBusiness'}`),
    !variosRfc && hayLigados && t('merchants.unlinked.qrRule'),
    variosRfc && porSoporte.length < comercios.length && t('merchants.unlinked.addBelow'),
    hayGlobal && t('merchants.unlinked.notInGlobal'),
    porSoporte.length > 0 && t('merchants.unlinked.bySupport', { nombres: porSoporte.join(', ') }),
  ].filter(Boolean)
  return (
    <div
      data-testid="comercios-sin-ligar"
      className={`rounded-xl border p-5 ${variosRfc ? 'border-amber-500/30 bg-amber-500/10' : 'border-input bg-card'}`}
    >
      <div className="mb-2 flex flex-col-reverse items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
        <ul className="min-w-0 space-y-1">
          {comercios.map(c => (
            <li key={`${c.kind}:${c.id}`} className="font-medium break-words">
              {c.nombre}
            </li>
          ))}
        </ul>
        <Badge variant="outline" className="shrink-0">
          {t(`merchants.unlinked.${variosRfc ? 'badgeSeveralRfc' : 'badge'}`)}
        </Badge>
      </div>
      <div className="space-y-1 text-sm text-muted-foreground">
        {lineas.map(l => (
          <p key={l as string}>{l}</p>
        ))}
      </div>
    </div>
  )
}
