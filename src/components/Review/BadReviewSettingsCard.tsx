import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Bell, AlertTriangle, Plus, Star, X } from 'lucide-react'

import api from '@/api'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { useGuardandoFicha } from '@/hooks/useGuardandoFicha'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { preguntasDelGiro } from '@/config/preguntasDelGiro'
import { deriveBusinessCategory } from '@/config/sector-terminology'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useRoleConfig } from '@/hooks/use-role-config'
import { StaffRole, VenueSettings } from '@/types'

const AVAILABLE_ROLES: StaffRole[] = [StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER, StaffRole.CASHIER, StaffRole.WAITER]

const THRESHOLD_OPTIONS = [
  { value: '1', labelKey: 'settings.badReviews.threshold.1star' },
  { value: '2', labelKey: 'settings.badReviews.threshold.2stars' },
  { value: '3', labelKey: 'settings.badReviews.threshold.3stars' },
  { value: '4', labelKey: 'settings.badReviews.threshold.4stars' },
]

/** El mismo tope del SERVIDOR (`PREGUNTA_DE_CALIFICACION_MAX`). */
const PREGUNTA_MAX = 60
const EXTRAS_MAX = 2

interface BadReviewSettings {
  notifyBadReviews: boolean
  badReviewThreshold: number
  badReviewAlertRoles: StaffRole[]
  /** Las preguntas sólo viajan si cambiaron: en Gratis el SERVIDOR rechaza las guardadas, y con ellas las alertas. */
  reviewQuestion?: string
  reviewExtraQuestions?: string[]
}

interface BadReviewSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const Estrellas = ({ className }: { className: string }) => (
  <span className="flex shrink-0 justify-center gap-1" aria-hidden>
    {[1, 2, 3, 4, 5].map(n => (
      <Star key={n} className={`${className} fill-amber-400 text-amber-400`} />
    ))}
  </span>
)

