import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { useGlobalPeriodos } from '@/hooks/use-cfdi'
import type { Emisor, MerchantConfig } from '@/services/cfdi.service'
import { AvisoSemanaDeDosMeses, rangoFiscal, selloVigente } from './facturaGlobalUi'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * Prender o sacar un comercio de la factura global. hz:9d7aece9:D3: con un solo RFC la casilla mueve también a los que nadie ha agregado (una
 * terminal nueva): sin ella, quien prendía la global perdía las ventas de la siguiente terminal sin aviso, y quien la apagaba las seguía
 * declarando.
 */
export function GlobalDelComercioDialog({
  config,
  nombre,
  emisor,
  conCasilla,
  sinLigar,
  esElUnicoEnLaGlobal,
  guardando,
  onGuardar,
  onClose,
}: {
  config: MerchantConfig
  nombre: string
  emisor?: Emisor
  /** Hay un solo RFC y lo del negocio todavía no está como quedará este comercio. */
  conCasilla: boolean
  /** Nombres de los que nadie ha agregado. */
  sinLigar: string[]
  /**
   * Ningún otro comercio de este RFC está en la global: quien lo prende la está estrenando, y quien lo saca casi siempre quiere que Avoqado ya
   * no la emita. Con otro ya dentro, dejar fuera a los demás fue decisión suya y la casilla no la cambia sola.
   */
  esElUnicoEnLaGlobal: boolean
  guardando: boolean
  onGuardar: (cambio: { includeInGlobal: boolean; globalDelNegocio?: boolean }) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation('cfdi')
  const { venueTimezone } = useVenueDateTime()
  const prender = !config.includeInGlobal
  const textos = prender ? 'merchants.confirmGlobal' : 'merchants.leaveGlobal'
  const [tambienLosDemas, setTambienLosDemas] = useState(esElUnicoEnLaGlobal)

  const csdActivo = selloVigente(emisor)
  const { data } = useGlobalPeriodos(emisor?.id ?? null, { enabled: prender && csdActivo })
  const enCurso = data?.enCurso && rangoFiscal(data.enCurso.desde, data.enCurso.hasta, i18n.language, venueTimezone)

  return (
    <AlertDialog open onOpenChange={abierto => !abierto && !guardando && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${textos}.title`, { nombre })}</AlertDialogTitle>
          <AlertDialogDescription>{t(`${textos}.description`)}</AlertDialogDescription>
        </AlertDialogHeader>

        {conCasilla && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-input p-3 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={tambienLosDemas}
              disabled={guardando}
              onCheckedChange={v => setTambienLosDemas(v === true)}
            />
            <span className="min-w-0 break-words">
              {sinLigar.length > 0 ? t(`${textos}.alsoRestNamed`, { nombres: sinLigar.join(', ') }) : t(`${textos}.alsoRest`)}
            </span>
          </label>
        )}

        <div className="space-y-2 text-sm text-muted-foreground empty:hidden">
          {prender && !config.facturacionEnabled && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-foreground">{t(`${textos}.invoicingOff`)}</p>
          )}
          {prender && (
            <p>
              {!csdActivo
                ? t(`${textos}.withoutCsd`)
                : enCurso
                  ? t(`${textos}.startsWith`, { period: enCurso })
                  : t(`${textos}.startsWithCurrent`)}
            </p>
          )}
          {prender && <AvisoSemanaDeDosMeses periodicidad={emisor?.globalPeriodicity} />}
          {!prender && emisor?.includeOffTerminalSalesInGlobal && <p>{t(`${textos}.offTerminalStays`)}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={guardando}>{t(`${textos}.cancel`)}</AlertDialogCancel>
          <AlertDialogAction
            disabled={guardando}
            onClick={e => {
              e.preventDefault() // se cierra al terminar, con la lista ya al día
              onGuardar({ includeInGlobal: prender, ...(conCasilla && tambienLosDemas ? { globalDelNegocio: prender } : {}) })
            }}
          >
            {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t(`${textos}.confirm`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
