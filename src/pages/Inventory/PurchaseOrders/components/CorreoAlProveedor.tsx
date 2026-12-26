import { useState } from 'react'
import { isAxiosError } from 'axios'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Loader2, Mail } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { useCandado } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { purchaseOrderService, type IntentoDeCorreo, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { useVenueDateTime } from '@/utils/datetime'

/** Lo que enseñaba la ficha al confirmar. «Reintentar» lo repite tal cual: con eso el SERVIDOR reconoce el mismo envío y no manda otro. */
interface PorMandar {
  correo: string
  updatedAt: string
  revision: number
  /** Algún intento de esta confirmación pudo salir. Eso ya no lo borra que el siguiente falle. */
  enDuda?: boolean
  /** No salió otro: el de esta misma confirmación ya había salido. */
  yaSalio?: boolean
  /** Cómo terminó el último intento. Sin esto, la ventana todavía pregunta. */
  mensajes?: string[]
  reintentar?: boolean
}

/**
 * hz:bac16d16:D1 · El correo de la orden al proveedor, como en la tablet: cómo terminó el último y «Mandar por correo». Antes el panel abría
 * el programa de correo de la computadora con un texto en inglés y la liga de una pantalla que el proveedor no puede abrir.
 * La ventana no avisa de un envío anterior (founder, 11-dic, como Square): lo dice la ficha.
 */
export function CorreoAlProveedor({ purchaseOrder }: { purchaseOrder: PurchaseOrder }) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { formatDateTime } = useVenueDateTime()
  const { toast } = useToast()
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const candado = useCandado()
  const [porMandar, setPorMandar] = useState<PorMandar | null>(null)

  const { id, venueId, correoAlProveedor: info } = purchaseOrder
  const queryKey = ['purchase-order', venueId, id]

  const mandar = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ correo, updatedAt, revision }: PorMandar) =>
      purchaseOrderService.mandarPorCorreo(venueId, id, { correo, updatedAt, revision }),
    onSuccess: (resultado, confirmado) => {
      queryClient.setQueryData<{ data: PurchaseOrder }>(
        queryKey,
        // La ficha pudo enterarse antes, de esto o de algo más nuevo: sólo una revisión mayor la cambia, y nunca regresa el
        // botón: trae la orden como estaba al mandar.
        vieja =>
          vieja && (vieja.data.correoAlProveedor?.revision ?? 0) < resultado.correoAlProveedor.revision
            ? {
                ...vieja,
                data: {
                  ...vieja.data,
                  correoAlProveedor: {
                    ...resultado.correoAlProveedor,
                    puedeMandar: resultado.correoAlProveedor.puedeMandar && !!vieja.data.correoAlProveedor?.puedeMandar,
                  },
                },
              }
            : vieja,
      )
      void queryClient.invalidateQueries({ queryKey })
      if (resultado.estado === 'ENVIADO' && resultado.yaEstaba && !confirmado.enDuda) {
        // La ventana quedó abierta mientras la mandaba en otra pestaña: no salió otro. No se deduce si la orden cambió después.
        setPorMandar({ ...confirmado, yaSalio: true, mensajes: [t('correo.yaSalio')], reintentar: false })
      } else if (resultado.estado === 'ENVIADO') {
        setPorMandar(null)
        toast({ description: t('correo.enviado', { correo: resultado.correo }) })
      } else if (resultado.estado === 'EN_DUDA') {
        setPorMandar({ ...confirmado, enDuda: true, mensajes: [t('correo.sinConfirmar')], reintentar: true })
      } else {
        // Repetir esta misma confirmación contestaría lo mismo: otro intento es «Mandar por correo» otra vez.
        setPorMandar({ ...confirmado, enDuda: false, mensajes: [resultado.mensaje ?? t('correo.noSePudo')], reintentar: false })
      }
    },
    onError: (error, confirmado) => {
      if ((error as { code?: string }).code === 'ERR_INTERNET_DISCONNECTED') {
        const texto = t(confirmado.enDuda ? 'correo.sinInternetEnDuda' : 'correo.sinInternet')
        return setPorMandar({ ...confirmado, mensajes: [texto], reintentar: true })
      }
      void queryClient.invalidateQueries({ queryKey })
      if (esRespuestaDudosa(error)) {
        return setPorMandar({ ...confirmado, enDuda: true, mensajes: [t('correo.sinConfirmar')], reintentar: true })
      }
      const { code, message } = (isAxiosError<{ code?: string; message?: string }>(error) && error.response?.data) || {}
      const texto =
        code === 'PURCHASE_ORDER_CHANGED'
          ? t('correo.cambio')
          : code === 'PURCHASE_ORDER_EMAIL_SIN_CORREO' || code === 'PURCHASE_ORDER_EMAIL_PROVEEDOR_INACTIVO'
            ? t(`correo.${code.replace('PURCHASE_ORDER_EMAIL_', '')}`)
            : message || t('correo.noSePudo')
      // El texto de esta clave ya explica la duda del primer intento.
      const yaLoExplica = code === 'PURCHASE_ORDER_EMAIL_UNCONFIRMED'
      setPorMandar({
        ...confirmado,
        enDuda: confirmado.enDuda || yaLoExplica,
        mensajes: confirmado.enDuda && !yaLoExplica ? [t('correo.primeroEnDuda'), texto] : [texto],
        reintentar: false,
      })
    },
  })

  // Un SERVIDOR anterior no trae este dato.
  if (!info) return null
  const { ultimo, pudoLlegar, motivoClave } = info
  const puedeMandar = info.puedeMandar && !!info.correo && can('inventory:update')
  const motivo = motivoClave === 'SIN_CORREO' || motivoClave === 'PROVEEDOR_INACTIVO' ? t(`correo.${motivoClave}`) : null
  // Con la ventana abierta se queda: si la orden se canceló mientras tanto, falta leer por qué no salió.
  if (!ultimo && !info.puedeMandar && !motivo && !porMandar) return null

  const linea = (clave: string, { correo, fecha }: IntentoDeCorreo) => `${t(clave, { correo })} · ${formatDateTime(fecha)}`
  // Lo que pudo llegarle antes sólo hace falta decirlo si el último no salió.
  const antes = ultimo && pudoLlegar && ultimo.estado !== 'ENVIADO' && pudoLlegar.fecha !== ultimo.fecha ? pudoLlegar : null
  const sinTerminar = !porMandar?.mensajes
  const enviando = mandar.isPending

  return (
    <div className="space-y-2 pt-2 text-sm" data-tour="po-correo">
      {ultimo && (
        <div role="status" className={ultimo.estado === 'NO_SALIO' ? 'text-destructive' : 'text-muted-foreground'}>
          {info.enCamino ? (
            <p>{t('correo.enCamino', { correo: ultimo.correo })}</p>
          ) : (
            <p>
              {linea(
                ultimo.estado === 'ENVIADO' ? 'correo.enviado' : ultimo.estado === 'EN_DUDA' ? 'correo.enDuda' : 'correo.noSalio',
                ultimo,
              )}
            </p>
          )}
          {antes && <p>{linea(antes.estado === 'ENVIADO' ? 'correo.yaMandado' : 'correo.enDuda', antes)}</p>}
        </div>
      )}
      {!ultimo && info.puedeMandar && !info.porSaberse && <p className="text-muted-foreground">{t('correo.ninguno')}</p>}
      {motivo && <p className="text-muted-foreground">{motivo}</p>}
      {puedeMandar && (
        <Button
          variant="outline"
          size="sm"
          data-tour="po-mandar-por-correo"
          disabled={info.enCamino}
          onClick={() => setPorMandar({ correo: info.correo!, updatedAt: purchaseOrder.updatedAt, revision: info.revision })}
        >
          <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
          {t('correo.mandarPorCorreo')}
        </Button>
      )}
      <AlertDialog open={!!porMandar} onOpenChange={abierta => !abierta && !enviando && setPorMandar(null)}>
        {porMandar && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {sinTerminar
                  ? t('correo.pregunta', { proveedor: purchaseOrder.supplier?.name })
                  : t(porMandar.yaSalio ? 'correo.tituloYaSalio' : porMandar.enDuda ? 'correo.tituloEnDuda' : 'correo.tituloNoSalio')}
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-1" role={sinTerminar ? undefined : 'alert'}>
                  {sinTerminar && <p>{t('correo.detalle', { correo: porMandar.correo })}</p>}
                  {porMandar.mensajes?.map(mensaje => (
                    <p key={mensaje}>{mensaje}</p>
                  ))}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={enviando}>{sinTerminar ? t('correo.ahoraNo') : t('common:close')}</AlertDialogCancel>
              {(sinTerminar || porMandar.reintentar) && (
                <Button
                  disabled={enviando}
                  data-tour="po-confirmar-correo"
                  onClick={() => void candado(() => mandar.mutateAsync(porMandar)).catch(() => undefined)}
                >
                  {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {sinTerminar ? t('correo.mandar') : t('common:retry')}
                </Button>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  )
}
