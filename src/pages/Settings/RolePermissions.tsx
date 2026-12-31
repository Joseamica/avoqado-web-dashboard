import { useState, useMemo } from 'react'
import { useParams } from 'react-router-dom'
import { AlertCircle, Info, Search, X, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { useRoleConfig } from '@/hooks/use-role-config'
import { usePermissionSets } from '@/hooks/use-permission-sets'

import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { StaffRole } from '@/types'
import { PermissionGate } from '@/components/PermissionGate'
import { getModifiableRoles, PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import rolePermissionService from '@/services/rolePermission.service'
import { type PermissionSet } from '@/services/permissionSet.service'
import { DASHBOARD_SUPER_CATEGORIES, TPV_SUPER_CATEGORIES, sinCasillasDeOtroModulo } from '@/lib/permissions/permissionGroups'
import { sinCasillasSinUso } from '@/lib/permissions/casillasSinUso'
import { useCategoriasVisibles } from './components/useCasillasVisibles'
import { nivelDeLaLista, type NivelDeLaLista } from '@/lib/permissions/nivelesDePermisos'

import { casillasDeNivel } from './components/DependenciasDelEditor'
import PermissionEditorModal from './components/PermissionEditorModal'
import PermissionSetEditorModal from './components/PermissionSetEditorModal'
import { textoDelCercano } from '@/lib/permissions/nivelesDePermisos'
import { includesNormalized } from '@/lib/utils'

/** El nivel de un puesto, con las MISMAS casillas que ve el editor (`permisosAbiertos`); sin ellas (servidor viejo) no se dice. */
function etiquetaDelNivel(
  datos: { role: StaffRole; permisosAbiertos?: string[]; accesoTotal?: boolean; admiteCambios?: boolean } | undefined,
  visibles: ReadonlySet<string>,
  t: any,
): { texto: string; cercano?: string } | null {
  if (!datos?.admiteCambios || !datos.permisosAbiertos) return null
  if (datos.accesoTotal) return { texto: t('rolePermissions.allPermissions', 'All access') }
  const n: NivelDeLaLista = nivelDeLaLista(datos.permisosAbiertos, casillasDeNivel(visibles, datos.role))
  if (n.nivel !== 'personalizado') return { texto: t(`rolePermissions.niveles.${n.nivel}.nombre`) }
  return {
    texto: t('rolePermissions.niveles.personalizado').replace(/\.$/, ''),
    cercano: textoDelCercano(t, n),
  }
}

/** Compute a short access summary from permissions list */
function getAccessSummary(guardados: string[], t: any, hasModule: (moduleCode: string) => boolean): string {
  const permissions = sinCasillasDeOtroModulo(sinCasillasSinUso(guardados ?? []), hasModule)
  if (permissions.length === 0) return t('rolePermissions.noAccess', 'No Access')
  if (permissions.includes('*:*')) return t('rolePermissions.allPermissions', 'All access')

  // Find which super-categories have active permissions
  const allSuperCats = [...DASHBOARD_SUPER_CATEGORIES, ...TPV_SUPER_CATEGORIES]
  const permSet = new Set(permissions)
  const activeSuperCats: string[] = []

  for (const superCat of allSuperCats) {
    const superPerms = superCat.categoryKeys.flatMap(key => PERMISSION_CATEGORIES[key]?.permissions || [])
    const hasAny = superPerms.some(p => permSet.has(p))
    if (hasAny) {
      activeSuperCats.push(t(superCat.titleKey, superCat.id))
    }
  }

  if (activeSuperCats.length === 0) return `${permissions.length} ${t('rolePermissions.permissions', 'permissions')}`
  return activeSuperCats.join(', ')
}

export default function RolePermissions() {
  const { slug } = useParams<{ slug: string }>()
  const { activeVenue, staffInfo, user, checkModuleAccess } = useAuth()
  const { t } = useTranslation('settings')
  const { t: tCommon } = useTranslation('common')
  const { getDisplayName: getRoleDisplayName } = useRoleConfig()

  const [editingRole, setEditingRole] = useState<StaffRole | null>(null)
  const [editingPermissionSet, setEditingPermissionSet] = useState<PermissionSet | null>(null)
  const [creatingPermissionSet, setCreatingPermissionSet] = useState(false)
  const [filterTerm, setFilterTerm] = useState('')

  const venueId = activeVenue?.id || user?.venues.find(v => v.slug === slug)?.id
  const { casillasVisibles, listas: casillasListas } = useCategoriasVisibles(venueId)

  // Modifiable roles for current user
  const modifiableRoles = useMemo(() => (staffInfo?.role ? getModifiableRoles(staffInfo.role) : []), [staffInfo?.role])

  // Fetch all role permissions
  const rolePermissionsQuery = useQuery({
    queryKey: ['rolePermissions', venueId],
    // 30 s en total, reintentos incluidos (Codex r17 #7); la misma lectura que la del editor.
    queryFn: leerConPlazoTotal(config => rolePermissionService.getAllRolePermissions(venueId!, config)),
    enabled: !!venueId,
    retry: false,
  })
  const { data: rolePermissionsData, isLoading } = rolePermissionsQuery

  // Conjuntos: 30 s en total, la MISMA lectura que «Editar miembro», y con su propio aviso si falla: un error no puede verse como
  // «no hay conjuntos» (Codex r19 #3 y #4, r20 #2).
  const permissionSetsQuery = usePermissionSets(venueId)
  const { data: permissionSetsData, isLoading: isLoadingPermSets } = permissionSetsQuery

  // Build role rows
  const roleRows = useMemo(() => {
    // Sin la lectura de puestos (falló o no hay red) no hay filas de puestos: «Sin acceso» y 0 empleados serían datos inventados.
    // Los conjuntos que sí cargaron se siguen viendo, con el aviso y «Reintentar» arriba (Codex r17 #6).
    if (!rolePermissionsData) return []
    return modifiableRoles
      .filter(role => {
        if (!filterTerm) return true
        // El mismo nombre que enseña la fila: el de la lectura de puestos, no la copia de «Equipo» (Codex r19 #5).
        const apariencia = rolePermissionsData?.data.find(rp => rp.role === role)?.apariencia
        return includesNormalized(apariencia?.displayName ?? getRoleDisplayName(role) ?? '', filterTerm)
      })
      .map(role => {
        const roleData = rolePermissionsData?.data.find(rp => rp.role === role)
        const permissions = roleData?.permissions || []
        const accessSummary = getAccessSummary(permissions, t, checkModuleAccess)

        return {
          role,
          label: roleData?.apariencia?.displayName ?? getRoleDisplayName(role),
          permissions,
          accessSummary,
          nivel: casillasListas ? etiquetaDelNivel(roleData, casillasVisibles, t) : null,
          staffCount: roleData?.staffCount || 0,
          isCustom: roleData?.isCustom || false,
        }
      })
  }, [modifiableRoles, rolePermissionsData, filterTerm, getRoleDisplayName, t, casillasVisibles, casillasListas, checkModuleAccess])

  // Build permission set rows (filtered)
  const permissionSetRows = useMemo(() => {
    const sets = permissionSetsData?.data ?? []
    if (!filterTerm) return sets
    return sets.filter(s => includesNormalized(s.name ?? '', filterTerm))
  }, [permissionSetsData, filterTerm])

  // Cada lista se enseña en cuanto llega: una lectura colgada no deja en gris la otra (Codex r18 #7). El esqueleto completo, sólo
  // mientras no llegó ninguna; la que falta se ve con su renglón en gris dentro de la tabla.
  const tableIsLoading = !rolePermissionsData && !permissionSetsData && (isLoading || isLoadingPermSets)
  const allRows = roleRows.length + permissionSetRows.length

  // Loading
  if (!user) {
    return (
      <div className="container mx-auto py-6 space-y-6">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-px w-full" />
        <Skeleton className="h-[400px]" />
      </div>
    )
  }

  if (!venueId || !staffInfo) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{tCommon('error')}</AlertTitle>
          <AlertDescription>{tCommon('noVenueSelected')}</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (modifiableRoles.length === 0) {
    return (
      <div className="p-6">
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>{t('rolePermissions.noAccess')}</AlertTitle>
          <AlertDescription>{t('rolePermissions.noAccessDesc')}</AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <>
      {/* Header */}
      <div className="sticky top-0 z-30 bg-background/95 backdrop-blur-md supports-backdrop-filter:bg-background/80">
        <div className="container mx-auto px-4 sm:px-6 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <PageTitleWithInfo
                title={
                  <>
                    {/* <Shield className="h-6 w-6 sm:h-8 sm:w-8 shrink-0" /> */}
                    <span className="truncate">{t('rolePermissions.title', 'Permisos')}</span>
                  </>
                }
                className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2"
                tooltip={t('info.rolePermissions', {
                  defaultValue: 'Define permisos por rol para controlar accesos y acciones.',
                })}
              />
              <p className="text-muted-foreground text-sm sm:text-base">
                {t('rolePermissions.description', 'Customize permissions for each role in your venue')}
              </p>
            </div>

            <PermissionGate permission="settings:manage">
              <Button onClick={() => setCreatingPermissionSet(true)} size="default" className="w-full sm:w-auto shrink-0">
                <Plus className="h-4 w-4 mr-2" />
                {t('rolePermissions.permissionSets.create', 'Crear conjunto de permisos')}
              </Button>
            </PermissionGate>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto py-6 space-y-8 px-4 sm:px-6">
        {/* ========== Permissions Table ========== */}
        <div className="space-y-4">
          {/* Filter input */}
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              value={filterTerm}
              onChange={e => setFilterTerm(e.target.value)}
              placeholder={t('rolePermissions.filterPlaceholder', 'Filtrar conjuntos de permisos')}
              className="pl-9 pr-9 h-10 bg-muted/30 border-border/50"
            />
            {filterTerm && (
              <button
                type="button"
                onClick={() => setFilterTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Si la lectura falló (también por tiempo), su aviso con «Reintentar»: sin ella, la tabla diría «Sin acceso» y 0 empleados
              como si fueran datos (Codex r16 #7). */}
          <AvisoDeCarga query={rolePermissionsQuery} hayDatos={!!rolePermissionsData} />
          <AvisoDeCarga query={permissionSetsQuery} hayDatos={!!permissionSetsData} />
          {/* Unified Table */}
          {tableIsLoading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : !rolePermissionsData && !isLoading && permissionSetRows.length === 0 && !isLoadingPermSets ? null : (
            <div className="border border-border rounded-xl overflow-hidden">
              {/* Table header */}
              <div className="flex items-center gap-4 px-4 sm:px-6 py-3 bg-muted/30 border-b border-border text-xs font-medium text-muted-foreground uppercase tracking-wider">
                <span className="w-[180px] sm:w-[220px] shrink-0">{t('rolePermissions.columnName', 'Nombre')}</span>
                <span className="w-[130px] hidden md:block shrink-0">{t('rolePermissions.niveles.columna')}</span>
                <span className="flex-1 hidden sm:block">{t('rolePermissions.columnAccess', 'Acceso')}</span>
                <span className="w-[80px] sm:w-[100px] text-right shrink-0">{t('rolePermissions.columnEmployees', 'Empleados')}</span>
              </div>

              {allRows === 0 &&
              !isLoading &&
              !isLoadingPermSets &&
              !!rolePermissionsData &&
              !!permissionSetsData &&
              !rolePermissionsQuery.isError &&
              !permissionSetsQuery.isError ? (
                <div className="px-6 py-12 text-center text-muted-foreground text-sm">{t('rolePermissions.noResultsFound')}</div>
              ) : (
                <>
                  {isLoading && !rolePermissionsData && (
                    <div className="px-4 sm:px-6 py-3.5 border-b border-border/50" data-testid="puestos-cargando">
                      <Skeleton className="h-8 w-full" />
                    </div>
                  )}
                  {/* Role rows */}
                  {roleRows.map((row, idx) => (
                    <button
                      key={`role-${row.role}`}
                      onClick={() => setEditingRole(row.role)}
                      className={`w-full flex items-center gap-4 px-4 sm:px-6 py-3.5 text-left hover:bg-accent/50 transition-colors cursor-pointer ${
                        idx < roleRows.length - 1 || permissionSetRows.length > 0 ? 'border-b border-border/50' : ''
                      }`}
                    >
                      <div className="w-[180px] sm:w-[220px] shrink-0 flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-primary underline-offset-2 hover:underline truncate">{row.label}</span>
                        {row.isCustom && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-[18px] shrink-0">
                            {t('rolePermissions.custom', 'Custom')}
                          </Badge>
                        )}
                      </div>
                      <span
                        className="w-[130px] hidden md:block shrink-0 text-sm"
                        data-testid={`nivel-de-${row.role}`}
                        title={row.nivel?.cercano}
                      >
                        {row.nivel ? <span className="font-medium">{row.nivel.texto}</span> : null}
                      </span>
                      <span className="flex-1 hidden sm:block text-sm text-muted-foreground line-clamp-2">{row.accessSummary}</span>
                      <span className="w-[80px] sm:w-[100px] text-sm text-muted-foreground text-right shrink-0 tabular-nums">
                        {row.staffCount}
                      </span>
                    </button>
                  ))}

                  {/* Permission set rows */}
                  {permissionSetRows.map((set, idx) => (
                    <button
                      key={`set-${set.id}`}
                      onClick={() => setEditingPermissionSet(set)}
                      className={`w-full flex items-center gap-4 px-4 sm:px-6 py-3.5 text-left hover:bg-accent/50 transition-colors cursor-pointer ${
                        idx < permissionSetRows.length - 1 ? 'border-b border-border/50' : ''
                      }`}
                    >
                      <div className="w-[180px] sm:w-[220px] shrink-0 flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-primary underline-offset-2 hover:underline truncate">{set.name}</span>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-[18px] shrink-0">
                          {t('rolePermissions.permissionSets.badge', 'Conjunto')}
                        </Badge>
                      </div>
                      <span className="w-[130px] hidden md:block shrink-0" />
                      <span className="flex-1 hidden sm:block text-sm text-muted-foreground line-clamp-2">
                        {getAccessSummary(set.permissions, t, checkModuleAccess)}
                      </span>
                      <span className="w-[80px] sm:w-[100px] text-sm text-muted-foreground text-right shrink-0 tabular-nums">
                        {set._count.staffVenues}
                      </span>
                    </button>
                  ))}
                  {isLoadingPermSets && !permissionSetsData && (
                    <div className="px-4 sm:px-6 py-3.5" data-testid="conjuntos-cargando">
                      <Skeleton className="h-8 w-full" />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Role Permission Editor Modal */}
      {editingRole && venueId && (
        <PermissionEditorModal open={!!editingRole} onClose={() => setEditingRole(null)} role={editingRole} venueId={venueId} />
      )}

      {/* Permission Set Editor Modal - Edit */}
      {editingPermissionSet && venueId && (
        <PermissionSetEditorModal
          open={!!editingPermissionSet}
          onClose={() => setEditingPermissionSet(null)}
          permissionSet={editingPermissionSet}
          venueId={venueId}
        />
      )}

      {/* Permission Set Editor Modal - Create */}
      <PermissionSetEditorModal
        open={creatingPermissionSet}
        onClose={() => setCreatingPermissionSet(false)}
        permissionSet={null}
        venueId={venueId}
      />
    </>
  )
}
