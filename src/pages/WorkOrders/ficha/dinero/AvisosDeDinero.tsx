import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import type { useEnvioDeDinero } from './useEnvioDeDinero'

interface Props {
  envio: Pick<ReturnType<typeof useEnvioDeDinero>, 'enviando' | 'congelado' | 'error'>
  /** Con lo de antes no se afirma nada. `lectura` dice por qué. */
  vieja: boolean
  lectura: ReactNode
  /** Lo que salió mal ya se dice junto a su campo. */
  enSuCampo?: boolean
  /** Al releer, ya no se puede hacer. Con texto, es el porqué. */
  yaNo: boolean | string
  /** Eso no es un problema: no va en rojo. */
  neutro?: boolean
  /** Si cambió, cómo quedó. */
  ahora?: string
  /** De la que habla la ventana. Si al releer ya no es la que la persona vio al tocar, `ahora` sale sin que tenga que mandar nada. */
  cifra?: number
  /** Mientras espera en la terminal, el dinero no se mueve desde el panel: se ofrece quitarlo de ahí. Sin `onQuitar`, le falta el permiso. */
  terminal?: { espera: boolean; texto?: string; onQuitar?: () => void }
  /** En qué quedó lo que se cerró en duda. */
  recuerdo?: ReactNode
  /** Lo que se mandó y no se sabe si quedó: ya no se puede cambiar. */
  mandado?: (string | false | null | undefined)[]
}

/** Lo que dice arriba una ventana que mueve dinero. Una sola cosa: lo más grave que haya. */
export function AvisosDeDinero({ envio, vieja, lectura, enSuCampo, yaNo, neutro, ahora, cifra, terminal, recuerdo, mandado }: Props) {
  const { t } = useTranslation('workOrders')
  const { enviando, congelado, error } = envio
  const tipo = error?.tipo
  const [vista] = useState(cifra)
  const deLaTerminal = !!terminal && tipo === 'terminal'
  const enTerminal = !congelado && !!terminal && (vieja ? deLaTerminal : terminal.espera)
  // El SERVIDOR lo negó por esperar ahí, y al releer ya no espera: también es que cambió.
  const cambio = tipo === 'cambio' || (deLaTerminal && !enTerminal)
  const dice = enTerminal
    ? !terminal.onQuitar
      ? `${t('detail.money.terminal.already')} ${t('detail.money.needsPermission.terminal')}`
      : deLaTerminal
        ? error!.texto
        : (terminal.texto ?? t('detail.money.atTerminal'))
    : tipo && !cambio && !enSuCampo
      ? error!.texto
      : yaNo
        ? yaNo === true
          ? t('detail.money.notNow')
          : yaNo
        : cambio && [t('detail.changed'), !vieja && ahora].filter(Boolean).join(' ')
  return (
    <>
      <NoCerrarMientras guarda={enviando} />
      {!congelado && lectura}
      {!congelado && !vieja && recuerdo}
      {!congelado && !yaNo && !cambio && cifra !== vista && (
        <p role="status" className="text-sm font-medium">
          {ahora}
        </p>
      )}
      {dice && (
        <Alert variant={neutro ? 'default' : 'destructive'}>
          <AlertDescription>
            {dice}
            {enTerminal && terminal.onQuitar && (
              // Con la ficha de antes no se toca: quizá ya lo cobraron.
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={vieja}
                onClick={terminal.onQuitar}
                data-tour="work-order-terminal-remove"
              >
                {t('detail.money.payment.remove')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {congelado && mandado && <p className="break-words text-sm font-medium">{mandado.filter(Boolean).join(' · ')}</p>}
    </>
  )
}
