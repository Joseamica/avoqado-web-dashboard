import { useEffect, useMemo, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import {
  type RawMaterialPresentationInput,
  getRawMaterialPresentations,
  setRawMaterialPresentations,
} from '@/services/inventory.service'
import { motivoDelError } from '@/lib/motivoDelError'
import { useUnaALaVez } from '@/pages/Organization/CelularesDePromotores/ayudantes'

/** Espejo exacto del regex del backend (`SetRawMaterialPresentationsSchema`). */
const NAME_PATTERN = /^[\p{L}\p{N} .,'/()-]+$/u

/** Unidades de peso (espejo de `UNIT_METADATA` del SERVIDOR con tipo WEIGHT): sólo ahí aplica el empaque vacío. */
const UNIDADES_DE_PESO = new Set(['MILLIGRAM', 'GRAM', 'KILOGRAM', 'TON', 'OUNCE', 'POUND'])

interface PresentationRow {
  name: string
  /** Clearable: vacío mientras el usuario escribe (regla de inputs numéricos). */
  factorToBase: number | undefined
  /** «Empaque vacío» (CEDIS): lo que pesa el empaque solo, en la unidad base. Vacío = sin empaque. */
  tareWeight: number | undefined
  /** «Precio de surtido» (hz:5e629f81:D4), en pesos con IVA. Vacío = sin precio. */
  transferPrice: number | undefined
  /** Las marcas que se leyeron (hoy sólo las pone el MCP). Se regresan al guardar: el SERVIDOR reemplaza todo y sin ellas las borra. */
  isPurchase?: boolean
  isDefaultOut?: boolean
}

interface Props {
  venueId: string
  rawMaterialId: string
  /** Unidad base del insumo (KILOGRAM, PIECE…) — todo se contabiliza aquí. */
  baseUnit: string
  canEdit: boolean
  /** El SERVIDOR ya guarda el precio de surtido. Si todavía no, el campo no sale, para no tirar lo que se escriba. */
  conPrecio: boolean
}

/**
 * Presentaciones de compra/salida de un insumo (CEDIS): "compro en caja, uso en
 * pieza". Cada renglón declara cuántas unidades BASE trae una presentación, así
 * que el factor puede cruzar dimensiones ("1 kilo = 18.18 huevos") — algo que la
 * conversión genérica de unidades no puede adivinar.
 *
 * Guarda el conjunto COMPLETO (replace-all), igual que el endpoint.
 */
/** El empaque vacío o el precio guardado (la base los manda como texto decimal), o `undefined` si no tiene. */
const numeroGuardado = (v: string | number | null | undefined) => (v == null ? undefined : Number(v))

/** Sin respuesta (red, plazo) o el SERVIDOR reiniciándose: no se sabe si quedó. Su 4xx y su 500 sí contestan: no guardó. */
const noSeSabeSiQuedo = (error: unknown) => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  return status === undefined || [502, 503, 504].includes(status)
}

export function RawMaterialPresentationsSection({ venueId, rawMaterialId, baseUnit, canEdit, conPrecio }: Props) {
  const { t } = useTranslation('inventory')
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [rows, setRows] = useState<PresentationRow[]>([])

  // Misma regla que «Información Básica» (hz:025bca09:D3): sólo se edita sobre la última lectura terminada. Al terminar «Guardar» se tira la
  // copia (`resetQueries`) y la ficha queda a la vista, apagada, hasta la nueva; si no llega, «Reintentar». Mientras se edita nadie relee por
  // fuera, que pisaría lo escrito: si otra persona la cambió, lo dice el SERVIDOR al guardar.
  const savedQuery = useQuery({
    queryKey: ['raw-material-presentations', venueId, rawMaterialId],
    queryFn: () => getRawMaterialPresentations(venueId, rawMaterialId),
    enabled: Boolean(venueId && rawMaterialId),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false, // `api.ts` ya repite una vez si se cae la red; después, «Reintentar»
  })
  const { data: saved, isLoading } = savedQuery
  // Se reemplaza el conjunto COMPLETO: sin leerlo, agregar una borraría las demás.
  const lecturaLista = saved !== undefined

  useEffect(() => {
    if (saved)
      setRows(
        saved.map(p => ({
          name: p.name,
          factorToBase: Number(p.factorToBase),
          tareWeight: numeroGuardado(p.tareWeight),
          transferPrice: numeroGuardado(p.transferPrice),
          isPurchase: p.isPurchase,
          isDefaultOut: p.isDefaultOut,
        })),
      )
  }, [saved])

  const tirarLaCopia = () => void queryClient.resetQueries({ queryKey: ['raw-material-presentations', venueId, rawMaterialId] })
  const claveDeGuardar = ['guardar-presentaciones', venueId, rawMaterialId]
  const mutation = useMutation({
    mutationKey: claveDeGuardar,
    networkMode: 'always', // sin red falla; no se queda en espera para mandarse al volver
    mutationFn: (presentations: RawMaterialPresentationInput[]) =>
      setRawMaterialPresentations(
        venueId,
        rawMaterialId,
        presentations,
        // Se reemplaza el conjunto COMPLETO: con lo que se leyó, el SERVIDOR sabe si otra persona lo cambió mientras tanto (Codex r3 y r4).
        conPrecio
          ? (saved ?? []).map(p => ({
              name: p.name,
              factorToBase: Number(p.factorToBase),
              tareWeight: numeroGuardado(p.tareWeight) ?? null,
              transferPrice: numeroGuardado(p.transferPrice) ?? null,
              isPurchase: p.isPurchase,
              isDefaultOut: p.isDefaultOut,
            }))
          : undefined,
      ),
    onSuccess: () => {
      tirarLaCopia()
      toast({ title: t('presentations.saved'), variant: 'default' })
    },
    onError: (error: any) => {
      // Alguien más las cambió: se enseñan como quedaron y el aviso pide hacer el cambio otra vez.
      if (error?.response?.data?.code === 'PRESENTATIONS_CHANGED') tirarLaCopia()
      toast(
        noSeSabeSiQuedo(error)
          ? { description: t('presentations.noResponse'), variant: 'destructive' }
          : { title: t('presentations.saveError'), description: motivoDelError(error), variant: 'destructive' },
      )
    },
  })

  const guardando = useIsMutating({ mutationKey: claveDeGuardar }) > 0 // también si se cerró la ficha y se volvió a abrir
  const leyendo = savedQuery.fetchStatus !== 'idle' // en camino, o en pausa por falta de red
  const bloqueada = !canEdit || guardando || leyendo || !lecturaLista

  const unitLabel = useMemo(() => t(`units.${baseUnit}`, { defaultValue: baseUnit }), [baseUnit, t])
  const porPeso = UNIDADES_DE_PESO.has(baseUnit)

  const isDirty = useMemo(() => {
    if (!saved) return false
    const current = rows.map(r => `${r.name.trim()}:${r.factorToBase ?? ''}:${r.tareWeight ?? ''}:${r.transferPrice ?? ''}`).join('|')
    const original = saved
      .map(p => `${p.name}:${Number(p.factorToBase)}:${numeroGuardado(p.tareWeight) ?? ''}:${numeroGuardado(p.transferPrice) ?? ''}`)
      .join('|')
    return current !== original
  }, [rows, saved])
  // Sin saber si quedó no se cambia nada: sólo se vuelve a mandar lo mismo, y el SERVIDOR contesta que ya está o que otra persona la cambió.
  const enDuda = isDirty && mutation.isError && noSeSabeSiQuedo(mutation.error)
  const camposApagados = bloqueada || enDuda

  const invalidReason = useMemo(() => {
    const names = new Set<string>()
    for (const row of rows) {
      const name = row.name.trim()
      if (!name) return t('presentations.errorNameRequired')
      // Espeja el regex del backend para que el error salga al escribir, no al
      // guardar. El nombre se imprime después en la orden de compra.
      if (!NAME_PATTERN.test(name)) return t('presentations.errorNameChars', { name })
      if (names.has(name)) return t('presentations.errorDuplicate', { name })
      names.add(name)
      if (row.factorToBase === undefined || !Number.isFinite(row.factorToBase) || row.factorToBase <= 0) {
        return t('presentations.errorFactor', { name })
      }
      if (row.tareWeight !== undefined && (!Number.isFinite(row.tareWeight) || row.tareWeight < 0)) {
        return t('presentations.errorTare', { name })
      }
      if (row.transferPrice !== undefined && !(row.transferPrice >= 0 && Number(row.transferPrice.toFixed(2)) === row.transferPrice)) {
        return t('presentations.errorPrice', { name })
      }
    }
    return null
  }, [rows, t])

  const updateRow = (index: number, patch: Partial<PresentationRow>) =>
    setRows(prev => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const unaALaVez = useUnaALaVez()
  const handleSave = () => {
    if (invalidReason || !lecturaLista) return
    const presentations = rows.map(row => ({
      name: row.name.trim(),
      factorToBase: row.factorToBase as number,
      // Vacío = quitarlo. Un insumo por pieza no lleva empaque vacío.
      ...(porPeso ? { tareWeight: row.tareWeight ?? null } : {}),
      ...(conPrecio ? { transferPrice: row.transferPrice ?? null } : {}),
      isPurchase: row.isPurchase ?? false,
      isDefaultOut: row.isDefaultOut ?? false,
    }))
    void unaALaVez(() => mutation.mutateAsync(presentations))
  }

  return (
    <div className="rounded-2xl border border-input bg-card p-6" data-tour="raw-material-presentations">
      <div className="mb-1 flex items-center justify-between gap-4">
        <h3 className="text-base font-semibold">{t('presentations.title')}</h3>
        {canEdit && (lecturaLista || rows.length > 0) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={camposApagados}
            onClick={() =>
              setRows(prev => [...prev, { name: '', factorToBase: undefined, tareWeight: undefined, transferPrice: undefined }])
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            {t('presentations.add')}
          </Button>
        )}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{t('presentations.description', { unit: unitLabel })}</p>
      {porPeso && <p className="-mt-2 mb-4 text-xs text-muted-foreground">{t('presentations.tareHint')}</p>}
      {conPrecio && <p className="-mt-2 mb-4 text-xs text-muted-foreground">{t('presentations.priceHint')}</p>}

      <AvisoDeCarga query={savedQuery} hayDatos={lecturaLista} />
      {rows.length === 0 ? (
        (isLoading || lecturaLista) && (
          <p className="text-sm text-muted-foreground">
            {isLoading ? t('presentations.loading') : t('presentations.empty', { unit: unitLabel })}
          </p>
        )
      ) : (
        <div className="space-y-3">
          {rows.map((row, index) => (
            <div key={index} className="flex items-end gap-3">
              <div className="flex-1">
                {index === 0 && <Label className="mb-1 block text-xs text-muted-foreground">{t('presentations.nameLabel')}</Label>}
                <Input
                  value={row.name}
                  onChange={e => updateRow(index, { name: e.target.value })}
                  placeholder={t('presentations.namePlaceholder')}
                  disabled={camposApagados}
                  className="h-11"
                />
              </div>
              <div className="w-44">
                {index === 0 && (
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t('presentations.factorLabel', { unit: unitLabel })}
                  </Label>
                )}
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={row.factorToBase ?? ''}
                  onChange={e => {
                    const raw = e.target.value
                    updateRow(index, { factorToBase: raw === '' ? undefined : parseFloat(raw) })
                  }}
                  placeholder="0"
                  disabled={camposApagados}
                  className="h-11"
                />
              </div>
              {porPeso && (
                <div className="w-40">
                  {index === 0 && (
                    <Label className="mb-1 block text-xs text-muted-foreground">{t('presentations.tareLabel', { unit: unitLabel })}</Label>
                  )}
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={row.tareWeight ?? ''}
                    onChange={e => {
                      const raw = e.target.value
                      updateRow(index, { tareWeight: raw === '' ? undefined : parseFloat(raw) })
                    }}
                    placeholder={t('presentations.tarePlaceholder')}
                    aria-label={t('presentations.tareLabel', { unit: unitLabel })}
                    data-tour="raw-material-presentation-tare"
                    disabled={camposApagados}
                    className="h-11"
                  />
                </div>
              )}
              {conPrecio && (
                <div className="w-36">
                  {index === 0 && <Label className="mb-1 block text-xs text-muted-foreground">{t('presentations.priceLabel')}</Label>}
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={row.transferPrice ?? ''}
                    onChange={e => {
                      const raw = e.target.value
                      updateRow(index, { transferPrice: raw === '' ? undefined : parseFloat(raw) })
                    }}
                    placeholder={t('presentations.tarePlaceholder')}
                    aria-label={t('presentations.priceLabel')}
                    data-tour="raw-material-presentation-price"
                    disabled={camposApagados}
                    className="h-11"
                  />
                </div>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-destructive"
                  disabled={camposApagados}
                  onClick={() => setRows(prev => prev.filter((_, i) => i !== index))}
                  aria-label={t('presentations.remove')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {canEdit && (lecturaLista || rows.length > 0) && (
        <div className="mt-4 flex items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">{invalidReason ?? (enDuda ? t('presentations.noResponse') : isDirty ? t('presentations.unsaved') : '')}</p>
          <Button type="button" onClick={handleSave} disabled={!isDirty || Boolean(invalidReason) || bloqueada}>
            {guardando ? t('presentations.saving') : savedQuery.isFetching ? t('presentations.loading') : t('presentations.save')}
          </Button>
        </div>
      )}
    </div>
  )
}
