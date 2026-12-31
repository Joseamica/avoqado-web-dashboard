import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPulse } from '@/components/ui/status-pulse'
import { useVenueDateTime } from '@/utils/datetime'
import { getDateFnsLocale } from '@/utils/i18n-locale'
import { getTerminalStatusInfo } from '@/lib/terminal-status'
import { canHardDeleteDevice, canOfferActivation, canSendCommand, getDeviceActionPolicy, remoteActivationBlock } from '@/pages/Tpv/deviceCapabilities'
import { useAuth } from '@/context/AuthContext'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import {
  getOrgTerminalById,
  getOrgAppVersions,
  type OrgTerminal,
  type OrgTerminalCommand,
  type OrgAppEnvironment,
} from '@/services/organizationDashboard.service'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useQuery } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import {
  ArrowRightLeft,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Lock,
  LogOut,
  RefreshCcw,
  RefreshCw,
  Unlock,
  UserPlus,
  Wrench,
  Zap,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TpvCommandType } from '@/types/tpv-commands'

interface OrgTerminalDrawerProps {
  orgId: string
  terminalId: string | null
  fromCache?: OrgTerminal | null
  onClose: () => void
  onCommand: (terminal: OrgTerminal, command: OrgTerminalCommand) => void
  /** Push a specific app version to the terminal (REQUEST_UPDATE w/ versionCode). */
  onUpdateVersion?: (terminal: OrgTerminal, versionCode: number, versionName: string) => void
  onEditMerchants?: (terminal: OrgTerminal) => void
  onDelete?: (terminal: OrgTerminal) => void
  onEdit?: (terminal: OrgTerminal) => void
  onGenerateActivationCode?: (terminal: OrgTerminal) => void
  onRemoteActivate?: (terminal: OrgTerminal) => void
  /**
   * Cerrar las sesiones abiertas EN ESTE APARATO.
   *
   * No es lo mismo que «cerrar sesión en todos mis dispositivos», que va por PERSONA y la sacaría
   * también de su propio teléfono. Esto es para la tablet perdida, robada, o la que se llevó
   * alguien que ya no trabaja aquí.
   */
  onRevokeSessions?: (terminal: OrgTerminal) => void
  /** Open the venue-migration wizard for this terminal (OWNER only). */
  onMigrate?: (terminal: OrgTerminal) => void
  /** Open the standalone "give a person access" dialog for this terminal's venue (OWNER only). */
  onGrantAccess?: (terminal: OrgTerminal) => void
  isLockUnlockBusy?: boolean
  isRemoteActivateBusy?: boolean
}

