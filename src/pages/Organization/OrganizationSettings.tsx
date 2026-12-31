import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { TpvSettingsFields } from '@/components/tpv/TpvSettingsFields'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { GlassCard } from '@/components/ui/glass-card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { AuthContext, useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { mensajeDelServidor4xx } from '@/utils/apiError'
import { useOrgTpvDefaults, useOrgTpvStats, useUpsertOrgTpvDefaults } from '@/hooks/useStoresAnalysis'
import { getOrganization, updateOrganization, type OrganizationInfo } from '@/services/organization.service'
import type { TpvSettings } from '@/services/tpv-settings.service'
import type { Venue } from '@/types'
import { ORG_DEFAULT_TPV_SETTINGS } from './orgTpvDefaults'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Info, Loader2, Mail, Monitor, Phone, Receipt, Save, Settings, TrendingUp } from 'lucide-react'
import React, { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useParams } from 'react-router-dom'
import { z } from 'zod'
import OrgCommissionConfigSection from '@/pages/Commissions/components/OrgCommissionConfigSection'

const createOrganizationSchema = (t: (key: string) => string) =>
  z.object({
    name: z.string().min(1, t('settings.validation.nameRequired')),
    email: z.string().email(t('settings.validation.emailInvalid')),
    phone: z.string().min(1, t('settings.validation.phoneRequired')),
    taxId: z.string().nullable(),
    billingEmail: z.string().email(t('settings.validation.emailInvalid')).nullable().or(z.literal('')),
  })

type OrganizationFormData = z.infer<ReturnType<typeof createOrganizationSchema>>

