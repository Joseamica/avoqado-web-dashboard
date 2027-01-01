/**
 * AttendanceLog - Attendance and validation table
 * Shows clock-in/out times, photo/GPS badges, approve/reject buttons
 */

import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { GlassCard } from '@/components/ui/glass-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Check, X, Image, ImageOff, MapPin, MapPinOff, RotateCcw, ClipboardList, AlertTriangle, Receipt, Store, StoreIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FilterPill, CheckboxFilterContent } from '@/components/filters'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { CorregirSalidaOlvidada, SalidaOlvidadaBadge } from '@/pages/Attendance/SalidaOlvidada'

export interface AttendanceEntry {
  id: string
  timeEntryId: string | null
  // Staff id de quien hizo la checada (el servidor prohíbe validar o regresar la PROPIA).
  promoterId?: string | null
  date: string
  storeName: string
  promoterName: string
  // Org-internal ID (white-label orgs). Surfaced beside the name when present.
  promoterEmployeeCode?: string | null
  clockIn: string | null
  clockOut: string | null
  clockInPhotoUrl: string | null
  facadePhotoUrl: string | null
  clockOutPhotoUrl: string | null
  clockInLat: number | null
  clockInLon: number | null
  clockOutLat: number | null
  clockOutLon: number | null
  validationStatus: 'PENDING' | 'APPROVED' | 'REJECTED'
  sales: number
  cashSales: number
  dailyCashSales: number
  incidents: Array<{ label: string; severity: 'ok' | 'warning' | 'critical' }>
  isLate?: boolean
  gpsWarning?: boolean
  checkOutPhotoUrl?: string | null
  depositPhotoUrl?: string | null
  // La cerró el sistema como «Salida olvidada» (hz:0433f0cb:D3): se marca y el gerente la corrige con la hora real.
  salidaOlvidada?: boolean
  // Para corregirla: la entrada en ISO, su sucursal con su zona y la hora real de una salida tardía del celular, si llegó.
  clockInIso?: string | null
  venueId?: string
  venueTimezone?: string
  notaSalidaOlvidada?: string | null
  comida?: ComidaDelTurno | null
}

/** La comida que marcó en la app de campo (hz:c2377907). `fin` null = está comiendo. `undefined` con un servidor viejo. */
export interface ComidaDelTurno {
  inicio: string
  fin: string | null
  seCerroSola: boolean
}

interface AttendanceLogProps {
  entries: AttendanceEntry[]
  /** La lectura de donde salen `entries`: sin ella, una lista vacía no dice que nadie checó. */
  query: EstadoDeCarga & { data: unknown }
  /** El filtro «Estado» de la página ya quitó filas: vacía no quiere decir que nadie checó. */
  filtradaDesdeArriba?: boolean
  // `attendance:manage` efectivo de quien mira. Sin él, el servidor rebota aprobar, rechazar y deshacer (403).
  canManage: boolean
  // Quién mira: su propia checada la valida otra persona (SELF_VALIDATION_FORBIDDEN).
  currentStaffId?: string | null
  // La zona del negocio: la hora que se teclea al corregir una «Salida olvidada» es la suya, no la del navegador.
  venueTimezone: string
  // La sucursal del panel: `canManage` es el permiso en ELLA, así que sólo ahí se ofrece corregir (Codex D3 r1 #2).
  panelVenueId?: string | null
  onApprove: (entry: AttendanceEntry) => void
  onReject: (id: string) => void
  onResetValidation: (id: string) => void
  onViewPhoto: (entry: AttendanceEntry, type: 'clockIn' | 'clockOut' | 'deposit' | 'facade') => void
  onViewLocation: (entry: AttendanceEntry, type: 'clockIn' | 'clockOut') => void
}