export function BadReviewSettingsDialog({ open, onOpenChange }: BadReviewSettingsDialogProps) {
  const { venueId, venue, fullBasePath } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { t } = useTranslation('reviews')
  const { t: tCommon } = useTranslation()
  const { getDisplayName: getRoleDisplayName } = useRoleConfig()

  const [settings, setSettings] = useState<BadReviewSettings>({
    notifyBadReviews: true,
    badReviewThreshold: 3,
    badReviewAlertRoles: [StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER],
  })
  const [isDirty, setIsDirty] = useState(false)

  // Fetch venue settings
  const venueSettingsQuery = useQuery({
    queryKey: ['venue-settings', venueId],
    queryFn: async () => {
      const response = await api.get<VenueSettings>(`/api/v1/dashboard/venues/${venueId}/settings`)
      return response.data
    },
    enabled: !!venueId,
  })
  const { data: venueSettings, isLoading } = venueSettingsQuery
  const guardando = useGuardandoFicha(['venue-settings', venueId])
  // Sin la lectura, guardar pondría el umbral y los roles de fábrica encima de los reales.
  const lecturaLista = venueSettings !== undefined

  // Initialize settings from fetched data
  useEffect(() => {
    if (venueSettings) {
      setSettings({
        notifyBadReviews: venueSettings.notifyBadReviews ?? true,
        badReviewThreshold: venueSettings.badReviewThreshold ?? 3,
        badReviewAlertRoles: venueSettings.badReviewAlertRoles ?? [StaffRole.OWNER, StaffRole.ADMIN, StaffRole.MANAGER],
      })
      setIsDirty(false)
    }
  }, [venueSettings])

  // Update mutation
  const updateMutation = useMutation({
    mutationKey: ['venue-settings', venueId],
    mutationFn: async (data: BadReviewSettings) => {
      const response = await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, data)
      // Un SERVIDOR anterior descarta el campo y contesta 200: sin esto se diría «guardado» sin guardarlas.
      if (data.reviewExtraQuestions && !response.data?.reviewExtraQuestions) throw new Error('reviewExtraQuestions')
      return response.data
    },
    onSuccess: () => {
      toast({ title: t('settings.badReviews.toasts.updateSuccess') })
      setIsDirty(false)
      // Sigue «guardando» hasta releerlo: la lectura repone los campos y borraría lo que se escriba en medio.
      return queryClient.invalidateQueries({ queryKey: ['venue-settings', venueId] })
    },
    onError: () => {
      toast({
        title: t('settings.badReviews.toasts.updateError'),
        variant: 'destructive',
      })
    },
  })

  const handleToggleNotify = (checked: boolean) => {
    setSettings(prev => ({ ...prev, notifyBadReviews: checked }))
    setIsDirty(true)
  }

  const handleThresholdChange = (value: string) => {
    setSettings(prev => ({ ...prev, badReviewThreshold: parseInt(value) }))
    setIsDirty(true)
  }

  const handleRoleToggle = (role: StaffRole) => {
    setSettings(prev => {
      const roles = prev.badReviewAlertRoles.includes(role)
        ? prev.badReviewAlertRoles.filter(r => r !== role)
        : [...prev.badReviewAlertRoles, role]
      return { ...prev, badReviewAlertRoles: roles }
    })
    setIsDirty(true)
  }

  const principal = settings.reviewQuestion ?? venueSettings?.reviewQuestion ?? ''
  const extras = settings.reviewExtraQuestions ?? venueSettings?.reviewExtraQuestions ?? []
  const llave = (texto: string) => texto.trim().replace(/\s+/g, ' ').toLowerCase()
  const yaSalio = new Set([llave(principal) || llave(t('settings.question.placeholder'))])
  // Ninguna sale dos veces: ni la principal (también la de fábrica) ni otra igual.
  const distintas = extras.filter(texto => llave(texto) && !yaSalio.has(llave(texto)) && yaSalio.add(llave(texto)))
  const cambiarExtras = (reviewExtraQuestions: string[]) => {
    setSettings(prev => ({ ...prev, reviewExtraQuestions }))
    setIsDirty(true)
  }
  const sugeridas = preguntasDelGiro(venue?.type)
    .map(llave => t(`settings.question.suggestions.${llave}`))
    .filter(texto => ![principal, ...extras].includes(texto))
  const esComida = deriveBusinessCategory(venue?.type) === 'FOOD_SERVICE'

  const handleSave = () => {
    if (!lecturaLista) return
    const tocoPreguntas = settings.reviewQuestion !== undefined || settings.reviewExtraQuestions !== undefined
    const repetida = tocoPreguntas && distintas.length < extras.filter(llave).length
    updateMutation.mutate({ ...settings, ...(repetida && { reviewExtraQuestions: distintas }) })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <NoCerrarMientras guarda={guardando} sePuedeSalir tambienAlAbrir />
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5" />
            {t('settings.badReviews.title')}
          </DialogTitle>
          <DialogDescription>{t('settings.badReviews.description')}</DialogDescription>
        </DialogHeader>

        <AvisoDeCarga query={venueSettingsQuery} hayDatos={lecturaLista} />
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div>
          </div>
        ) : !lecturaLista ? null : (
          <div className="space-y-6">
            {/* Enable notifications toggle */}
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="notify-bad-reviews">{t('settings.badReviews.enableNotifications')}</Label>
                <p className="text-sm text-muted-foreground">{t('settings.badReviews.enableNotificationsDescription')}</p>
              </div>
              <Switch id="notify-bad-reviews" checked={settings.notifyBadReviews} onCheckedChange={handleToggleNotify} />
            </div>

            {/* Threshold selector */}
            {settings.notifyBadReviews && (
              <>
                <div className="space-y-2">
                  <Label>{t('settings.badReviews.thresholdLabel')}</Label>
                  <p className="text-sm text-muted-foreground">{t('settings.badReviews.thresholdDescription')}</p>
                  <Select value={String(settings.badReviewThreshold)} onValueChange={handleThresholdChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {THRESHOLD_OPTIONS.map(option => (
                        <SelectItem key={option.value} value={option.value}>
                          {t(option.labelKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2 mt-2 p-3 bg-muted/50 rounded-lg">
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                    <span className="text-sm text-muted-foreground">
                      {t('settings.badReviews.thresholdHint', { threshold: settings.badReviewThreshold })}
                    </span>
                  </div>
                </div>

                {/* Roles selector */}
                <div className="space-y-2">
                  <Label>{t('settings.badReviews.rolesLabel')}</Label>
                  <p className="text-sm text-muted-foreground">{t('settings.badReviews.rolesDescription')}</p>
                  <div className="grid grid-cols-2 gap-3 mt-2">
                    {AVAILABLE_ROLES.map(role => (
                      <div key={role} className="flex items-center space-x-2">
                        <Checkbox
                          id={`role-${role}`}
                          checked={settings.badReviewAlertRoles.includes(role)}
                          onCheckedChange={() => handleRoleToggle(role)}
                        />
                        <label htmlFor={`role-${role}`} className="text-sm font-medium leading-none cursor-pointer">
                          {getRoleDisplayName(role)}
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="border-t pt-6">
              <FeatureGate feature="GOOGLE_REVIEW_REDIRECT" sinToque>
                <div className="space-y-2">
                  <Label htmlFor="review-question">{t('settings.question.label')}</Label>
                  <p className="text-sm text-muted-foreground">{t('settings.question.description')}</p>
                  <Input
                    id="review-question"
                    value={principal}
                    maxLength={PREGUNTA_MAX}
                    placeholder={t('settings.question.placeholder')}
                    onChange={e => {
                      const reviewQuestion = e.target.value
                      setSettings(prev => ({ ...prev, reviewQuestion }))
                      setIsDirty(true)
                    }}
                  />
                  <p className="text-xs text-muted-foreground">{t('settings.question.hint', { max: PREGUNTA_MAX })}</p>

                  <p className="pt-2 text-sm text-muted-foreground">{t('settings.question.extraDescription')}</p>
                  {extras.map((texto, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        aria-label={`${t('settings.question.extraLabel')} ${i + 1}`}
                        value={texto}
                        maxLength={PREGUNTA_MAX}
                        placeholder={t('settings.question.extraLabel')}
                        onChange={e => cambiarExtras(extras.map((otra, j) => (j === i ? e.target.value : otra)))}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('settings.question.removeExtra')}
                        onClick={() => cambiarExtras(extras.filter((_, j) => j !== i))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  {/* Un SERVIDOR que todavía no las conoce las descartaría y diría «guardado». */}
                  {venueSettings?.reviewExtraQuestions && extras.length < EXTRAS_MAX && (
                    <div className="flex flex-wrap items-center gap-2">
                      {sugeridas.length > 0 && <span className="text-xs text-muted-foreground">{t('settings.question.suggested')}</span>}
                      {sugeridas.map(texto => (
                        <Button key={texto} type="button" variant="secondary" size="sm" onClick={() => cambiarExtras([...extras, texto])}>
                          {texto}
                        </Button>
                      ))}
                      <Button type="button" variant="outline" size="sm" onClick={() => cambiarExtras([...extras, ''])}>
                        <Plus className="mr-1 h-4 w-4" />
                        {t('settings.question.addExtra')}
                      </Button>
                    </div>
                  )}
                  {extras.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg bg-muted/50 p-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <span className="text-sm text-muted-foreground">{t('settings.question.moreIsLess')}</span>
                    </div>
                  )}

                  <p className="pt-2 text-sm font-medium">{t('settings.question.preview')}</p>
                  <div data-testid="vista-previa" className="space-y-3 rounded-lg border p-4 text-center">
                    <p className="break-words text-lg font-bold">{principal.trim() || t('settings.question.placeholder')}</p>
                    <Estrellas className="h-8 w-8" />
                    {distintas.map((texto, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 text-left text-sm">
                        <span className="min-w-0 break-words">{texto}</span>
                        <Estrellas className="h-4 w-4" />
                      </div>
                    ))}
                  </div>

                  <p className="pt-2 text-sm font-medium">{t('settings.question.where.title')}</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {['display', ...(esComida ? ['tables'] : []), 'terminal', 'receipt'].map(donde => (
                      <li key={donde}>{t(`settings.question.where.${donde}`)}</li>
                    ))}
                  </ul>
                  {!venueSettings.googleReviewLink && (
                    <p className="text-sm text-muted-foreground">
                      {t('settings.question.noGoogle')}{' '}
                      <Link to={`${fullBasePath}/settings/integrations/google`} className="font-medium text-foreground underline">
                        {t('settings.question.addGoogle')}
                      </Link>
                    </p>
                  )}
                </div>
              </FeatureGate>
            </div>

            {/* Save button */}
            <div className="flex justify-end pt-4 border-t">
              <Button onClick={handleSave} disabled={!isDirty || guardando}>
                {guardando ? t('settings.badReviews.saving') : tCommon('common.save')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
