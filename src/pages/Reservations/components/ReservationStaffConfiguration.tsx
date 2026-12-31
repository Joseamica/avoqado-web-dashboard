import { useEffect, useMemo, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Actualizando, AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { TimePicker } from '@/components/ui/time-picker'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { invalidarLecturas, useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { diasSinHora } from '@/pages/OnlineOrdering/lib/hours'
import { getProducts } from '@/services/menu.service'
import { equipoCompleto } from '@/pages/Attendance/equipo'
import reservationService from '@/services/reservation.service'
import type { TeamMember } from '@/services/team.service'
import type { OperatingHours, StaffScheduleException } from '@/types/reservation'
import {
  createDefaultWeeklySchedule,
  getScheduleExceptionError,
  prepareProductStaffIds,
  prepareStaffSchedulePayload,
  type ScheduleExceptionError,
} from '../staff-schedule-editor-model'
import { NotasDeMadrugada } from './NotasDeMadrugada'
import { OperatingHoursEditor } from './OperatingHoursEditor'
import { TurnosSinHora } from './TurnosSinHora'

interface ReservationStaffConfigurationProps {
  venueId: string
  venueHours: OperatingHours | null
}

function memberName(member: TeamMember) {
  return [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
}

function ProductStaffEditor({
  venueId,
  members,
  products,
  canRead,
  canUpdate,
}: {
  venueId: string
  members: TeamMember[]
  products: Array<{ id: string; name: string }>
  canRead: boolean
  canUpdate: boolean
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [productId, setProductId] = useState('')
  const [restriccion, setRestriccion] = useState<boolean>() // sin tocar, la que sale de lo guardado
  // Lo que se tocó y sigue sin guardar, encima de lo guardado: con una copia de la lista, releerla (una venta, un alta, una baja) lo borraba (hz:15ec4b14:D14).
  const [tocados, setTocados] = useState<Record<string, boolean>>({})
  const descartar = () => {
    setRestriccion(undefined)
    setTocados({})
  }

  const deTodos = ['reservation-product-staff', venueId]
  const mappingQuery = useConVieja(
    useQuery({
      queryKey: [...deTodos, productId],
      queryFn: leerConPlazoTotal(c => reservationService.getProductStaff(venueId, productId, c)),
      retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
      enabled: canRead && !!productId,
    }),
    [...deTodos, productId],
  )
  // De la página, no de esta pantalla: quien se va mientras guarda y vuelve encontraba las casillas prendidas con la lista de antes.
  const guardando = useIsMutating({ mutationKey: deTodos }) > 0
  const apagado = guardando || mappingQuery.vieja

  // Sin nadie guardado se abre con la lista a la vista y nadie marcado: decía «Todo el equipo es elegible», y no lo atendía nadie (hz:15ec4b14:D14).
  const guardados = mappingQuery.data?.staffVenueIds ?? []
  const loHacenTodos = members.length > 0 && members.every(member => guardados.includes(member.id))
  const restrictToSelected = restriccion ?? !loHacenTodos
  const marcados = [
    ...guardados.filter(id => tocados[id] !== false),
    ...members.map(member => member.id).filter(id => tocados[id] && !guardados.includes(id)),
  ]

  const saveMutation = useMutation({
    mutationKey: deTodos,
    mutationFn: (productId: string) => {
      const staffVenueIds = prepareProductStaffIds(
        restrictToSelected,
        marcados,
        [...guardados, ...members.map(member => member.id)], // el equipo de esta pantalla puede no traer a quien acaba de entrar
      )
      if (staffVenueIds === null) throw new Error('EMPTY_EXPLICIT_MAPPING')
      return reservationService.replaceProductStaff(venueId, productId, staffVenueIds, guardados)
    },
    // Del servicio que se guardó: mientras contestaba pudo elegirse otro, y su lista salía con la gente de éste.
    onSuccess: (result, guardado) => {
      queryClient.setQueryData([...deTodos, guardado], result)
      descartar()
      queryClient.invalidateQueries({ queryKey: ['reservation-settings', venueId] }) // trae cuáles siguen sin nadie
      toast({ title: t('settings.staffing.mappingSaved') })
    },
    // Haya contestado o no, hasta volver a leerla no se edita: encima de una lista de antes, el siguiente guardado quitaba a quien se acababa de poner.
    onSettled: (_result, _error, guardado) => void invalidarLecturas(queryClient, { queryKey: [...deTodos, guardado] }),
    onError: (error: any) => {
      toast({
        title: tCommon('error'),
        description:
          error.message === 'EMPTY_EXPLICIT_MAPPING'
            ? t('settings.staffing.selectAtLeastOne')
            : error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  const toggleSelected = (staffVenueId: string, selected: boolean) => {
    setRestriccion(true)
    setTocados(antes => ({ ...antes, [staffVenueId]: selected }))
  }

  return (
    <Card className="border-input p-4 sm:p-6">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{t('settings.staffing.serviceMappingTitle')}</h3>
        <p className="text-sm text-muted-foreground">{t('settings.staffing.serviceMappingHelp')}</p>
      </div>

      {!canRead ? (
        <p className="mt-4 text-sm text-muted-foreground">{t('settings.staffing.mappingReadPermission')}</p>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="staff-service">{t('settings.staffing.service')}</Label>
            <Select
              value={productId}
              onValueChange={value => {
                setProductId(value)
                descartar()
              }}
            >
              <SelectTrigger id="staff-service" data-tour="reservation-service-staff-mapping">
                <SelectValue placeholder={t('settings.staffing.selectService')} />
              </SelectTrigger>
              <SelectContent>
                {products.map(product => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {productId && mappingQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : null}

          {productId && falloDeCarga(mappingQuery) ? (
            <div className="space-y-2">
              <p className="text-sm text-destructive">{t('settings.staffing.mappingLoadError')}</p>
              <BotonReintentar query={mappingQuery} />
            </div>
          ) : null}

          {productId && mappingQuery.data ? (
            <>
              <Actualizando query={mappingQuery} />
              <div className="flex items-center justify-between gap-4 rounded-lg border border-input p-3">
                <div>
                  <Label htmlFor="restrict-staff">{t('settings.staffing.restrictStaff')}</Label>
                  <p className="mt-1 text-xs text-muted-foreground">{t('settings.staffing.restrictStaffHelp')}</p>
                </div>
                <Switch
                  id="restrict-staff"
                  checked={restrictToSelected}
                  disabled={apagado}
                  onCheckedChange={checked => {
                    setRestriccion(checked)
                    if (marcados.length === 0) setTocados(Object.fromEntries(members.map(member => [member.id, true])))
                  }}
                />
              </div>

              {restrictToSelected ? (
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-input p-2">
                  {members.map(member => (
                    <label key={member.id} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 hover:bg-muted/60">
                      <Checkbox
                        checked={marcados.includes(member.id)}
                        disabled={apagado}
                        onCheckedChange={checked => toggleSelected(member.id, checked === true)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">{memberName(member)}</span>
                    </label>
                  ))}
                  {members.length === 0 ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">{t('settings.staffing.noActiveStaff')}</p>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">{t('settings.staffing.allStaffEligible')}</p>
              )}

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate(productId)}
                  disabled={!canUpdate || apagado || members.length === 0 || (restrictToSelected && marcados.length === 0)}
                >
                  {guardando ? tCommon('loading') : t('settings.staffing.saveMapping')}
                </Button>
              </div>
              {!canUpdate ? (
                <p className="text-right text-xs text-muted-foreground">{t('settings.staffing.mappingUpdatePermission')}</p>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </Card>
  )
}

function StaffScheduleEditor({
  venueId,
  venueHours,
  members,
  canRead,
  canUpdate,
}: {
  venueId: string
  venueHours: OperatingHours | null
  members: TeamMember[]
  canRead: boolean
  canUpdate: boolean
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [staffVenueId, setStaffVenueId] = useState('')
  const [useCustomWeekly, setUseCustomWeekly] = useState(false)
  const [semana, setSemana] = useState<OperatingHours | null>(null) // sin tocar ni guardada, la del negocio
  const weekly = semana ?? createDefaultWeeklySchedule(venueHours)
  const [exceptions, setExceptions] = useState<StaffScheduleException[]>([])

  const scheduleQuery = useQuery({
    queryKey: ['reservation-staff-schedule', venueId, staffVenueId],
    queryFn: () => reservationService.getStaffSchedule(venueId, staffVenueId),
    enabled: canRead && !!staffVenueId,
  })

  useEffect(() => {
    if (!scheduleQuery.data) return
    setUseCustomWeekly(scheduleQuery.data.weekly !== null)
    setSemana(scheduleQuery.data.weekly)
    setExceptions(structuredClone(scheduleQuery.data.exceptions))
  }, [scheduleQuery.data])

  const saveMutation = useMutation({
    mutationFn: (staffVenueId: string) => {
      const error = getScheduleExceptionError(exceptions)
      if (error) throw new Error(error)
      return reservationService.replaceStaffSchedule(
        venueId,
        staffVenueId,
        prepareStaffSchedulePayload({ useCustomWeekly, weekly, exceptions }),
      )
    },
    // De la persona que se guardó: mientras contestaba pudo elegirse otra, y salía con el horario de ésta (hz:99f43982:D4).
    onSuccess: (result, guardada) => {
      queryClient.setQueryData(['reservation-staff-schedule', venueId, guardada], result)
      toast({ title: t('settings.staffing.scheduleSaved') })
    },
    onError: (error: any) => {
      const code = error.message as ScheduleExceptionError
      const localMessage = ['MAX_EXCEPTIONS', 'DATE_REQUIRED', 'DATE_RANGE', 'HOURS_REQUIRED', 'INVALID_HOURS'].includes(code)
        ? t(`settings.staffing.exceptionErrors.${code}`)
        : null
      toast({
        title: tCommon('error'),
        description: localMessage || error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  const updateException = (index: number, patch: Partial<StaffScheduleException>) => {
    setExceptions(current =>
      current.map((exception, currentIndex) => {
        if (currentIndex !== index) return exception
        const next = { ...exception, ...patch }
        if (next.kind === 'OFF') {
          delete next.startTime
          delete next.endTime
        }
        return next
      }),
    )
  }

  return (
    <Card className="border-input p-4 sm:p-6">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{t('settings.staffing.scheduleTitle')}</h3>
        <p className="text-sm text-muted-foreground">{t('settings.staffing.scheduleHelp')}</p>
      </div>

      {!canRead ? (
        <p className="mt-4 text-sm text-muted-foreground">{t('settings.staffing.scheduleReadPermission')}</p>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="schedule-staff">{t('settings.staffing.professional')}</Label>
            <Select
              value={staffVenueId}
              onValueChange={value => {
                setStaffVenueId(value)
                setUseCustomWeekly(false)
                setSemana(null)
                setExceptions([])
              }}
            >
              <SelectTrigger id="schedule-staff" data-tour="reservation-staff-schedule">
                <SelectValue placeholder={t('settings.staffing.selectProfessional')} />
              </SelectTrigger>
              <SelectContent>
                {members.map(member => (
                  <SelectItem key={member.id} value={member.id}>
                    {memberName(member)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {staffVenueId && scheduleQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : null}

          {staffVenueId && falloDeCarga(scheduleQuery) ? (
            <div className="space-y-2">
              <p className="text-sm text-destructive">{t('settings.staffing.scheduleLoadError')}</p>
              <BotonReintentar query={scheduleQuery} />
            </div>
          ) : null}

          {staffVenueId && scheduleQuery.data ? (
            // Lo que se le cambiara mientras se guarda lo borraría la respuesta.
            <fieldset disabled={saveMutation.isPending && saveMutation.variables === staffVenueId} className="min-w-0 space-y-5">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-input p-3">
                <div>
                  <Label htmlFor="custom-weekly">{t('settings.staffing.customWeekly')}</Label>
                  <p className="mt-1 text-xs text-muted-foreground">{t('settings.staffing.customWeeklyHelp')}</p>
                </div>
                <Switch id="custom-weekly" checked={useCustomWeekly} onCheckedChange={setUseCustomWeekly} />
              </div>

              {useCustomWeekly ? (
                <>
                  <OperatingHoursEditor value={weekly} onChange={setSemana} />
                  <NotasDeMadrugada hours={weekly} />
                  <TurnosSinHora hours={weekly} />
                </>
              ) : null}

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-medium">{t('settings.staffing.exceptions')}</h4>
                    <p className="text-xs text-muted-foreground">{t('settings.staffing.exceptionsHelp')}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={exceptions.length >= 30}
                    onClick={() => setExceptions(current => [...current, { startDate: '', endDate: '', kind: 'OFF' }])}
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    {t('settings.staffing.addException')}
                  </Button>
                </div>

                {exceptions.map((exception, index) => (
                  <div key={index} className="space-y-3 rounded-lg border border-input p-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1.5">
                        <Label htmlFor={`exception-start-${index}`}>{t('settings.staffing.startDate')}</Label>
                        <Input
                          id={`exception-start-${index}`}
                          type="date"
                          value={exception.startDate}
                          onChange={event => updateException(index, { startDate: event.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`exception-end-${index}`}>{t('settings.staffing.endDate')}</Label>
                        <Input
                          id={`exception-end-${index}`}
                          type="date"
                          value={exception.endDate}
                          onChange={event => updateException(index, { endDate: event.target.value })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>{t('settings.staffing.exceptionType')}</Label>
                        <Select
                          value={exception.kind}
                          onValueChange={kind => updateException(index, { kind: kind as StaffScheduleException['kind'] })}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="OFF">{t('settings.staffing.exceptionOff')}</SelectItem>
                            <SelectItem value="HOURS">{t('settings.staffing.exceptionHours')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex items-end justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('settings.staffing.removeException')}
                          onClick={() => setExceptions(current => current.filter((_, currentIndex) => currentIndex !== index))}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>

                    {exception.kind === 'HOURS' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <TimePicker
                          value={exception.startTime ?? ''}
                          onChange={startTime => updateException(index, { startTime })}
                          label={t('settings.staffing.startTime')}
                        />
                        <TimePicker
                          value={exception.endTime ?? ''}
                          onChange={endTime => updateException(index, { endTime })}
                          label={t('settings.staffing.endTime')}
                        />
                        {exception.startTime && exception.endTime && exception.endTime < exception.startTime ? (
                          <p className="text-xs text-muted-foreground sm:col-span-2">{t('settings.staffing.endsNextDay')}</p>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <Label htmlFor={`exception-note-${index}`}>{t('settings.staffing.note')}</Label>
                      <Input
                        id={`exception-note-${index}`}
                        value={exception.note ?? ''}
                        maxLength={200}
                        onChange={event => updateException(index, { note: event.target.value })}
                        placeholder={t('settings.staffing.notePlaceholder')}
                      />
                    </div>
                  </div>
                ))}

                {exceptions.length === 0 ? (
                  <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">{t('settings.staffing.noExceptions')}</p>
                ) : null}
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate(staffVenueId)}
                  disabled={!canUpdate || saveMutation.isPending || (useCustomWeekly && diasSinHora(weekly).length > 0)}
                >
                  {saveMutation.isPending ? tCommon('loading') : t('settings.staffing.saveSchedule')}
                </Button>
              </div>
              {!canUpdate ? (
                <p className="text-right text-xs text-muted-foreground">{t('settings.staffing.scheduleUpdatePermission')}</p>
              ) : null}
            </fieldset>
          ) : null}
        </div>
      )}
    </Card>
  )
}

export function ReservationStaffConfiguration({ venueId, venueHours }: ReservationStaffConfigurationProps) {
  const { t } = useTranslation('reservations')
  const { can, isLoading: accessLoading } = useAccess()
  const canReadTeam = can('teams:read')
  const canReadMenu = can('menu:read')

  const teamQuery = useQuery({
    ...equipoCompleto(venueId),
    enabled: !accessLoading && canReadTeam,
    staleTime: 60_000,
  })
  const productsQuery = useQuery({
    queryKey: ['products', venueId, 'all'],
    queryFn: () => getProducts(venueId, { orderBy: 'name' }),
    enabled: !accessLoading && canReadMenu,
    staleTime: 60_000,
  })

  const members = useMemo(() => (teamQuery.data?.data ?? []).filter(member => member.active), [teamQuery.data])
  const appointmentProducts = useMemo(
    () =>
      (productsQuery.data ?? [])
        .filter(product => product.active && product.type === 'APPOINTMENTS_SERVICE')
        .map(product => ({ id: product.id, name: product.name })),
    [productsQuery.data],
  )
  // Sin leer al equipo o los servicios, un select vacío diría que no hay ninguno: se quita lo que depende de ellos y queda el aviso.
  const sinEquipo = canReadTeam && teamQuery.data === undefined
  const sinServicios = canReadMenu && productsQuery.data === undefined

  return (
    <section className="space-y-3" data-tour="reservation-settings-staffing">
      <div>
        <h2 className="text-base font-semibold">{t('settings.sections.staffing')}</h2>
        <p className="text-sm text-muted-foreground">{t('settings.staffing.sectionHelp')}</p>
      </div>

      <AvisoDeCarga query={teamQuery} hayDatos={teamQuery.data !== undefined} />
      <AvisoDeCarga query={productsQuery} hayDatos={productsQuery.data !== undefined} />
      {accessLoading || teamQuery.isLoading || productsQuery.isLoading ? (
        <Card className="flex min-h-28 items-center justify-center border-input">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {!sinEquipo && !sinServicios && (
            <ProductStaffEditor
              venueId={venueId}
              members={members}
              products={appointmentProducts}
              canRead={canReadTeam && canReadMenu}
              canUpdate={can('menu:update')}
            />
          )}
          {!sinEquipo && (
            <StaffScheduleEditor
              venueId={venueId}
              venueHours={venueHours}
              members={members}
              canRead={canReadTeam}
              canUpdate={can('teams:update')}
            />
          )}
        </div>
      )}
    </section>
  )
}