export function OrgTerminalDrawer({
  orgId,
  terminalId,
  fromCache,
  onClose,
  onCommand,
  onUpdateVersion,
  onEditMerchants,
  onDelete,
  onEdit,
  onGenerateActivationCode,
  onRemoteActivate,
  onRevokeSessions,
  onMigrate,
  onGrantAccess,
  isLockUnlockBusy,
  isRemoteActivateBusy,
}: OrgTerminalDrawerProps) {
  const { t, i18n } = useTranslation('organization')
  const { formatDateTime } = useVenueDateTime()
  const dateFnsLocale = getDateFnsLocale(i18n.language)
  const [showDanger, setShowDanger] = useState(false)
  const [selectedVersion, setSelectedVersion] = useState<string>('')

  // Only fetch when the URL has a terminal id we don't have in the list cache
  const { data: fetched, isLoading } = useQuery({
    queryKey: ['org-terminal', orgId, terminalId],
    queryFn: () => getOrgTerminalById(orgId, terminalId!),
    enabled: !!terminalId && !fromCache,
  })

  const terminal: OrgTerminal | null = fromCache ?? fetched ?? null
  const actionPolicy = getDeviceActionPolicy(terminal)
  const activationBlock = remoteActivationBlock(terminal?.serialNumber, terminal?.venue.id, terminal?.migration)
  const supportsCommand = (command: TpvCommandType) => canSendCommand(terminal, command)
  // Borrar de fábrica y cambiar el comercio son del DUEÑO DE LA ORGANIZACIÓN: el servidor los rechaza a
  // cualquier otro (requireOrgOwner). La página deja entrar también al OWNER de una sucursal, así que aquí se
  // pregunta lo mismo que el servidor.
  const { user } = useAuth()
  const esDuenoDeLaOrg = isOrganizationOwner(user, orgId)

  // Infer the build environment from the terminal's version suffix
  // ("2.4.2-sandbox" → SANDBOX, otherwise PRODUCTION) so we list the right
  // versions to push. Matches how AppUpdate.versionName stores the suffix.
  const appEnvironment: OrgAppEnvironment = useMemo(
    () => (terminal?.version?.toLowerCase().includes('sandbox') ? 'SANDBOX' : 'PRODUCTION'),
    [terminal?.version],
  )

  const { data: appVersions } = useQuery({
    queryKey: ['org-app-versions', orgId, appEnvironment],
    queryFn: () => getOrgAppVersions(orgId, appEnvironment),
    enabled: !!terminalId && !!onUpdateVersion && supportsCommand(TpvCommandType.REQUEST_UPDATE),
  })

  const versions = useMemo(() => appVersions ?? [], [appVersions])
  const latestVersion = versions.find(v => v.isLatest) ?? versions[0] ?? null

  // Default the dropdown to the latest version once the list loads.
  useEffect(() => {
    if (!selectedVersion && latestVersion) setSelectedVersion(String(latestVersion.versionCode))
  }, [latestVersion, selectedVersion])

  // Reset selection when switching terminals.
  useEffect(() => {
    setSelectedVersion('')
  }, [terminalId])

  useEffect(() => {
    if (!terminalId) setShowDanger(false)
  }, [terminalId])

  const open = !!terminalId
  const info = terminal
    ? getTerminalStatusInfo({ status: terminal.status, lastHeartbeat: terminal.lastHeartbeat, isLocked: terminal.isLocked })
    : null
  const statusLabel = info
    ? t(`terminals.status.${info.statusKey === 'pending' ? 'pending' : info.statusKey}` as const, {
        defaultValue: info.statusKey,
      })
    : ''

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-xl p-0 flex flex-col">
        {/* Header */}
        {/* pr-12: deja libre la «X» que SheetContent pinta arriba a la derecha */}
        <div className="flex items-start gap-3 border-b border-input bg-muted/30 py-4 pl-5 pr-12">
          {info && <StatusPulse status={info.pulseStatus} size="md" className="mt-1.5" />}
          <div className="flex-1 min-w-0">
            {terminal ? (
              <>
                <h2 className="text-base font-semibold truncate">{terminal.name}</h2>
                <p className="text-xs text-muted-foreground truncate">
                  {terminal.venue.name}
                  {terminal.serialNumber && (
                    <>
                      {' '}
                      · <span className="font-mono">{terminal.serialNumber}</span>
                    </>
                  )}
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="text-xs">{statusLabel}</span>
                  {terminal.isLocked && (
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] gap-0.5">
                      <Lock className="h-2.5 w-2.5" />
                      {t('terminals.status.locked')}
                    </Badge>
                  )}
                </div>
              </>
            ) : (
              <>
                <Skeleton className="h-5 w-44 mb-1.5" />
                <Skeleton className="h-3 w-64" />
              </>
            )}
          </div>
        </div>

        {/* Actions row */}
        {terminal && (
          <div className="flex flex-wrap gap-1.5 border-b border-input bg-background px-5 py-2.5">
            {onEdit && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onEdit(terminal)}>
                {t('terminals.actions.edit')}
              </Button>
            )}
            {supportsCommand(TpvCommandType.RESTART) && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onCommand(terminal, 'RESTART')}>
                <RefreshCw className="h-3.5 w-3.5" />
                {t('terminals.actions.restart')}
              </Button>
            )}
            {supportsCommand(TpvCommandType.SYNC_DATA) && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onCommand(terminal, 'SYNC_DATA')}>
                <RefreshCcw className="h-3.5 w-3.5" />
                {t('terminals.actions.syncData', { defaultValue: 'Sincronizar' })}
              </Button>
            )}
            {terminal.isLocked && supportsCommand(TpvCommandType.UNLOCK) ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                disabled={isLockUnlockBusy}
                onClick={() => onCommand(terminal, 'UNLOCK')}
              >
                <Unlock className="h-3.5 w-3.5" />
                {t('terminals.actions.unlock')}
              </Button>
            ) : !terminal.isLocked && supportsCommand(TpvCommandType.LOCK) ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                disabled={isLockUnlockBusy}
                onClick={() => onCommand(terminal, 'LOCK')}
              >
                <Lock className="h-3.5 w-3.5" />
                {t('terminals.actions.lock')}
              </Button>
            ) : null}
            {terminal.status === 'MAINTENANCE' && supportsCommand(TpvCommandType.EXIT_MAINTENANCE) ? (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onCommand(terminal, 'EXIT_MAINTENANCE')}>
                <Wrench className="h-3.5 w-3.5" />
                {t('terminals.actions.exitMaintenance')}
              </Button>
            ) : terminal.status !== 'MAINTENANCE' && supportsCommand(TpvCommandType.MAINTENANCE_MODE) ? (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onCommand(terminal, 'MAINTENANCE_MODE')}>
                <Wrench className="h-3.5 w-3.5" />
                {t('terminals.actions.maintenance')}
              </Button>
            ) : null}
            {canOfferActivation(terminal) && supportsCommand(TpvCommandType.REMOTE_ACTIVATE) && onRemoteActivate && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5"
                disabled={isRemoteActivateBusy || !!activationBlock}
                onClick={() => onRemoteActivate(terminal)}
              >
                <Zap className="h-3.5 w-3.5" />
                {t('terminals.actions.remoteActivate', { defaultValue: 'Activar' })}
              </Button>
            )}
            {canOfferActivation(terminal) && onGenerateActivationCode && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onGenerateActivationCode(terminal)}>
                {t('terminals.actions.generateCode')}
              </Button>
            )}
            {onRevokeSessions && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-destructive hover:text-destructive"
                onClick={() => onRevokeSessions(terminal)}
              >
                <LogOut className="h-3.5 w-3.5" />
                {t('terminals.actions.revokeSessions', { defaultValue: 'Cerrar sesiones' })}
              </Button>
            )}
            {/* Renglón y no globo: también se lee en una tablet (hz:4c6cc82a:D13). */}
            {canOfferActivation(terminal) && supportsCommand(TpvCommandType.REMOTE_ACTIVATE) && onRemoteActivate && activationBlock && (
              <p className="w-full text-xs text-muted-foreground">
                {activationBlock === 'NoSerial' ? t('terminals.actions.remoteActivateNoSerial') : t('terminals.actions.remoteActivateMoving')}
              </p>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {isLoading && !terminal && (
            <div className="space-y-4">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          )}

          {!isLoading && !terminal && terminalId && <p className="text-sm text-muted-foreground">{t('terminals.drawer.notFound')}</p>}

          {terminal && (
            <>
              {/* Identity */}
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t('terminals.drawer.identity')}
                </h3>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <FieldRow label={t('terminals.drawer.identityFields.serial')} value={terminal.serialNumber ?? '—'} mono />
                  <FieldRow label={t('terminals.drawer.identityFields.type')} value={terminal.type} />
                  <FieldRow label={t('terminals.drawer.identityFields.brand')} value={terminal.brand ?? '—'} />
                  <FieldRow label={t('terminals.drawer.identityFields.model')} value={terminal.model ?? '—'} />
                  <FieldRow label={t('terminals.drawer.identityFields.version')} value={terminal.version ?? '—'} mono />
                  <FieldRow label={t('terminals.drawer.identityFields.ip')} value={terminal.ipAddress ?? '—'} mono />
                  <FieldRow
                    label={t('terminals.drawer.identityFields.lastSeen')}
                    value={
                      terminal.lastHeartbeat
                        ? `${formatDistanceToNow(new Date(terminal.lastHeartbeat), { addSuffix: true, locale: dateFnsLocale })} · ${formatDateTime(terminal.lastHeartbeat)}`
                        : '—'
                    }
                  />
                </dl>
              </section>

              {/* Update app version (OWNER pushes a build; operator authorizes on the TPV) */}
              {onUpdateVersion && supportsCommand(TpvCommandType.REQUEST_UPDATE) && versions.length > 0 && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('terminals.drawer.updateApp', { defaultValue: 'Actualizar aplicación' })}
                  </h3>
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <Select value={selectedVersion} onValueChange={setSelectedVersion}>
                        <SelectTrigger className="h-9">
                          <SelectValue placeholder={t('terminals.drawer.selectVersion', { defaultValue: 'Selecciona versión' })} />
                        </SelectTrigger>
                        <SelectContent>
                          {versions.map(v => (
                            <SelectItem key={v.versionCode} value={String(v.versionCode)}>
                              {v.versionName}
                              {v.isLatest ? ` · ${t('terminals.drawer.latest', { defaultValue: 'más reciente' })}` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      size="sm"
                      className="h-9 gap-1.5 cursor-pointer"
                      disabled={!selectedVersion}
                      onClick={() => {
                        const v = versions.find(x => String(x.versionCode) === selectedVersion)
                        if (v) onUpdateVersion(terminal, v.versionCode, v.versionName)
                      }}
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      {t('terminals.actions.update', { defaultValue: 'Actualizar' })}
                    </Button>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {t('terminals.drawer.updateAppHint', {
                      defaultValue: 'El operador deberá autorizar la instalación en la terminal.',
                    })}
                  </p>
                </section>
              )}

              {/* Health */}
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('terminals.drawer.health')}</h3>
                {terminal.healthScore === null ? (
                  <p className="text-sm text-muted-foreground">{t('terminals.drawer.healthNoData')}</p>
                ) : (
                  <div className="flex items-baseline gap-2">
                    <span className={`text-2xl font-semibold ${healthColor(terminal.healthScore)}`}>{terminal.healthScore}%</span>
                    <span className="text-xs text-muted-foreground">{t('terminals.drawer.healthScore')}</span>
                  </div>
                )}
              </section>

              {/* Merchants */}
              {actionPolicy.canConfigurePayments && <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('terminals.drawer.merchants')}</h3>
                  {onEditMerchants && esDuenoDeLaOrg && (
                    <Button variant="ghost" size="sm" className="h-7 text-xs cursor-pointer" onClick={() => onEditMerchants(terminal)}>
                      {t('terminals.drawer.merchantsEdit')}
                    </Button>
                  )}
                </div>
                {terminal.assignedMerchantIds.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('terminals.drawer.merchantsNone')}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {terminal.assignedMerchantIds.map(id => (
                      <Badge key={id} variant="outline" className="font-mono text-[10px]">
                        {id.slice(0, 8)}…
                      </Badge>
                    ))}
                  </div>
                )}
              </section>}

              {/* Danger zone */}
              <section>
                <button
                  type="button"
                  onClick={() => setShowDanger(v => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold uppercase tracking-wide text-destructive cursor-pointer"
                >
                  <span>{t('terminals.drawer.dangerZone')}</span>
                  {showDanger ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showDanger && (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {/* No venue-scoped <PermissionGate> here: the org dashboard has NO active
                        venue, so useAccess().can() resolves to false (access is null) — it would
                        hide this for everyone, even SUPERADMIN. Authorization is already enforced
                        at the org route level (OrganizationLayout: SUPERADMIN or OWNER-in-this-org)
                        and by the backend (requireOrgOwner). `onMigrate` is only wired in that
                        gated context. Grant access, migrate and factory reset go further: OrganizationLayout
                        also lets in the OWNER of a single branch, and the backend (requireOrgOwner) rejects
                        them, so they ask the same question as the server (isOrganizationOwner). */}
                    {onGrantAccess && esDuenoDeLaOrg && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 justify-start cursor-pointer gap-1.5"
                        onClick={() => onGrantAccess(terminal)}
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        {t('terminals.actions.grantAccess', { defaultValue: 'Dar acceso a una persona' })}
                      </Button>
                    )}
                    {onMigrate && esDuenoDeLaOrg && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 justify-start cursor-pointer gap-1.5"
                        onClick={() => onMigrate(terminal)}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        {t('terminals.actions.migrate', { defaultValue: 'Migrar a otra sucursal' })}
                      </Button>
                    )}
                    {esDuenoDeLaOrg && supportsCommand(TpvCommandType.FACTORY_RESET) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 justify-start text-destructive hover:text-destructive"
                        onClick={() => onCommand(terminal, 'FACTORY_RESET')}
                      >
                        {t('terminals.actions.factoryReset', { defaultValue: 'Factory Reset' })}
                      </Button>
                    )}
                    {onDelete && canHardDeleteDevice(terminal.capabilities, terminal.selfRegistered, terminal.type) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 justify-start text-destructive hover:text-destructive"
                        onClick={() => onDelete(terminal)}
                      >
                        {t('terminals.actions.delete')}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function FieldRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`text-sm ${mono ? 'font-mono' : ''} truncate`}>{value}</dd>
    </>
  )
}

function healthColor(score: number) {
  if (score >= 80) return 'text-green-600 dark:text-green-400'
  if (score >= 50) return 'text-amber-600 dark:text-amber-400'
  return 'text-red-600 dark:text-red-400'
}
