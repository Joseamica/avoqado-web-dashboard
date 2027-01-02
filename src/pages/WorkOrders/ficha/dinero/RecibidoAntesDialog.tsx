import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/hooks/use-toast'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { setReceivedBefore } from '@/services/workOrder.service'
import { Currency } from '@/utils/currency'
import { importeIlegible, leerImporte } from '@/utils/leerNumero'
import { AvisosDeDinero } from './AvisosDeDinero'
import { CampoDeImporte } from './CampoDeImporte'
import { useEnvioDeDinero } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

const IMPORTE = 'work-order-before-amount'

/** Corregir lo que el negocio ya había recibido antes de usar Avoqado. Se monta al abrirla. */
export function RecibidoAntesDialog({ venueId, ficha, vieja, lectura, onCerrar, onQuitarDeLaTerminal }: Omit<PropsDelEncargo, 'money'>) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { folio } = ficha
  const hoy = ficha.receivedBefore ?? 0
  // Mientras no lo toque, sigue la cifra recién leída: con la de antes, «Guardar» se prendería sin haber cambiado nada.
  const [escrito, setEscrito] = useState<string>()
  const importe = escrito ?? (hoy ? String(hoy) : '')
  const [revisado, setRevisado] = useState(false)
  const [mandado, setMandado] = useState<string>()
  const cuanto = leerImporte(importe)
  const envio = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.before.done', { folio }) })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  useEffect(() => {
    if (tipo === 'importe') document.getElementById(IMPORTE)?.focus()
  }, [tipo, error])

  // Lo aprobado; si no hay, lo que se va a mandar o ya se mandó. Sólo adelanta el aviso.
  const tope = (ficha.agreed ?? ficha.draft ?? ficha.pending)?.total
  const yaNo = !vieja && !enviando && !ficha.actions?.includes('RECEIVED_BEFORE')
  const delServidor = tipo === 'importe' && importe === mandado ? error : null
  const errorDelImporte =
    delServidor?.texto ??
    (importeIlegible(importe)
      ? t('quote.errors.amount')
      : cuanto !== null && tope !== undefined && cuanto > tope
        ? t('detail.money.before.amountTooMuch', { amount: Currency(tope) })
        : revisado && cuanto === null
          ? t('detail.money.before.amountMissing')
          : undefined)

  const guardar = () => {
    if (!congelado) {
      setRevisado(true)
      if (cuanto === null || (errorDelImporte && !delServidor)) return document.getElementById(IMPORTE)?.focus()
      setMandado(importe)
    }
    void enviar(() => setReceivedBefore(venueId, ficha.id, { expectedVersion: ficha.version, amount: cuanto! }), {
      desde: ficha.version,
      quedo: f => (f.receivedBefore ?? 0) === cuanto,
    })
  }
  return (
    <Ventana
      tour="work-order-before"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.receivedBefore')}
      descripcion={t('detail.money.before.description', { folio })}
      boton={t(tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.before.save')}
      esperando={t('detail.money.before.saving')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo || cuanto === hoy)}
      onAceptar={guardar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          enSuCampo={tipo === 'importe'}
          yaNo={yaNo}
          terminal={{ espera: !!ficha.money?.atTerminal, onQuitar: onQuitarDeLaTerminal }}
        />
      }
    >
      <fieldset disabled={congelado} className="contents">
        <CampoDeImporte
          campo={IMPORTE}
          etiqueta={t('detail.money.before.amount')}
          valor={importe}
          onCambio={setEscrito}
          error={errorDelImporte}
          toque={
            delServidor?.sugerido
              ? { texto: t('detail.money.fill', { amount: Currency(delServidor.sugerido) }), importe: delServidor.sugerido }
              : undefined
          }
        >
          {!vieja && !enviando && (hoy > 0 || tipo === 'cambio') && (
            <p className="text-sm text-muted-foreground">{t('detail.money.before.now', { amount: Currency(hoy) })}</p>
          )}
          {cuanto === 0 && hoy > 0 && <p className="text-sm">{t('detail.money.before.zero')}</p>}
        </CampoDeImporte>
      </fieldset>
    </Ventana>
  )
}