const OrganizationSettings: React.FC = () => {
  const { t } = useTranslation('organization')
  // Al regresar de una comisión del negocio se vuelve a su pestaña, no a «General».
  const vuelveA = (useLocation().state as { pestana?: string } | null)?.pestana
  const [activeOrgTab, setActiveOrgTab] = useState<'general' | 'tpv' | 'commissions'>(vuelveA === 'commissions' ? 'commissions' : 'general')
  const { orgId } = useParams<{ orgId: string }>()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  // El servidor sólo deja cambiar los datos de la org a su dueño (ronda 3); la página deja entrar también al OWNER de una
  // sucursal, así que aquí se pregunta lo mismo que el servidor: quien no es dueño de la org los ve en sólo lectura.
  const { user } = useAuth()
  const generalSoloLectura = !isOrganizationOwner(user, orgId)

  const organizationQuery = useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => getOrganization(orgId!),
    enabled: !!orgId,
  })
  const { data: organization, isLoading } = organizationQuery

  const form = useForm<OrganizationFormData>({
    resolver: zodResolver(createOrganizationSchema(t)),
    values: organization
      ? {
          name: organization.name,
          email: organization.email,
          phone: organization.phone,
          taxId: organization.taxId,
          billingEmail: organization.billingEmail,
        }
      : undefined,
  })

  const updateMutation = useMutation({
    mutationFn: (data: Partial<OrganizationInfo>) => updateOrganization(orgId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization', orgId] })
      queryClient.invalidateQueries({ queryKey: ['organization', 'stats', orgId] })
      toast({ title: t('settings.updateSuccess') })
    },
    onError: error => {
      toast({ title: mensajeDelServidor4xx(error) ?? t('settings.updateError'), variant: 'destructive' })
    },
  })

  const onSubmit = (data: OrganizationFormData) => {
    updateMutation.mutate({
      name: data.name,
      email: data.email,
      phone: data.phone,
      taxId: data.taxId || null,
      billingEmail: data.billingEmail || null,
    })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div>
        <PageTitleWithInfo
          title={
            <>
              <Settings className="h-7 w-7 text-primary" />
              <span>{t('settings.title')}</span>
            </>
          }
          className="text-2xl font-semibold text-foreground flex items-center gap-2"
          tooltip={t('info.settings', {
            defaultValue: 'Configura datos legales y facturacion de la organizacion.',
          })}
        />
        <p className="text-sm text-muted-foreground mt-1">{t('settings.subtitle')}</p>
      </div>

      {/* Tabs */}
      <Button variant="outline" asChild>
        <Link to={`/organizations/${orgId}/settings/service-courses`}>{t('sidebar.serviceCourses')}</Link>
      </Button>
      <Tabs value={activeOrgTab} onValueChange={v => setActiveOrgTab(v as any)}>
        <div className="border-b border-border">
          <nav className="flex items-center gap-6">
            <button
              onClick={() => setActiveOrgTab('general')}
              className={`relative pb-3 text-sm font-medium transition-colors flex items-center gap-1.5 ${
                activeOrgTab === 'general' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Building2 className="h-4 w-4" />
              {t('settings.tabGeneral', { defaultValue: 'General' })}
              {activeOrgTab === 'general' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              onClick={() => setActiveOrgTab('tpv')}
              className={`relative pb-3 text-sm font-medium transition-colors flex items-center gap-1.5 ${
                activeOrgTab === 'tpv' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Monitor className="h-4 w-4" />
              {t('settings.tabTpv', { defaultValue: 'TPV' })}
              {activeOrgTab === 'tpv' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
            <button
              onClick={() => setActiveOrgTab('commissions')}
              className={`relative pb-3 text-sm font-medium transition-colors flex items-center gap-1.5 ${
                activeOrgTab === 'commissions' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <TrendingUp className="h-4 w-4" />
              {t('settings.tabCommissions', { defaultValue: 'Comisiones' })}
              {activeOrgTab === 'commissions' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
            </button>
          </nav>
        </div>

        {/* ── General Tab ─────────────────────────────────────────────── */}
        <TabsContent value="general" className="mt-6">
          {/* Sin la lectura, guardar borraría el RFC y el correo de facturación. Las otras pestañas no dependen de ella. */}
          <AvisoDeCarga query={organizationQuery} hayDatos={organization !== undefined} />
          {organization !== undefined && (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                {generalSoloLectura && (
                  <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 px-3 py-2.5">
                    <Info className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                    <p className="text-xs text-muted-foreground">{t('settings.generalSoloDuenoOrg')}</p>
                  </div>
                )}
                {/* Un solo interruptor deshabilita todos los campos y el botón: el `disabled` nativo del fieldset. */}
                <fieldset disabled={generalSoloLectura} className="space-y-6">
                  {/* General Information */}
                  <GlassCard className="p-6">
                    <div className="flex items-center gap-3 mb-5">
                      <div className="p-2 rounded-xl bg-linear-to-br from-blue-500/20 to-blue-500/5">
                        <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      </div>
                      <div>
                        <h3 className="font-medium text-sm">{t('settings.generalInfo')}</h3>
                        <p className="text-xs text-muted-foreground">{t('settings.generalInfoDesc')}</p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <FormField
                        control={form.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-medium text-muted-foreground">{t('settings.name')}</FormLabel>
                            <FormControl>
                              <Input {...field} className="h-10" />
                            </FormControl>
                            <FormDescription className="text-xs">{t('settings.nameDesc')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <Separator className="opacity-50" />

                      <div className="grid gap-4 md:grid-cols-2">
                        <FormField
                          control={form.control}
                          name="email"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-medium text-muted-foreground">{t('settings.email')}</FormLabel>
                              <FormControl>
                                <div className="relative">
                                  <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                  <Input {...field} className="pl-10 h-10" />
                                </div>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="phone"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-medium text-muted-foreground">{t('settings.phone')}</FormLabel>
                              <FormControl>
                                <div className="relative">
                                  <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                  <Input {...field} className="pl-10 h-10" />
                                </div>
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                  </GlassCard>

                  {/* Billing Information */}
                  <GlassCard className="p-6">
                    <div className="flex items-center gap-3 mb-5">
                      <div className="p-2 rounded-xl bg-linear-to-br from-emerald-500/20 to-emerald-500/5">
                        <Receipt className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <div>
                        <h3 className="font-medium text-sm">{t('settings.billingInfo')}</h3>
                        <p className="text-xs text-muted-foreground">{t('settings.billingInfoDesc')}</p>
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="taxId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-medium text-muted-foreground">{t('settings.taxId')}</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value || ''}
                                placeholder={t('settings.taxIdPlaceholder', { defaultValue: 'RFC' })}
                                className="h-10"
                              />
                            </FormControl>
                            <FormDescription className="text-xs">{t('settings.taxIdDesc')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="billingEmail"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-medium text-muted-foreground">{t('settings.billingEmail')}</FormLabel>
                            <FormControl>
                              <div className="relative">
                                <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                  {...field}
                                  value={field.value || ''}
                                  className="pl-10 h-10"
                                  placeholder={t('settings.billingEmailPlaceholder', { defaultValue: 'facturacion@empresa.com' })}
                                />
                              </div>
                            </FormControl>
                            <FormDescription className="text-xs">{t('settings.billingEmailDesc')}</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </GlassCard>

                  {/* Save */}
                  <div className="flex justify-end">
                    <Button type="submit" disabled={updateMutation.isPending || !form.formState.isDirty} size="sm">
                      {updateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                      {t('settings.save')}
                    </Button>
                  </div>
                </fieldset>
              </form>
            </Form>
          )}
        </TabsContent>

        {/* ── TPV Tab ──────────────────────────────────────────────────── */}
        <TabsContent value="tpv" className="mt-6">
          <OrgTpvConfigSection orgId={orgId!} />
        </TabsContent>

        {/* ── Commissions Tab ────────────────────────────────────────── */}
        <TabsContent value="commissions" className="mt-6 space-y-6">
          {/* Con `key`: al pasar directo a otra organización se cierra lo que quedó abierto de la anterior (crear, eliminar). */}
          <ComisionesDeLaOrg key={orgId} orgId={orgId!} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// =============================================================================
// ORG TPV CONFIG SECTION
// =============================================================================

/** La dirección de esta página no trae sucursal: con cuál de ESTA organización se le pregunta al servidor. */
function useSedeDeLaOrg(orgId: string) {
  const { user, activeVenue, allVenues } = useAuth()
  return useMemo(() => {
    if (activeVenue?.organizationId === orgId) return activeVenue
    return ([...(user?.venues ?? []), ...(allVenues ?? [])].find(v => v.organizationId === orgId) as Venue | undefined) ?? null
  }, [activeVenue, allVenues, orgId, user?.venues])
}

/**
 * Las secciones de comisiones preguntan por «la sucursal activa». Aquí es siempre una de ESTA organización: al recargar no hay ninguna (salían
 * vacías) y la que quedó activa puede ser de otra (enseñaban y guardaban las comisiones de ésa). hz:99f43982:D1
 */
function ComisionesDeLaOrg({ orgId }: { orgId: string }) {
  const auth = useAuth()
  const activeVenue = useSedeDeLaOrg(orgId)
  return (
    <AuthContext.Provider value={{ ...auth, activeVenue }}>
      <SeccionesDeComisiones />
    </AuthContext.Provider>
  )
}

function SeccionesDeComisiones() {
  const { t } = useTranslation()
  const { access, can, isLoading, refresh } = useAccess()
  if (isLoading) return <Skeleton className="h-40 w-full rounded-2xl" />
  if (!access) {
    return (
      <SummaryQueryBoundary isError message={t('common:loadFailure.empty')} retryLabel={t('common:retry')} onRetry={refresh}>
        {null}
      </SummaryQueryBoundary>
    )
  }
  if (!can('commissions:org-manage')) {
    return <p className="text-sm text-muted-foreground">{t('common:routeProtection.noPermissionSection')}</p>
  }
  // Aquí iba «Configuración de pagos del negocio»: se quitó porque nada leía lo que guardaba. Cada cuánto se paga y cómo se elige en Pago al
  // personal (hz:6f171c72:D2).
  return <OrgCommissionConfigSection />
}

export function OrgTpvConfigSection({ orgId }: { orgId: string }) {
  const { t } = useTranslation('organization')
  const { t: tTpv } = useTranslation('tpv')
  const { toast } = useToast()
  const { user } = useAuth()
  const venueId = useSedeDeLaOrg(orgId)?.id ?? null

  const orgDefaultsQuery = useOrgTpvDefaults({ venueId })
  const { data: orgDefaults, isLoading, isSuccess } = orgDefaultsQuery
  // Sin leer no se enseñan los valores de fábrica como si fueran los suyos: sin internet la consulta se pausa sin marcar error, y sin
  // sucursal a la cual preguntar nunca corre.
  const sinLeer = orgDefaults === undefined && (falloDeCarga(orgDefaultsQuery) || orgDefaultsQuery.fetchStatus === 'idle')
  const { data: stats } = useOrgTpvStats({ venueId })
  const upsertMutation = useUpsertOrgTpvDefaults({ venueId })
  // El servidor empuja estos ajustes a TODAS las terminales de todas las sucursales y sólo deja cambiarlos al dueño de la
  // ORGANIZACIÓN. La página deja entrar también al OWNER de una sucursal: aquí se pregunta lo mismo que el servidor. Si la
  // lectura falló —o todavía no responde (ronda 3, Codex)— tampoco se edita: el formulario tendría los valores de
  // fábrica y guardarlos pisaría los reales.
  const esDuenoDeLaOrg = isOrganizationOwner(user, orgId)
  const soloLectura = !esDuenoDeLaOrg || !isSuccess

  const [localSettings, setLocalSettings] = useState<TpvSettings>(ORG_DEFAULT_TPV_SETTINGS)
  const [hasChanges, setHasChanges] = useState(false)

  useEffect(() => {
    if (orgDefaults) {
      setLocalSettings({ ...ORG_DEFAULT_TPV_SETTINGS, ...(orgDefaults as Partial<TpvSettings>) })
      setHasChanges(false)
    } else if (!isLoading) {
      setLocalSettings(ORG_DEFAULT_TPV_SETTINGS)
      setHasChanges(false)
    }
  }, [orgDefaults, isLoading])

  const handleUpdate = (updates: Partial<TpvSettings>) => {
    setLocalSettings(prev => ({ ...prev, ...updates }))
    setHasChanges(true)
  }

  const handleSave = async () => {
    try {
      const result = await upsertMutation.mutateAsync(localSettings as Record<string, any>)
      setHasChanges(false)
      toast({
        title: tTpv('tpvSettings.orgSaveSuccess', { defaultValue: 'Configuracion guardada' }),
        description: tTpv('tpvSettings.orgTerminalsUpdated', {
          defaultValue: '{{count}} terminales actualizadas',
          count: result.terminalsUpdated,
        }),
      })
    } catch (error) {
      toast({ title: mensajeDelServidor4xx(error) ?? tTpv('tpvSettings.updateError'), variant: 'destructive' })
    }
  }

  const totalTerminals = stats?.totalTerminals ?? 0

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            {t('settings.tpvConfigDesc', {
              defaultValue: 'Configuracion por defecto para todas las terminales de la organizacion.',
            })}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {totalTerminals > 0 && (
            <Badge variant="secondary" className="text-xs font-normal">
              {totalTerminals} {totalTerminals === 1 ? 'terminal' : 'terminales'}
            </Badge>
          )}
          <Button onClick={handleSave} disabled={soloLectura || !hasChanges || upsertMutation.isPending} size="sm">
            {upsertMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {tTpv('tpvSettings.saveAndApply', { defaultValue: 'Guardar y aplicar' })}
          </Button>
        </div>
      </div>

      {!esDuenoDeLaOrg && (
        <div className="flex items-start gap-2 rounded-lg border border-input bg-muted/40 px-3 py-2.5">
          <Info className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground">{t('settings.tpvSoloDuenoOrg')}</p>
        </div>
      )}

      {/* Info banner */}
      {!soloLectura && totalTerminals > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 dark:border-blue-800/50 bg-blue-50/50 dark:bg-blue-950/20 px-3 py-2.5">
          <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
          <p className="text-xs text-blue-700 dark:text-blue-300">
            {t('settings.tpvConfigBanner', {
              defaultValue:
                'Los cambios se aplicaran a todas las {{count}} terminales de la organizacion al presionar "Guardar y aplicar".',
              count: totalTerminals,
            })}
          </p>
        </div>
      )}

      {/* Venue breakdown */}
      {stats && stats.venues.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {stats.venues.map(venue => (
            <span key={venue.id} className="text-xs text-muted-foreground bg-muted/60 px-2 py-1 rounded-md">
              {venue.name}: {venue.terminalCount}
            </span>
          ))}
        </div>
      )}

      {orgDefaults !== undefined && <AvisoDeCarga query={orgDefaultsQuery} hayDatos />}

      {/* Settings fields */}
      {sinLeer ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-destructive">{t('settings.tpvLoadError')}</p>
          {falloDeCarga(orgDefaultsQuery) && <BotonReintentar query={orgDefaultsQuery} />}
        </div>
      ) : orgDefaults === undefined ? (
        <div className="space-y-3">
          <div className="h-14 bg-muted/40 animate-pulse rounded-2xl" />
          <div className="h-14 bg-muted/40 animate-pulse rounded-2xl" />
          <div className="h-14 bg-muted/40 animate-pulse rounded-2xl" />
        </div>
      ) : (
        <TpvSettingsFields
          settings={localSettings}
          onUpdate={handleUpdate}
          isPending={upsertMutation.isPending}
          disabled={soloLectura}
          mode="org"
        />
      )}
    </div>
  )
}

export default OrganizationSettings
