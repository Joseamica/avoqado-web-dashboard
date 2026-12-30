import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { PERMISSION_CATEGORIES, CRITICAL_PERMISSIONS } from '@/lib/permissions/roleHierarchy'
import { formatPermissionLabel, permisosQueCoinciden } from '@/lib/permissions/permissionGroups'
import { anidarCasillas } from '@/lib/permissions/anidarCasillas'
import { AvisoDeDependencia, LineaNecesita, NotaDeLaCasilla, useDependenciasDelEditor } from './DependenciasDelEditor'

interface PermissionDetailPanelProps {
  categoryKey: string
  selectedPermissions: Set<string>
  defaultPermissions: string[]
  /**
   * Mapa permiso → el permiso MARCADO que lo implica. Si un permiso está aquí, su casilla
   * se bloquea y se explica por qué: el backend lo repone automáticamente, así que dejar
   * desmarcarlo sería mentirle al admin. Ver `PermissionToggle.impliedBy`.
   */
  impliedMap?: Map<string, string>
  onChange: (permission: string, enabled: boolean) => void
  disabled?: boolean
  isOwnRole?: boolean
  searchTerm?: string
}

interface PermissionGroup {
  id: string
  parentPermission?: string
  children: string[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Optional description for a permission (empty string if none exists).
 */
function getPermissionDescription(permission: string, t: (key: string, options?: { defaultValue?: string }) => string) {
  return t(`rolePermissions.permissionDescriptions.${permission.replace(/:/g, '_')}`, { defaultValue: '' })
}

/**
 * Build hierarchical groups from a flat permission list.
 * 3-part permissions (e.g. tpv:command:lock) are grouped under their 2-part
 * prefix (tpv:command). Groups with only 1 child are flattened back.
 */
function buildPermissionHierarchy(permissions: readonly string[]): {
  flatPermissions: string[]
  groups: PermissionGroup[]
} {
  const groupMap = new Map<string, string[]>()
  const flat: string[] = []

  for (const p of permissions) {
    const parts = p.split(':')
    if (parts.length >= 3) {
      const groupKey = parts.slice(0, 2).join(':')
      if (!groupMap.has(groupKey)) groupMap.set(groupKey, [])
      groupMap.get(groupKey)!.push(p)
    } else {
      flat.push(p)
    }
  }

  const groups: PermissionGroup[] = []
  const parentKeys = new Set<string>()

  for (const [groupKey, children] of groupMap) {
    // Single-child groups without an explicit parent → flatten
    if (children.length === 1 && !flat.includes(groupKey)) {
      flat.push(children[0])
      continue
    }

    const hasParent = flat.includes(groupKey)
    if (hasParent) parentKeys.add(groupKey)

    groups.push({
      id: groupKey,
      parentPermission: hasParent ? groupKey : undefined,
      children,
    })
  }

  return {
    flatPermissions: flat.filter(p => !parentKeys.has(p)),
    groups,
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Single permission checkbox row */
function PermissionRow({
  permission,
  isEnabled,
  isCritical,
  disabled,
  label,
  description,
  onChange,
  impliedBy = null,
  indented = false,
  estado,
  alTocar,
  t,
}: {
  permission: string
  isEnabled: boolean
  isCritical: boolean
  disabled: boolean
  label: string
  description: string
  onChange: (permission: string, enabled: boolean) => void
  /** Ver `PermissionToggle.impliedBy`: el permiso marcado que trae éste incluido. */
  impliedBy?: string | null
  indented?: boolean
  /** Casilla «a medias» de un permiso con otros colgando de él. */
  estado?: boolean | 'indeterminate'
  alTocar?: () => void
  t: (key: string) => string
}) {
  // Editor de roles con dependencias a la vista (hz:e255fb63:D3): apagada y le falta algo → en gris con «Necesita: X».
  const dep = useDependenciasDelEditor()
  const faltan = dep ? dep.faltan(permission) : []
  const fija = !!dep?.fijas?.has(permission)
  return (
    <div>
      <label
        className={cn(
          'flex items-start gap-3 py-2.5 px-1 rounded-lg cursor-pointer transition-colors',
          'hover:bg-accent/40',
          indented && 'pl-9',
          isCritical && 'cursor-not-allowed',
          (impliedBy || fija) && 'cursor-not-allowed bg-muted/40',
          disabled && 'cursor-not-allowed opacity-60',
        )}
      >
        <Checkbox
          checked={estado ?? isEnabled}
          onCheckedChange={checked => {
            if (isCritical || disabled || impliedBy || fija) return
            if (alTocar) alTocar()
            else if (dep) dep.pedir(permission, [permission], !!checked)
            else onChange(permission, !!checked)
          }}
          disabled={disabled || isCritical || !!impliedBy || fija}
          className={cn(
            'h-5 w-5 rounded mt-0.5 flex-shrink-0',
            (isEnabled || estado === 'indeterminate') &&
              'data-[state=checked]:bg-foreground data-[state=checked]:border-foreground data-[state=indeterminate]:bg-foreground data-[state=indeterminate]:border-foreground dark:data-[state=checked]:bg-foreground dark:data-[state=checked]:border-foreground dark:data-[state=indeterminate]:bg-foreground dark:data-[state=indeterminate]:border-foreground',
          )}
        />
        <div className="flex-1 min-w-0">
          <span className={cn('text-sm select-none', isEnabled ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
          {!isEnabled && <LineaNecesita faltan={faltan} />}
          {impliedBy && (
            <span className="ml-2 text-xs text-muted-foreground italic">
              {t('rolePermissions.impliedByInline')} {formatPermissionLabel(impliedBy, t)}
            </span>
          )}
          {description && <p className="text-xs text-muted-foreground/70 mt-0.5 leading-relaxed">{description}</p>}
          <NotaDeLaCasilla permiso={permission} marcada={isEnabled} />
        </div>
        {isCritical && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help flex-shrink-0 mt-0.5">
                  <AlertTriangle className="h-4 w-4 text-yellow-600 dark:text-yellow-400" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs">
                <p className="text-sm">{t('rolePermissions.criticalPermissionTooltip')}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </label>
      {/* Marcada sin su dependencia (Codex f3 r1 #5): fuera del <label> para que «Activar» no mueva la casilla. */}
      {isEnabled && dep && (
        <LineaNecesita
          faltan={faltan}
          disabled={disabled}
          onActivar={() => dep.pedir(permission, faltan, true)}
          className={cn('block text-xs text-muted-foreground -mt-1.5 mb-1 pl-9', indented && 'pl-[4.5rem]')}
        />
      )}
      <AvisoDeDependencia ancla={permission} />
    </div>
  )
}

/** Collapsible permission group (parent + children) */
function PermissionGroupSection({
  group,
  selectedPermissions,
  disabled,
  isOwnRole,
  impliedMap,
  onChange,
  isExpanded,
  onToggleExpand,
  onTocarDentro,
  t,
}: {
  group: PermissionGroup
  selectedPermissions: Set<string>
  disabled: boolean
  isOwnRole: boolean
  /** Ver `PermissionToggle.impliedBy`. Mapa permiso → el marcado que lo trae incluido. */
  impliedMap?: Map<string, string>
  onChange: (permission: string, enabled: boolean) => void
  isExpanded: boolean
  onToggleExpand: () => void
  /** Se tocó una casilla del grupo: se queda abierto aunque se apague la última (si no, el teclado pierde su lugar; Codex r2 #2). */
  onTocarDentro: () => void
  t: (key: string, options?: { defaultValue?: string; group?: string }) => string
}) {
  const dep = useDependenciasDelEditor()
  const allGroupPermissions = group.parentPermission ? [group.parentPermission, ...group.children] : group.children

  const enabledCount = allGroupPermissions.filter(p => selectedPermissions.has(p)).length
  const totalCount = allGroupPermissions.length
  const allEnabled = enabledCount === totalCount
  const someEnabled = enabledCount > 0 && !allEnabled

  // Si el grupo lleva su permiso madre (`tpv:command`), ése va como casilla propia y la cabecera es sólo el título del grupo:
  // cada comando basta solo desde hz:30cef9bc:D2, y la cabecera-permiso no dejaba prender o apagar sólo la madre (hz:ca1aa9d3:D2).
  // El título va aunque una búsqueda esconda la madre: si no, la cabecera volvía a decir «Enviar comandos remotos» (Codex r1 #1).
  const madre = group.parentPermission
  const tituloPropio = t(`rolePermissions.groupTitles.${group.id.replace(/:/g, '_')}`, { defaultValue: '' })
  const groupLabel = tituloPropio || formatPermissionLabel(group.id, t)
  const groupDescription = tituloPropio ? '' : getPermissionDescription(group.id, t)

  const checkedState: boolean | 'indeterminate' = allEnabled ? true : someEnabled ? 'indeterminate' : false

  const handleToggleAll = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (disabled) return

    const shouldEnable = !allEnabled
    if (dep) {
      const candidatos = allGroupPermissions.filter(p =>
        shouldEnable ? !selectedPermissions.has(p) : selectedPermissions.has(p) && !(isOwnRole && CRITICAL_PERMISSIONS.includes(p)),
      )
      dep.pedir(`grupo:${group.id}`, candidatos, shouldEnable)
      return
    }
    allGroupPermissions.forEach(p => {
      if (isOwnRole && CRITICAL_PERMISSIONS.includes(p)) return
      if (shouldEnable && !selectedPermissions.has(p)) {
        onChange(p, true)
      } else if (!shouldEnable && selectedPermissions.has(p)) {
        onChange(p, false)
      }
    })
  }

  return (
    <div>
      {/* Group header */}
      <div
        className={cn('flex items-start gap-2 py-2.5 px-1 rounded-lg transition-colors cursor-pointer', 'hover:bg-accent/40')}
        onClick={onToggleExpand}
      >
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-label={t(isExpanded ? 'rolePermissions.collapseGroup' : 'rolePermissions.expandGroup', { group: groupLabel })}
          onClick={e => {
            e.stopPropagation()
            onToggleExpand()
          }}
          className="flex-shrink-0 mt-1 cursor-pointer rounded"
        >
          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform duration-200', !isExpanded && '-rotate-90')} />
        </button>
        <div onClick={handleToggleAll} className="flex-shrink-0 mt-0.5">
          <Checkbox
            checked={checkedState}
            disabled={disabled}
            aria-label={groupLabel}
            className={cn(
              'h-5 w-5 rounded',
              (allEnabled || someEnabled) &&
                'data-[state=checked]:bg-foreground data-[state=checked]:border-foreground data-[state=indeterminate]:bg-foreground data-[state=indeterminate]:border-foreground dark:data-[state=checked]:bg-foreground dark:data-[state=checked]:border-foreground dark:data-[state=indeterminate]:bg-foreground dark:data-[state=indeterminate]:border-foreground',
            )}
          />
        </div>
        <div className="flex-1 min-w-0">
          <span className={cn('text-sm select-none font-medium', enabledCount > 0 ? 'text-foreground' : 'text-muted-foreground')}>
            {groupLabel}
          </span>
          {groupDescription && !isExpanded && <p className="text-xs text-muted-foreground/70 mt-0.5 leading-relaxed">{groupDescription}</p>}
        </div>
      </div>

      <AvisoDeDependencia ancla={`grupo:${group.id}`} />

      {/* Expanded children */}
      {isExpanded && (
        <div className="ml-6 border-l border-border/50 pl-1" onClickCapture={onTocarDentro}>
          {groupDescription && <p className="text-xs text-muted-foreground/70 py-1.5 px-1 leading-relaxed">{groupDescription}</p>}
          {(madre ? [madre, ...group.children] : group.children).map(permission => {
            const isEnabled = selectedPermissions.has(permission)
            const isCritical = isOwnRole && CRITICAL_PERMISSIONS.includes(permission)
            return (
              <PermissionRow
                key={permission}
                permission={permission}
                isEnabled={isEnabled}
                isCritical={isCritical}
                impliedBy={impliedMap?.get(permission) ?? null}
                disabled={disabled}
                label={formatPermissionLabel(permission, t)}
                description={getPermissionDescription(permission, t)}
                onChange={onChange}
                t={t}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function PermissionDetailPanel({
  categoryKey,
  selectedPermissions,
  defaultPermissions: _defaultPermissions,
  impliedMap,
  onChange,
  disabled = false,
  isOwnRole = false,
  searchTerm = '',
}: PermissionDetailPanelProps) {
  const { t, i18n } = useTranslation('settings')

  const category = PERMISSION_CATEGORIES[categoryKey as keyof typeof PERMISSION_CATEGORIES]
  const categoryPermissions = useMemo(() => category?.permissions ?? [], [category])

  const filteredPermissions = useMemo(() => {
    if (!searchTerm) return categoryPermissions
    return permisosQueCoinciden(categoryKey, searchTerm, t)
  }, [categoryKey, categoryPermissions, searchTerm, t])

  // Build hierarchy
  const { flatPermissions, groups } = useMemo(() => buildPermissionHierarchy(filteredPermissions), [filteredPermissions])

  // Lo avanzado debajo de lo básico: sólo con las dependencias del SERVIDOR (editor nuevo); sin ellas, todo suelto como antes.
  const dep = useDependenciasDelEditor()
  const nidos = useMemo(
    () =>
      dep?.dependencias
        ? anidarCasillas(flatPermissions, dep.dependencias)
        : flatPermissions.map(permiso => ({ permiso, hijos: [] as string[] })),
    [flatPermissions, dep?.dependencias],
  )
  /** Casilla «a medias»: marcada si el padre y todos sus hijos, a medias si hay algunos. Tocarla marca SÓLO el padre (no concede de golpe lo avanzado) o apaga todo. */
  const estadoDelPadre = (padre: string, hijos: string[]) => {
    const grupo = [padre, ...hijos]
    const marcadas = grupo.filter(p => selectedPermissions.has(p))
    const estado: boolean | 'indeterminate' = marcadas.length === grupo.length ? true : marcadas.length > 0 ? 'indeterminate' : false
    return {
      estado,
      alTocar: () => {
        if (!dep) return
        if (!selectedPermissions.has(padre)) dep.pedir(padre, [padre], true)
        else if (!(isOwnRole && CRITICAL_PERMISSIONS.includes(padre))) dep.pedir(padre, [padre], false)
      },
    }
  }

  // Expand / collapse — manual overrides keyed by group id
  const [expandOverrides, setExpandOverrides] = useState<Record<string, boolean>>({})
  // Cada búsqueda empieza con los grupos abiertos: el interruptor de arriba no debe prender algo plegado (hz:99e19f75:D17).
  const buscando = !!searchTerm.trim()
  useEffect(() => setExpandOverrides({}), [searchTerm])

  const isGroupExpanded = useCallback(
    (group: PermissionGroup) => {
      if (group.id in expandOverrides) return expandOverrides[group.id]
      if (buscando) return true
      // Auto-expand when any permission in the group is enabled
      const all = group.parentPermission ? [group.parentPermission, ...group.children] : group.children
      return all.some(p => selectedPermissions.has(p))
    },
    [expandOverrides, selectedPermissions, buscando],
  )

  const dejarAbierto = useCallback(
    (group: PermissionGroup) => setExpandOverrides(prev => (group.id in prev ? prev : { ...prev, [group.id]: true })),
    [],
  )

  const toggleGroupExpand = useCallback(
    (group: PermissionGroup) => {
      const current = isGroupExpanded(group)
      setExpandOverrides(prev => ({ ...prev, [group.id]: !current }))
    },
    [isGroupExpanded],
  )

  // Category-level stats. Con una búsqueda, el interruptor cuenta y cambia sólo lo que se ve (hz:99e19f75:D17).
  const enabledCount = filteredPermissions.filter(p => selectedPermissions.has(p)).length
  // hasAnyEnabled drives the visual switch indicator (checked when ≥1 perm is on).
  // Kept as-is for visual continuity. The bug was in toggleAll, not the indicator.
  const hasAnyEnabled = enabledCount > 0
  const isFullyEnabled = enabledCount === filteredPermissions.length

  // El interruptor de la categoría: ninguna casilla → prende todas; alguna o todas → apaga las marcadas (como Square).
  // Antes, «a medias» completaba la categoría y prendía en silencio reembolsos y demás (Codex D12 r1 #6).
  const toggleAll = useCallback(() => {
    if (disabled) return
    if (dep) {
      // Puestos: prendida «a medias» (algunas casillas) el interruptor APAGA, como en Square: nunca completa la categoría de un
      // golpe. Conjuntos (`aMediasCompleta`): la completa, como antes; lo que arrastra se pregunta igual.
      const apaga = dep.aMediasCompleta ? isFullyEnabled : hasAnyEnabled
      const candidatos = filteredPermissions.filter(p =>
        apaga ? selectedPermissions.has(p) && !(isOwnRole && CRITICAL_PERMISSIONS.includes(p)) : !selectedPermissions.has(p),
      )
      dep.pedir(`categoria:${categoryKey}`, candidatos, !apaga)
      return
    }
    // Sin el contexto de dependencias (conjuntos de permisos) el toque en «a medias» completa, como en develop.
    if (isFullyEnabled) {
      filteredPermissions.forEach(permission => {
        if (isOwnRole && CRITICAL_PERMISSIONS.includes(permission)) return
        if (selectedPermissions.has(permission)) onChange(permission, false)
      })
    } else {
      filteredPermissions.forEach(permission => {
        if (!selectedPermissions.has(permission)) onChange(permission, true)
      })
    }
  }, [disabled, filteredPermissions, hasAnyEnabled, isFullyEnabled, selectedPermissions, onChange, isOwnRole, dep, categoryKey])

  if (!category) return null

  if (filteredPermissions.length === 0) {
    return <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">{t('rolePermissions.noResultsFound')}</div>
  }

  const marcadasDeLaCategoria = categoryPermissions.filter(p => selectedPermissions.has(p))
  const nombresQueQuedan = marcadasDeLaCategoria.slice(0, 3).map(p => formatPermissionLabel(p, t))
  const lista = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(nombresQueQuedan)
  const leQueda =
    marcadasDeLaCategoria.length === 0
      ? t('rolePermissions.niveles.categoria.leQuedaNada')
      : marcadasDeLaCategoria.length > 3
        ? t('rolePermissions.niveles.categoria.leQuedaMas', { lista: nombresQueQuedan.join(', '), mas: marcadasDeLaCategoria.length - 3 })
        : t('rolePermissions.niveles.categoria.leQueda', { lista })
  const categoryLabel = t(`rolePermissions.categories.${categoryKey.toLowerCase()}`, category.label)
  const categoryDescription = t(`rolePermissions.categoryDescriptions.${categoryKey.toLowerCase()}`, { defaultValue: '' })

  return (
    <div className="rounded-xl border border-border overflow-hidden">
      {/* Header card: Title + Description + Master toggle */}
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold">{categoryLabel}</h3>
            {categoryDescription && <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">{categoryDescription}</p>}
          </div>
          <Switch
            checked={hasAnyEnabled}
            onCheckedChange={toggleAll}
            disabled={disabled || filteredPermissions.every(p => dep?.fijas?.has(p))}
            className={cn(
              'flex-shrink-0 mt-0.5 scale-110',
              hasAnyEnabled && 'data-[state=checked]:bg-foreground dark:data-[state=checked]:bg-foreground',
            )}
            aria-label={hasAnyEnabled ? t('rolePermissions.deselectAll') : t('rolePermissions.selectAll')}
          />
        </div>
        <p className="text-xs text-muted-foreground mt-3" data-testid="categoria-le-queda">
          {leQueda}
        </p>
        <AvisoDeDependencia ancla={`categoria:${categoryKey}`} />
      </div>

      {/* Expandable permissions list (al buscar se ve siempre: el interruptor no puede cambiar algo que no está a la vista) */}
      {(hasAnyEnabled || buscando) && (
        <>
          <div className="border-t border-border mx-5 sm:mx-6" />

          <div className="p-5 sm:p-6 pt-4 sm:pt-5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t('rolePermissions.tabs.permissions', 'Permissions')}
            </span>

            <div className="mt-3 space-y-0.5">
              {/* Casillas sueltas, con lo avanzado colgando de lo básico (como Square) */}
              {nidos.map(({ permiso, hijos }) => {
                const fila = (permission: string, indented: boolean) => (
                  <PermissionRow
                    key={permission}
                    permission={permission}
                    isEnabled={selectedPermissions.has(permission)}
                    isCritical={isOwnRole && CRITICAL_PERMISSIONS.includes(permission)}
                    impliedBy={impliedMap?.get(permission) ?? null}
                    disabled={disabled}
                    label={formatPermissionLabel(permission, t)}
                    description={getPermissionDescription(permission, t)}
                    onChange={onChange}
                    indented={indented}
                    t={t}
                    {...(permission === permiso && hijos.length > 0 && dep ? estadoDelPadre(permiso, hijos) : {})}
                  />
                )
                return [fila(permiso, false), ...hijos.map(h => fila(h, true))]
              })}

              {/* Collapsible groups (3-part permissions) */}
              {groups.map(group => (
                <PermissionGroupSection
                  key={group.id}
                  group={group}
                  selectedPermissions={selectedPermissions}
                  disabled={disabled}
                  isOwnRole={isOwnRole}
                  impliedMap={impliedMap}
                  onChange={onChange}
                  isExpanded={isGroupExpanded(group)}
                  onToggleExpand={() => toggleGroupExpand(group)}
                  onTocarDentro={() => dejarAbierto(group)}
                  t={t}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default PermissionDetailPanel
