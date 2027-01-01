import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ComercioSinLigar, Emisor } from '@/services/cfdi.service'
import { selloVigente } from './facturaGlobalUi'

/**
 * hz:0e700fcf:D1: los comercios que nadie ha agregado en Facturación (una terminal nueva). Antes no salían por ningún lado y sus ventas
 * dejaban de facturarse sin aviso.
 *
 * A propósito NO dice si hoy facturan o si su ticket ofrece el QR: eso lo decide el SERVIDOR en cada venta (sello, mes, interruptores), y
 * una segunda versión de esa regla aquí acababa contradiciéndolo (Codex código r2). Dice que van igual que el negocio, y pide lo único
 * que el dueño tiene que hacer: elegir el RFC cuando hay varios.
 *
 * hz:9d7aece9:D3: de la factura global sí dice cómo están, porque es un interruptor y no una venta. Si no entran, un botón lo lleva al
 * interruptor; y si Avoqado ya la emite con otras ventas, sale en ámbar.
 */
export function ComerciosSinLigar({
  comercios,
  emisor,
  globalPrendida,
  onIncluirEnLaGlobal,
}: {
  comercios: ComercioSinLigar[]
  /** El RFC del negocio, cuando es uno solo; con varios, nada. */
  emisor?: Emisor
  /** Avoqado ya emite la global con otras ventas del negocio: un comercio agregado, o lo cobrado fuera de la terminal. */
  globalPrendida: boolean
  onIncluirEnLaGlobal: () => void
}) {
  const { t } = useTranslation('cfdi')
  const variosRfc = !emisor
  const noEntran = emisor?.globalDelNegocio === false
  const sePierden = noEntran && globalPrendida
  const deLaGlobal =
    emisor?.globalDelNegocio === undefined // varios RFC, o un SERVIDOR anterior
      ? 'notInGlobal'
      : emisor.globalDelNegocio
        ? selloVigente(emisor)
          ? 'inGlobal'
          : 'inGlobalWithoutCsd'
        : sePierden
          ? 'globalWithoutThem'
          : 'globalOff'
  const lineas = [
    t(`merchants.unlinked.${variosRfc ? 'severalRfc' : 'sameAsBusiness'}`),
    ...(variosRfc ? [t('merchants.unlinked.addBelow')] : []),
    t(`merchants.unlinked.${deLaGlobal}`),
  ]
  return (
    <div
      data-testid="comercios-sin-ligar"
      className={`rounded-xl border p-5 ${variosRfc || sePierden ? 'border-amber-500/30 bg-amber-500/10' : 'border-input bg-card'}`}
    >
      <div className="mb-2 flex flex-col-reverse items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
        <ul className="min-w-0 space-y-1">
          {comercios.map(c => (
            <li key={`${c.kind}:${c.id}`} className="font-medium break-words">
              {c.nombre}
              {c.enUso === false && <span className="font-normal text-muted-foreground"> {t('merchants.unlinked.notInUse')}</span>}
            </li>
          ))}
        </ul>
        <Badge variant="outline" className="shrink-0">
          {t(`merchants.unlinked.${variosRfc ? 'badgeSeveralRfc' : 'badge'}`)}
        </Badge>
      </div>
      <div className="space-y-1 text-sm text-muted-foreground">
        {lineas.map(l => (
          <p key={l}>{l}</p>
        ))}
      </div>
      {noEntran && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onIncluirEnLaGlobal}>
          {t('merchants.unlinked.includeButton')}
        </Button>
      )}
    </div>
  )
}
