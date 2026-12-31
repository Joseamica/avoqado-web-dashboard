import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DateTime } from 'luxon'
import { Download, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useVenueDateTime } from '@/utils/datetime'
import type { Emisor } from '@/services/cfdi.service'
import { libroDelContador, nombreDelMes, traerArchivoDelContador } from '../archivoDelContador'

const MESES = 13

/**
 * hz:eebc2dd4:D1: el dueño elige el mes y baja el Excel para el contador que hace la factura global por fuera. Cerrarla la desmonta y cancela la
 * descarga. Se abre en el mes que casi siempre toca: el que termina (sus últimos 7 días) o el anterior.
 */
export function ArchivoDelContadorDialog({ emisor, onClose }: { emisor: Pick<Emisor, 'id' | 'rfc'>; onClose: () => void }) {
  const { t, i18n } = useTranslation('cfdi')
  const { t: tFormas } = useTranslation('tenderTypes')
  const { venueId } = useCurrentVenue()
  const { venueTimezone } = useVenueDateTime()
  const hoy = DateTime.now().setZone(venueTimezone)
  const esteMes = hoy.toFormat('yyyy-MM')
  const meses = Array.from({ length: MESES }, (_, i) => hoy.startOf('month').minus({ months: i }).toFormat('yyyy-MM'))

  const [mes, setMes] = useState('')
  const [avance, setAvance] = useState<{ listas: number; total: number } | 'empezando' | null>(null)
  const [aviso, setAviso] = useState<{ tono: 'bien' | 'nada' | 'error'; texto: string } | null>(null)
  const enCurso = useRef<AbortController | null>(null)
  const elegido = mes || meses[hoy.daysInMonth! - hoy.day < 7 ? 0 : 1]

  useEffect(() => () => enCurso.current?.abort(), [])

  const descargar = async () => {
    if (!venueId || avance) return
    const control = new AbortController()
    enCurso.current = control
    setAvance('empezando')
    setAviso(null)
    const nombre = nombreDelMes(elegido, i18n.language)
    try {
      const archivo = await traerArchivoDelContador(venueId, emisor.id, elegido, {
        signal: control.signal,
        onAvance: (listas, total) => !control.signal.aborted && setAvance({ listas, total }),
      })
      if (control.signal.aborted) return
      const enLinea = archivo.porAdelantado
      if (!archivo.ventas.length && !enLinea?.paquetesCents && !enLinea?.depositosCents && !enLinea?.otrasMonedas) {
        setAviso({ tono: 'nada', texto: t('paraElContador.vacio', { mes: nombre }) })
        return
      }
      const libro = await libroDelContador(archivo, t, tFormas, i18n.language)
      const datos = await libro.xlsx.writeBuffer()
      const { triggerDownload } = await import('@/utils/export')
      if (control.signal.aborted) return
      triggerDownload(
        new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `${t('paraElContador.archivo.nombre')} ${elegido} ${archivo.rfc}.xlsx`,
      )
      const porRevisar = archivo.ventas.filter(v => v.estado === 'REVISAR').length
      setAviso({
        tono: 'bien',
        texto: [t('paraElContador.listo', { mes: nombre }), porRevisar ? t('paraElContador.hayPorRevisar', { count: porRevisar }) : '']
          .filter(Boolean)
          .join(' '),
      })
    } catch (e) {
      if (control.signal.aborted) return
      // Un 400 trae qué pasa y qué hacer; cualquier otra falla, el texto de siempre.
      const r = (e as { response?: { status?: number; data?: { error?: unknown } } }).response
      setAviso({ tono: 'error', texto: r?.status === 400 && typeof r.data?.error === 'string' ? r.data.error : t('paraElContador.error') })
    } finally {
      if (enCurso.current === control) setAvance(null)
    }
  }

  return (
    <Dialog open onOpenChange={abierto => !abierto && onClose()}>
      <DialogContent hasTitle className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('paraElContador.titulo')}</DialogTitle>
          <DialogDescription>{t('paraElContador.descripcion', { rfc: emisor.rfc })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="mes-del-contador">{t('paraElContador.mes')}</Label>
          <Select
            value={elegido}
            disabled={!!avance}
            onValueChange={m => {
              setMes(m)
              setAviso(null)
            }}
          >
            <SelectTrigger id="mes-del-contador">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map(m => (
                <SelectItem key={m} value={m}>
                  {nombreDelMes(m, i18n.language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {elegido === esteMes && <p className="text-sm text-muted-foreground">{t('paraElContador.mesEnCurso')}</p>}
        </div>
        <div aria-live="polite" className="space-y-2 text-sm">
          {avance && avance !== 'empezando' && (
            <>
              <Progress value={(avance.listas / avance.total) * 100} />
              <p className="text-muted-foreground">
                {t('paraElContador.avance', {
                  listas: avance.listas.toLocaleString(i18n.language),
                  total: avance.total.toLocaleString(i18n.language),
                })}
              </p>
            </>
          )}
          {aviso && (
            <p role={aviso.tono === 'error' ? 'alert' : undefined} className={aviso.tono === 'error' ? 'text-destructive' : undefined}>
              {aviso.texto}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={descargar} disabled={!!avance} aria-busy={!!avance}>
            {avance ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {avance ? t('paraElContador.preparando') : t('paraElContador.descargar')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
