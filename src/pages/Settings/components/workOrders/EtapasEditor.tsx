import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { EtapaVista } from '@/types/workOrder'
import { MAX_ETAPAS, type AvisosDeCampo, type EtapaDelBorrador } from './borrador'

/** Los pasos por los que pasa cada pieza, en orden. Quitar una que tiene piezas avisa antes: siguen ahí, en «Etapas archivadas» del tablero. */
export function EtapasEditor({
  etapas,
  guardadas,
  onChange,
  avisos,
}: {
  etapas: EtapaDelBorrador[]
  /** Las del SERVIDOR: dicen cuántas piezas hay hoy en cada una. */
  guardadas: EtapaVista[]
  onChange: (etapas: EtapaDelBorrador[]) => void
  avisos: AvisosDeCampo
}) {
  const { t } = useTranslation('workOrders')
  const [porQuitar, setPorQuitar] = useState<number | null>(null)
  const piezasDe = (etapa: EtapaDelBorrador | undefined) => guardadas.find(g => g.id === etapa?.id)?.pieces ?? 0
  const quitar = (i: number) => onChange(etapas.filter((_, k) => k !== i))
  const mover = (i: number, a: number) => {
    const copia = [...etapas]
    ;[copia[i], copia[a]] = [copia[a], copia[i]]
    onChange(copia)
  }
  const enVentana = porQuitar === null ? undefined : etapas[porQuitar]
  const llena = etapas.length >= MAX_ETAPAS

  return (
    <div className="flex flex-col gap-3" data-tour="work-orders-stages">
      {etapas.map((etapa, i) => {
        const name = etapa.name.trim() || t('settings.stages.name', { n: i + 1 })
        return (
          <div key={i} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1">
              <Input
                aria-label={t('settings.stages.name', { n: i + 1 })}
                autoComplete="off"
                className="mr-1 min-w-0 flex-1"
                value={etapa.name}
                onChange={e => onChange(etapas.map((otra, k) => (k === i ? { ...otra, name: e.target.value } : otra)))}
                data-tour={`work-orders-stage-${i + 1}`}
                {...avisos.props(`stage-${i}`)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 cursor-pointer"
                disabled={i === 0}
                onClick={() => mover(i, i - 1)}
                aria-label={t('settings.moveUp', { name })}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 cursor-pointer"
                disabled={i === etapas.length - 1}
                onClick={() => mover(i, i + 1)}
                aria-label={t('settings.moveDown', { name })}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 cursor-pointer"
                onClick={() => (piezasDe(etapa) > 0 ? setPorQuitar(i) : quitar(i))}
                aria-label={t('settings.remove', { name })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            {avisos.texto(`stage-${i}`)}
          </div>
        )
      })}
      {avisos.texto('stages')}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={llena}
          onClick={() => onChange([...etapas, { name: '' }])}
          data-tour="work-orders-stage-add"
          {...avisos.props('stages')}
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('settings.stages.add')}
        </Button>
        {llena && <p className="text-sm text-muted-foreground">{t('settings.stages.full', { max: MAX_ETAPAS })}</p>}
      </div>

      <AlertDialog open={porQuitar !== null} onOpenChange={abierta => !abierta && setPorQuitar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.stages.removeTitle', { name: enVentana?.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t('settings.stages.removePieces', { count: piezasDe(enVentana) })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('settings.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => porQuitar !== null && quitar(porQuitar)}>{t('settings.confirmRemove')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