export function AttendanceLog({
  entries,
  query,
  filtradaDesdeArriba = false,
  canManage,
  currentStaffId,
  venueTimezone,
  panelVenueId,
  onApprove,
  onReject,
  onResetValidation,
  onViewPhoto,
  onViewLocation,
}: AttendanceLogProps) {
  const { t } = useTranslation('playtelecom')
  // Falla cerrado: sin saber quién mira no se ofrece nada. El servidor lo vuelve a exigir.
  const esPropia = (e: AttendanceEntry) => !!currentStaffId && e.promoterId === currentStaffId
  const puedeValidar = (e: AttendanceEntry) => canManage && !!currentStaffId && !esPropia(e)
  // «Salida olvidada · revisar», la hora real que mandó el celular y, a quien puede, «Corregir salida» (hz:0433f0cb:D3).
  const salidaOlvidada = (e: AttendanceEntry) => {
    if (!e.salidaOlvidada) return null
    const nota = e.notaSalidaOlvidada
    return (
      <div className="mt-1 flex flex-col items-start gap-1">
        <SalidaOlvidadaBadge />
        {nota && <span className="max-w-[260px] whitespace-pre-line text-[11px] leading-tight text-muted-foreground">{nota}</span>}
        {puedeValidar(e) && e.timeEntryId && e.clockInIso && e.venueId && e.venueId === panelVenueId && (
          <CorregirSalidaOlvidada
            entry={{ id: e.timeEntryId, clockInTime: e.clockInIso }}
            venueId={e.venueId}
            venueTimezone={e.venueTimezone ?? venueTimezone}
            staffName={e.promoterName}
          />
        )}
      </div>
    )
  }
  const comida = ({ comida: c }: AttendanceEntry) =>
    c && (
      <p className="mt-1 text-[11px] leading-tight text-muted-foreground">
        {t('managers.attendance.meal')}: {c.inicio} → {c.fin ?? t('managers.attendance.mealNow')}
        {c.seCerroSola && ` · ${t('managers.attendance.mealClosedItself')}`}
      </p>
    )
  const avisoPropia = (
    <span className="max-w-[160px] text-[10px] leading-tight text-muted-foreground">
      {t('managers.attendance.ownEntryHint', { defaultValue: 'Es tu propia checada: la valida otra persona' })}
    </span>
  )
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [photoFilter, setPhotoFilter] = useState<string[]>([])
  const [incidentFilter, setIncidentFilter] = useState<string[]>([])

  const statusOptions = useMemo(
    () => [
      { value: 'PENDING', label: t('managers.attendance.statusPending', { defaultValue: 'Pendiente' }) },
      { value: 'APPROVED', label: t('managers.attendance.statusApproved', { defaultValue: 'Aprobado' }) },
      { value: 'REJECTED', label: t('managers.attendance.statusRejected', { defaultValue: 'Rechazado' }) },
    ],
    [t],
  )

  const photoOptions = useMemo(
    () => [
      { value: 'with-photo', label: t('managers.attendance.filterWithPhoto', { defaultValue: 'Con Foto' }) },
      { value: 'no-photo', label: t('managers.attendance.filterNoPhoto', { defaultValue: 'Sin Foto' }) },
    ],
    [t],
  )

  const incidentOptions = useMemo(
    () => [
      { value: 'with-incidents', label: t('managers.attendance.filterIncidents', { defaultValue: 'Con Incidencias' }) },
      { value: 'no-incidents', label: t('managers.attendance.noIncidents', { defaultValue: 'Sin Incidencias' }) },
    ],
    [t],
  )

  const hasActiveFilters = statusFilter.length > 0 || photoFilter.length > 0 || incidentFilter.length > 0

  const filteredEntries = useMemo(() => {
    let result = entries

    if (statusFilter.length > 0) {
      result = result.filter(e => statusFilter.includes(e.validationStatus))
    }

    if (photoFilter.length > 0) {
      result = result.filter(e => {
        const hasPhoto = !!e.clockInPhotoUrl
        if (photoFilter.includes('with-photo') && photoFilter.includes('no-photo')) return true
        if (photoFilter.includes('with-photo')) return hasPhoto
        if (photoFilter.includes('no-photo')) return !hasPhoto
        return true
      })
    }

    if (incidentFilter.length > 0) {
      result = result.filter(e => {
        const hasIncidents = e.incidents.some(i => i.severity !== 'ok')
        if (incidentFilter.includes('with-incidents') && incidentFilter.includes('no-incidents')) return true
        if (incidentFilter.includes('with-incidents')) return hasIncidents
        if (incidentFilter.includes('no-incidents')) return !hasIncidents
        return true
      })
    }

    return result
  }, [entries, statusFilter, photoFilter, incidentFilter])

  const getFilterDisplayLabel = (selectedValues: string[], options: { value: string; label: string }[]): string | undefined => {
    if (selectedValues.length === 0) return undefined
    if (selectedValues.length === 1) {
      return options.find(o => o.value === selectedValues[0])?.label
    }
    return `${selectedValues.length} ${t('managers.attendance.selected', { defaultValue: 'seleccionados' })}`
  }

  const incidentCount = useMemo(() => entries.filter(e => e.incidents.some(i => i.severity !== 'ok')).length, [entries])

  return (
    <GlassCard className="overflow-hidden">
      <div className="px-6 py-4 border-b border-border/50 flex flex-col gap-3 bg-card/80">
        <div className="flex justify-between items-center">
          <h3 className="font-semibold flex items-center gap-2">
            {t('managers.attendance.title', { defaultValue: 'Bitácora de Asistencia y Validación' })}
          </h3>
          {incidentCount > 0 && (
            <div className="text-xs text-red-400 font-semibold flex items-center gap-2">
              <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              {incidentCount}{' '}
              {t('managers.attendance.incidentDetected', {
                defaultValue: incidentCount === 1 ? 'incidencia detectada' : 'incidencias detectadas',
              })}
            </div>
          )}
        </div>

        {/* Stripe-style Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <FilterPill
            label={t('managers.attendance.filterValidation', { defaultValue: 'Validación' })}
            activeValue={getFilterDisplayLabel(statusFilter, statusOptions)}
            isActive={statusFilter.length > 0}
            onClear={() => setStatusFilter([])}
          >
            <CheckboxFilterContent
              title={t('managers.attendance.filterValidation', { defaultValue: 'Validación' })}
              options={statusOptions}
              selectedValues={statusFilter}
              onApply={setStatusFilter}
            />
          </FilterPill>

          <FilterPill
            label={t('managers.attendance.filterPhotos', { defaultValue: 'Fotos' })}
            activeValue={getFilterDisplayLabel(photoFilter, photoOptions)}
            isActive={photoFilter.length > 0}
            onClear={() => setPhotoFilter([])}
          >
            <CheckboxFilterContent
              title={t('managers.attendance.filterPhotos', { defaultValue: 'Fotos' })}
              options={photoOptions}
              selectedValues={photoFilter}
              onApply={setPhotoFilter}
            />
          </FilterPill>

          <FilterPill
            label={t('managers.attendance.filterIncidentsLabel', { defaultValue: 'Incidencias' })}
            activeValue={getFilterDisplayLabel(incidentFilter, incidentOptions)}
            isActive={incidentFilter.length > 0}
            onClear={() => setIncidentFilter([])}
          >
            <CheckboxFilterContent
              title={t('managers.attendance.filterIncidentsLabel', { defaultValue: 'Incidencias' })}
              options={incidentOptions}
              selectedValues={incidentFilter}
              onApply={setIncidentFilter}
            />
          </FilterPill>

          {hasActiveFilters && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 rounded-full dark:bg-white dark:text-black dark:hover:bg-gray-100 dark:hover:text-black"
              onClick={() => {
                setStatusFilter([])
                setPhotoFilter([])
                setIncidentFilter([])
              }}
            >
              <X className="h-3.5 w-3.5" />
              {t('managers.attendance.clearFilters', { defaultValue: 'Borrar filtros' })}
            </Button>
          )}
        </div>
      </div>

      <AvisoDeCarga query={query} hayDatos={query.data !== undefined} />
      {query.data === undefined ? (
        !falloDeCarga(query) && <Skeleton className="h-40 w-full rounded-xl" />
      ) : filteredEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
          <ClipboardList className="w-10 h-10 mb-3 opacity-40" />
          <p className="text-sm font-medium">
            {!hasActiveFilters && !filtradaDesdeArriba
              ? t('managers.attendance.noEntries', { defaultValue: 'Sin asistencia registrada para este periodo' })
              : t('managers.attendance.noFilterResults', { defaultValue: 'Sin resultados para este filtro' })}
          </p>
          {hasActiveFilters && (
            <button
              onClick={() => {
                setStatusFilter([])
                setPhotoFilter([])
                setIncidentFilter([])
              }}
              className="text-xs text-primary mt-2 hover:underline"
            >
              {t('managers.attendance.clearFilters', { defaultValue: 'Borrar filtros' })}
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/30 text-xs uppercase font-bold text-muted-foreground">
              <tr>
                <th className="px-6 py-3">{t('managers.attendance.dateStore', { defaultValue: 'Fecha / Tienda' })}</th>
                <th className="px-6 py-3">{t('managers.attendance.promoter', { defaultValue: 'Promotor' })}</th>
                <th className="px-6 py-3 min-w-[200px]">{t('managers.attendance.clockIn', { defaultValue: 'Entrada (Val.)' })}</th>
                <th className="px-6 py-3 min-w-[200px]">{t('managers.attendance.clockOut', { defaultValue: 'Salida (Val.)' })}</th>
                <th className="px-6 py-3 text-center">{t('managers.attendance.sales', { defaultValue: 'Ventas' })}</th>
                <th className="px-6 py-3">{t('managers.attendance.incidents', { defaultValue: 'Incidencias' })}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {filteredEntries.map(entry => (
                <tr
                  key={entry.id}
                  className={cn('hover:bg-muted/20 transition', entry.incidents.some(i => i.severity === 'critical') && 'bg-red-500/5')}
                >
                  <td className="px-6 py-4">
                    <div className="font-semibold">{entry.date}</div>
                    <div className="text-xs text-primary">{entry.storeName}</div>
                  </td>
                  <td className="px-6 py-4 text-muted-foreground">
                    {entry.promoterName}
                    {entry.promoterEmployeeCode && (
                      <span className="ml-1 font-mono text-[10px] text-muted-foreground/70">({entry.promoterEmployeeCode})</span>
                    )}
                  </td>

                  {/* Clock In */}
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col">
                        <span className={cn('font-mono font-semibold', entry.isLate ? 'text-red-400' : 'text-green-400')}>
                          {entry.clockIn || '--:--'}
                        </span>
                        {entry.clockIn && (
                          <div className="flex gap-2 mt-1">
                            {entry.clockInPhotoUrl ? (
                              <button
                                onClick={() => onViewPhoto(entry, 'clockIn')}
                                className="text-muted-foreground hover:text-primary transition-colors"
                                title="Foto de check-in"
                              >
                                <Image className="w-4 h-4" />
                              </button>
                            ) : (
                              <span className="text-red-500" title="Sin foto de check-in">
                                <ImageOff className="w-4 h-4" />
                              </span>
                            )}
                            {entry.facadePhotoUrl ? (
                              <button
                                onClick={() => onViewPhoto(entry, 'facade')}
                                className="text-muted-foreground hover:text-green-500 transition-colors"
                                title="Foto de mueble"
                              >
                                <Store className="w-4 h-4" />
                              </button>
                            ) : (
                              <span className="text-red-500" title="Sin foto de mueble">
                                <StoreIcon className="w-4 h-4" />
                              </span>
                            )}
                            {entry.clockInLat != null && entry.clockInLon != null ? (
                              <button
                                onClick={() => onViewLocation(entry, 'clockIn')}
                                className={cn(
                                  'transition-colors',
                                  entry.gpsWarning ? 'text-red-500 animate-pulse' : 'text-muted-foreground hover:text-primary',
                                )}
                              >
                                <MapPin className="w-4 h-4" />
                              </button>
                            ) : (
                              <span className="text-red-500">
                                <MapPinOff className="w-4 h-4" />
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {entry.validationStatus === 'PENDING' && entry.clockIn && entry.clockOut && entry.timeEntryId && canManage && esPropia(entry) && avisoPropia}
                      {entry.validationStatus === 'PENDING' && entry.clockIn && entry.clockOut && entry.timeEntryId && puedeValidar(entry) && (
                        <div className="flex gap-1 bg-muted/50 rounded p-1 border border-border/50">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-green-500 hover:text-green-600 hover:bg-green-500/10"
                            onClick={() => onApprove(entry)}
                            aria-label={t('managers.attendance.approve', { defaultValue: 'Aprobar' })}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-red-500 hover:bg-red-500/10"
                            onClick={() => onReject(entry.timeEntryId!)}
                            aria-label={t('managers.attendance.reject', { defaultValue: 'Rechazar' })}
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                      {entry.validationStatus === 'APPROVED' && (
                        <div className="flex items-center gap-1">
                          <Badge variant="default" className="text-[10px] bg-green-500/20 text-green-400 border-green-500/30">
                            <Check className="w-3 h-3 mr-0.5" />
                          </Badge>
                          {entry.timeEntryId && puedeValidar(entry) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-5 w-5 text-muted-foreground hover:text-foreground"
                              onClick={() => onResetValidation(entry.timeEntryId!)}
                              title={t('managers.attendance.undo', { defaultValue: 'Deshacer' })}
                            >
                              <RotateCcw className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      )}
                      {entry.validationStatus === 'REJECTED' && (
                        <div className="flex items-center gap-1">
                          <Badge variant="destructive" className="text-[10px]">
                            <X className="w-3 h-3 mr-0.5" />
                          </Badge>
                          {entry.timeEntryId && puedeValidar(entry) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-5 w-5 text-muted-foreground hover:text-foreground"
                              onClick={() => onResetValidation(entry.timeEntryId!)}
                              title={t('managers.attendance.undo', { defaultValue: 'Deshacer' })}
                            >
                              <RotateCcw className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </td>

                  {/* Clock Out */}
                  <td className="px-6 py-4">
                    <div className="flex flex-col">
                      <span className={cn('font-mono', entry.clockOut ? 'text-muted-foreground' : 'text-muted-foreground/50')}>
                        {entry.clockOut || '--:--'}
                      </span>
                      {entry.clockOut && (
                        <div className="flex gap-2 mt-1">
                          {/* Selfie de salida */}
                          {entry.clockOutPhotoUrl ? (
                            <button
                              onClick={() => onViewPhoto(entry, 'clockOut')}
                              className="text-muted-foreground hover:text-primary transition-colors"
                              title="Selfie de salida"
                            >
                              <Image className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-red-500" title="Sin selfie de salida">
                              <ImageOff className="w-4 h-4" />
                            </span>
                          )}
                          {/* Voucher de depósito */}
                          {entry.depositPhotoUrl ? (
                            <button
                              onClick={() => onViewPhoto(entry, 'deposit')}
                              className="text-muted-foreground hover:text-green-500 transition-colors"
                              title="Voucher de depósito"
                            >
                              <Receipt className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-red-500" title="Sin voucher de depósito">
                              <Receipt className="w-4 h-4" />
                            </span>
                          )}
                          {entry.clockOutLat != null && entry.clockOutLon != null ? (
                            <button
                              onClick={() => onViewLocation(entry, 'clockOut')}
                              className="text-muted-foreground hover:text-primary transition-colors"
                            >
                              <MapPin className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-red-500">
                              <MapPinOff className="w-4 h-4" />
                            </span>
                          )}
                        </div>
                      )}
                      {comida(entry)}
                      {salidaOlvidada(entry)}
                    </div>
                  </td>

                  <td className="px-6 py-4 text-center font-semibold">{entry.sales}</td>

                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {entry.incidents.length === 0 || entry.incidents.every(i => i.severity === 'ok') ? (
                        <Badge className="text-[10px] bg-green-500/10 text-green-400 border-green-500/20">
                          {t('managers.attendance.noIncidents', { defaultValue: 'Sin Incidencias' })}
                        </Badge>
                      ) : (
                        entry.incidents
                          .filter(i => i.severity !== 'ok')
                          .map((inc, idx) => (
                            <Badge
                              key={idx}
                              className={cn(
                                'text-[10px] flex items-center gap-1',
                                inc.severity === 'critical'
                                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20',
                              )}
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {inc.label}
                            </Badge>
                          ))
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-border/30">
          {filteredEntries.map(entry => (
            <div
              key={entry.id}
              className={cn('p-3 space-y-2', entry.incidents.some(i => i.severity === 'critical') && 'bg-red-500/5')}
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold text-sm">{entry.storeName}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.promoterName}
                    {entry.promoterEmployeeCode && (
                      <span className="ml-1 font-mono text-[10px] text-muted-foreground/70">({entry.promoterEmployeeCode})</span>
                    )}
                  </p>
                  <p className="text-[10px] text-muted-foreground">{entry.date}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-sm">${entry.sales}</p>
                  {entry.validationStatus === 'APPROVED' && (
                    <Badge variant="default" className="text-[10px] bg-green-500/20 text-green-400 border-green-500/30"><Check className="w-3 h-3" /></Badge>
                  )}
                  {entry.validationStatus === 'REJECTED' && (
                    <Badge variant="destructive" className="text-[10px]"><X className="w-3 h-3" /></Badge>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <div>
                  <span className="text-muted-foreground">Entrada: </span>
                  <span className={cn('font-mono font-semibold', entry.isLate ? 'text-red-400' : 'text-green-400')}>{entry.clockIn || '--:--'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Salida: </span>
                  <span className="font-mono">{entry.clockOut || '--:--'}</span>
                </div>
              </div>
              {comida(entry)}
              {salidaOlvidada(entry)}
              <div className="flex flex-wrap gap-1.5">
                {entry.clockInPhotoUrl && (
                  <button onClick={() => onViewPhoto(entry, 'clockIn')} className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                    <Image className="w-3 h-3" /> Foto
                  </button>
                )}
                {entry.clockInLat != null && (
                  <button onClick={() => onViewLocation(entry, 'clockIn')} className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                    <MapPin className="w-3 h-3" /> GPS
                  </button>
                )}
                {entry.depositPhotoUrl && (
                  <button onClick={() => onViewPhoto(entry, 'deposit')} className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-green-500/20 bg-green-500/10 text-green-400 cursor-pointer">
                    <Receipt className="w-3 h-3" /> Depósito
                  </button>
                )}
                {entry.incidents.filter(i => i.severity !== 'ok').map((inc, idx) => (
                  <Badge key={idx} className={cn('text-[10px]', inc.severity === 'critical' ? 'bg-red-500/10 text-red-400 border-red-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20')}>
                    <AlertTriangle className="w-3 h-3 mr-0.5" />{inc.label}
                  </Badge>
                ))}
                {entry.validationStatus === 'PENDING' && entry.clockIn && entry.clockOut && entry.timeEntryId && canManage && esPropia(entry) && (
                  <div className="ml-auto">{avisoPropia}</div>
                )}
                {entry.validationStatus === 'PENDING' && entry.clockIn && entry.clockOut && entry.timeEntryId && puedeValidar(entry) && (
                  <div className="flex gap-1 ml-auto">
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-green-500" onClick={() => onApprove(entry)} aria-label={t('managers.attendance.approve', { defaultValue: 'Aprobar' })}><Check className="w-4 h-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={() => onReject(entry.timeEntryId!)} aria-label={t('managers.attendance.reject', { defaultValue: 'Rechazar' })}><X className="w-4 h-4" /></Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        </>
      )}
    </GlassCard>
  )
}
