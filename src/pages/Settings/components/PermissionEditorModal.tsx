import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, RotateCcw, Save, ChevronDown, Palette, X } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useDebounce } from '@/hooks/useDebounce'
import { useRoleConfig } from '@/hooks/use-role-config'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SimpleConfirmDialog } from '@/pages/Inventory/components/SimpleConfirmDialog'
import { RoleConfigInput, StaffRole, DEFAULT_ROLE_DISPLAY_NAMES } from '@/types'
import rolePermissionService, { type CambiosDelPuesto } from '@/services/rolePermission.service'
import { PERMISSION_CATEGORIES, CRITICAL_PERMISSIONS } from '@/lib/permissions/roleHierarchy'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
import { PERMISSION_DEPENDENCIES, resolvePermissions } from '@/lib/permissions/permissionDependencies'
import { expandirComodines } from '@/lib/permissions/comodines'
import { cambiosDelRol, loQueNecesita, losQueLoNecesitan } from '@/lib/permissions/cambiosDelRol'
import { aplicarNivel, nivelDeLaLista, CASILLAS_DE_DINERO, type NivelDePermisos } from '@/lib/permissions/nivelesDePermisos'
import { categoriaTrasBuscar, filterPermissionsBySearch, formatPermissionLabel } from '@/lib/permissions/permissionGroups'

import PermissionSearch from './PermissionSearch'
import NivelDelPuesto from './NivelDelPuesto'
import NotaDeNivel from './NotaDeNivel'
import { useCategoriasVisibles } from './useCasillasVisibles'
import PermissionCategoryNav from './PermissionCategoryNav'
import PermissionDetailPanel from './PermissionDetailPanel'
import PermissionSuperCategory from './PermissionSuperCategory'
import { DependenciasDelEditorContext, type EditorDeDependencias, type PeticionPendiente } from './DependenciasDelEditor'
import { motivoDelError } from '@/lib/motivoDelError'

// Predefined colors for role badges
const ROLE_COLORS = ['#6366F1', '#8B5CF6', '#EC4899', '#EF4444', '#F97316', '#EAB308', '#22C55E', '#14B8A6', '#3B82F6', '#6B7280']

interface PermissionEditorModalProps {
  open: boolean
  onClose: () => void
  role: StaffRole
  venueId: string
}

export function PermissionEditorModal({ open, onClose, role, venueId }: PermissionEditorModalProps) {
  const { staffInfo } = useAuth()
  const { t } = useTranslation('settings')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const {
    getDisplayName: getRoleDisplayName,
    configs: roleConfigs,
    configQuery,
    updateConfigsAsync,
    isUpdating: isUpdatingConfig,
  } = useRoleConfig()
  const queryClient = useQueryClient()

  // Permission state
  const [modifiedPermissions, setModifiedPermissions] = useState<string[]>([])
  // true sólo si el admin prendió «Acceso total» o el rol ya llegó como `*:*`; las casillas sueltas lo apagan.
  const [wildcard, setWildcard] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)

  // Role config state (display name, description, color)
  const [roleDisplayName, setRoleDisplayName] = useState('')
  const [roleDescription, setRoleDescription] = useState('')
  const [roleColor, setRoleColor] = useState<string | null>(null)
  const [roleShowAsSeller, setRoleShowAsSeller] = useState(true)
  const [hasConfigChanges, setHasConfigChanges] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)

  // UI state
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string | null>(null)
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())

  // Editor nuevo («Permisos como Square», hz:e255fb63:D3, fase 3): sólo con un SERVIDOR que dice `admiteCambios`.
  // Lo marcado al abrir; al guardar se manda SÓLO lo que cambió contra esto (`cambiosDelRol`).
  const [inicial, setInicial] = useState<string[]>([])
  // Lo que el dueño hizo con «Todos los permisos»; `null` = no lo movió.
  const [accionTodos, setAccionTodos] = useState<'prender' | 'apagar' | null>(null)
  // El borrador justo antes de prender «Todos los permisos»: apagarlo lo regresa tal cual (rumbo B). Al abrir, lo marcado.
  const [antesDeTodos, setAntesDeTodos] = useState<string[]>([])
  // «Todos los permisos» de la lectura con que se abrió el borrador, como la versión: una lectura nueva (otra pestaña guardó)
  // no lo cambia mientras haya borrador (rumbo B, Codex r6 #2).
  const [accesoTotalAlAbrir, setAccesoTotalAlAbrir] = useState(false)
  // La `version` del GET con que se pintó el editor; cada PUT la lleva (r1 #10).
  const [versionAlAbrir, setVersionAlAbrir] = useState<string | undefined>(undefined)
  // «Restablecer» guarda la versión al abrir su confirmación y no la refresca aunque la lista se recargue (r1 #10).
  const [versionDeRestablecer, setVersionDeRestablecer] = useState<string | undefined>(undefined)
  const [pendiente, setPendiente] = useState<PeticionPendiente | null>(null)
  // «Recargar» en curso: mientras la lectura nueva no llega, el editor no se toca (lo que se cambiara se perdería al llegar).
  const [recargando, setRecargando] = useState(false)
  // 409 (otra persona cambió el puesto, o ya se guardó con la versión nueva): el texto del servidor con «Recargar».
  const [conflicto, setConflicto] = useState<string | null>(null)
  // 400 PERMISO_NECESARIO: el texto del servidor con «Apagar las dos», que manda también el permiso que obliga.
  const [permisoNecesario, setPermisoNecesario] = useState<{
    mensaje: string
    cambios: CambiosDelPuesto
    loNecesita: string | null
    permiso: string | null
  } | null>(null)
  // Con qué formato se pintó el editor. Mientras haya un borrador, el formato se queda como al empezar a editar aunque la
  // lectura se refresque con el otro (Codex f3 r1 #3): un borrador viejo guarda a la vieja y recibe el 409 con «Recargar».
  const [modoAlAbrir, setModoAlAbrir] = useState(false)
  // 400 PUESTO_NO_EDITABLE: el texto del servidor, sin «Recargar» (recargar no lo arregla), y el editor en sólo lectura.
  const [noEditable, setNoEditable] = useState<string | null>(null)

  // Dialogs
  const [showRevertDialog, setShowRevertDialog] = useState(false)
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false)

  const roleLabel = getRoleDisplayName(role)

  // All permissions flat list
  const allPermissions = useMemo(() => Object.values(PERMISSION_CATEGORIES).flatMap(cat => cat.permissions), [])

  const selectedPermissionsSet = useMemo(() => new Set(modifiedPermissions), [modifiedPermissions])

  /**
   * Lo que el rol tendría de fábrica, YA con sus dependencias resueltas. Es la base contra
   * la que se calcula qué quitó el admin — no el catálogo completo. Mandar como "excluido"
   * algo que el rol nunca tuvo bloquearía un permiso que quizá le demos por default mañana,
   * o sea que reintroduciría el congelamiento que este diseño existe para evitar.
   */
  const defaultEfectivos = useMemo(
    // Abiertos igual que llegan los del rol (`expandWildcards` del SERVIDOR): si no, desmarcar un permiso de un rol con
    // comodín mandaba a negar el comodín entero, que el SERVIDOR no aplica.
    () => expandirComodines(resolvePermissions(DEFAULT_PERMISSIONS[role] || []), allPermissions),
    [role, allPermissions],
  )

  /**
   * Para cada permiso, cuál de los MARCADOS lo implica. Alimenta el aviso "viene incluido
   * en X" y bloquea su casilla: el backend lo repone automáticamente, así que dejar
   * desmarcarlo sería mentirle al admin (se destapó el 2026-08-18 con la auditoría).
   */
  const impliedMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const marcado of modifiedPermissions) {
      for (const dep of PERMISSION_DEPENDENCIES[marcado] ?? []) {
        if (dep === marcado) continue
        if (!m.has(dep)) m.set(dep, marcado)
      }
    }
    return m
  }, [modifiedPermissions])

  // Fetch role permissions
  const rolePermissionsQuery = useQuery({
    queryKey: ['rolePermissions', venueId],
    queryFn: () => rolePermissionService.getAllRolePermissions(venueId),
    enabled: !!venueId && open,
  })

  // Las dependencias del editor vienen del SERVIDOR (`dependenciasDelEditor`), no del mapa viejo de este repo.
  const jerarquiaQuery = useQuery({
    queryKey: ['roleHierarchyInfo'],
    queryFn: () => rolePermissionService.getRoleHierarchyInfo(),
    enabled: open,
  })
  const dependenciasDelGet = jerarquiaQuery.data?.data?.dependenciasDelEditor
  // Las del borrador, como la versión: si el SERVIDOR publica otras con el editor abierto, lo que se ve y lo que se manda
  // salen de las mismas, y el SERVIDOR contesta su 409 con «Recargar» (Codex r8 #7).
  const [dependenciasAlAbrir, setDependenciasAlAbrir] = useState<typeof dependenciasDelGet>(undefined)
  const dependencias = hasChanges ? (dependenciasAlAbrir ?? dependenciasDelGet) : dependenciasDelGet

  const currentRolePermission = rolePermissionsQuery.data?.data.find(rp => rp.role === role)
  // Sin `admiteCambios`, sin `version` o sin dependencias (SERVIDOR viejo): el editor se comporta como hoy y manda `permissions`.
  const modoNuevoDelGet = currentRolePermission?.admiteCambios === true && currentRolePermission.version !== undefined && !!dependenciasDelGet
  // Sin la lectura no hay qué marcar: lo no marcado viaja como «quitado» y el rol perdería casi todos sus permisos. También se
  // espera la jerarquía: decide si el editor manda `cambios` o `permissions`.
  // Si el SERVIDOR edita por cambios y la lectura de dependencias FALLÓ, se espera a «Reintentar»: el editor viejo no cumple lo de
  // «Todos los permisos» ni la versión de «Revertir» (Codex r8 #2).
  const permisosListos =
    currentRolePermission !== undefined &&
    !jerarquiaQuery.isLoading &&
    !(currentRolePermission.admiteCambios === true && !dependenciasDelGet && jerarquiaQuery.isError)
  // Es otra lectura: guardar la apariencia sin ella pondría el nombre de fábrica encima del propio.
  const aparienciaLista = configQuery.data !== undefined
  // Sin borrador manda la lectura; con borrador, el formato con que se empezó a editar (Codex f3 r1 #3).
  const modoNuevo = hasChanges ? modoAlAbrir : modoNuevoDelGet
  // Tras el corte SUPERADMIN no se edita por casillas (el SERVIDOR lo dice con `admiteCambios: false` mientras los demás
  // puestos ya lo admiten). Antes del corte ningún puesto lo admite y SUPERADMIN se edita como siempre.
  const corteHecho = rolePermissionsQuery.data?.data.some(rp => rp.admiteCambios === true) ?? false
  const noEditableDelGet = role === StaffRole.SUPERADMIN && corteHecho && currentRolePermission?.admiteCambios !== true
  const avisoNoEditable = noEditable ?? (noEditableDelGet ? t('rolePermissions.dependencias.puestoNoEditable') : null)
  const soloLectura = avisoNoEditable !== null

  // Initialize permissions when modal opens or data loads
  useEffect(() => {
    if (open && permisosListos && currentRolePermission && !hasChanges) {
      setPendiente(null)
      setModoAlAbrir(modoNuevoDelGet)
      setDependenciasAlAbrir(dependenciasDelGet)
      if (modoNuevoDelGet) {
        // Se pinta con `permisosAbiertos` (`*:refund` marca «Realizar reembolsos», r1 #12). Con «Todos los permisos», todo
        // lo conocido queda marcado (y en gris mientras siga prendido).
        const abiertos = currentRolePermission.permisosAbiertos ?? currentRolePermission.permissions
        const marcados = currentRolePermission.accesoTotal ? [...new Set([...abiertos, ...allPermissions])] : abiertos
        setModifiedPermissions(marcados)
        setInicial(marcados)
        setAntesDeTodos(marcados)
        setAccesoTotalAlAbrir(currentRolePermission.accesoTotal === true)
        setAccionTodos(null)
        setVersionAlAbrir(currentRolePermission.version)
        return
      }
      if (currentRolePermission.permissions.includes('*:*')) {
        setModifiedPermissions(allPermissions)
        setWildcard(true)
      } else {
        setModifiedPermissions(currentRolePermission.permissions)
        setWildcard(false)
      }
    }
  }, [open, permisosListos, modoNuevoDelGet, dependenciasDelGet, currentRolePermission, hasChanges, allPermissions])

  // Con qué se llenó CADA campo de apariencia la última vez (nombre, descripción, color, vendedor); `null` = todavía no se
  // llenan desde que se abrió.
  const aparienciaLlenadaCon = useRef<[string, string, string | null, boolean] | null>(null)

  // Reset state when modal opens. Sólo al abrir: la apariencia (otra consulta) puede llegar DESPUÉS de que el dueño ya
  // tocó casillas, y no debe borrar su borrador ni apagar «Guardar Cambios» (Codex f3 r2 #3).
  useEffect(() => {
    if (open) {
      setHasChanges(false)
      setHasConfigChanges(false)
      setNoEditable(null)
      setSearchTerm('')
      setExpandedCategories(new Set())
      setAppearanceOpen(false)
      aparienciaLlenadaCon.current = null
    }
  }, [open, role])

  // Los campos de apariencia se llenan con lo que llega de la consulta CAMPO POR CAMPO (Codex f3 r3, regresión 1): uno que
  // el dueño editó (ya no vale lo que se le puso la última vez) se queda como lo dejó; los demás toman lo del SERVIDOR. En
  // bloque, editar sólo el nombre dejaba «vendedor» con el valor viejo y guardar lo volvía a prender.
  useEffect(() => {
    if (!open) return
    const config = roleConfigs.find(c => c.role === role)
    const nueva: [string, string, string | null, boolean] = [
      config?.displayName || DEFAULT_ROLE_DISPLAY_NAMES[role],
      config?.description || '',
      config?.color || null,
      // Default PRENDIDO: todos salen como vendedor mientras no se apague.
      config?.showAsSeller ?? true,
    ]
    const antes = aparienciaLlenadaCon.current
    const sinEditar = (i: number, actual: unknown) => antes === null || antes[i] === actual
    const llenada: [string, string, string | null, boolean] = antes ? [...antes] : [...nueva]
    if (sinEditar(0, roleDisplayName)) {
      llenada[0] = nueva[0]
      setRoleDisplayName(nueva[0])
    }
    if (sinEditar(1, roleDescription)) {
      llenada[1] = nueva[1]
      setRoleDescription(nueva[1])
    }
    if (sinEditar(2, roleColor)) {
      llenada[2] = nueva[2]
      setRoleColor(nueva[2])
    }
    if (sinEditar(3, roleShowAsSeller)) {
      llenada[3] = nueva[3]
      setRoleShowAsSeller(nueva[3])
    }
    aparienciaLlenadaCon.current = llenada
  }, [open, role, roleConfigs, roleDisplayName, roleDescription, roleColor, roleShowAsSeller])

  // Auto-select first category
  useEffect(() => {
    if (open && !selectedCategoryKey) {
      const allSuperCats = [...filteredAllCategories]
      if (allSuperCats.length > 0 && allSuperCats[0].categoryKeys.length > 0) {
        setSelectedCategoryKey(allSuperCats[0].categoryKeys[0])
      }
    }
  }, [open])

  // Categorías que este negocio ve (la misma lista que usa la tabla de puestos para decir el nivel).
  const { superCategorias: allSuperCategories, casillasVisibles: visibles } = useCategoriasVisibles()

  const filteredAllCategories = useMemo(
    () => filterPermissionsBySearch(allSuperCategories, debouncedSearchTerm, t),
    [allSuperCategories, debouncedSearchTerm, t],
  )

  useEffect(() => {
    setSelectedCategoryKey(actual => categoriaTrasBuscar(filteredAllCategories, actual, debouncedSearchTerm))
  }, [filteredAllCategories, debouncedSearchTerm])

  // Default permissions for this role
  const defaultPermissions = useMemo(() => DEFAULT_PERMISSIONS[role] || [], [role])

  // Own role check
  const isOwnRole = staffInfo?.role === role

  // Full access toggle
  // Editor nuevo: «Todos los permisos» es un modo, como el «Acceso completo» de Square: prendido, todo marcado y en gris.
  const tieneTodos = accesoTotalAlAbrir
  const todosPrendido = accionTodos === 'prender' || (tieneTodos && accionTodos !== 'apagar')
  const isFullAccess = modoNuevo
    ? todosPrendido
    : modifiedPermissions.length === allPermissions.length && allPermissions.every(p => modifiedPermissions.includes(p))

  const toggleFullAccess = useCallback(() => {
    if (modoNuevo) {
      setPendiente(null)
      setHasChanges(true)
      // Apagarlo regresa el borrador de antes de prenderlo; si el puesto llegó con «Todos», todo lo conocido queda marcado y
      // el dueño quita después sólo lo que quiera (A-2, r1 #9).
      if (todosPrendido) {
        setAccionTodos(tieneTodos ? 'apagar' : null)
        setModifiedPermissions(antesDeTodos)
      } else {
        setAntesDeTodos(modifiedPermissions)
        setAccionTodos(tieneTodos ? null : 'prender')
        // Si llegó con «Todos», vuelve a lo que llegó, también lo que no tiene casilla: si no, se guardaría su baja (Codex r8 #1).
        setModifiedPermissions(tieneTodos ? inicial : [...new Set([...modifiedPermissions, ...allPermissions])])
      }
      return
    }
    if (isFullAccess) {
      // Remove all (except critical if own role)
      if (isOwnRole) {
        setModifiedPermissions(CRITICAL_PERMISSIONS.filter(p => (allPermissions as string[]).includes(p)))
      } else {
        setModifiedPermissions([])
      }
    } else {
      setModifiedPermissions([...allPermissions])
    }
    setWildcard(!isFullAccess)
    setHasChanges(true)
  }, [isFullAccess, allPermissions, isOwnRole, modoNuevo, todosPrendido, tieneTodos, antesDeTodos, modifiedPermissions, inicial])

  // Prender o apagar casillas en el editor nuevo: lo que arrastra se pregunta antes, junto a la casilla.
  const aplicar = useCallback((permisos: string[], prender: boolean, extra: string[]) => {
    const todos = new Set([...permisos, ...extra])
    setModifiedPermissions(prev => (prender ? [...new Set([...prev, ...todos])] : prev.filter(p => !todos.has(p))))
    setPendiente(null)
    setHasChanges(true)
  }, [])

  const editorDeDependencias = useMemo<EditorDeDependencias | null>(() => {
    if (!modoNuevo || !dependencias) return null
    return {
      // Con «Todos los permisos» prendido no falta nada: el puesto lo puede todo.
      faltan: p => (todosPrendido ? [] : loQueNecesita(p, dependencias).filter(d => !selectedPermissionsSet.has(d))),
      pedir: (ancla, permisos, prender) => {
        if (permisos.length === 0) return
        const extra = prender
          ? [...new Set(permisos.flatMap(p => loQueNecesita(p, dependencias)))].filter(
              d => !selectedPermissionsSet.has(d) && !permisos.includes(d),
            )
          : losQueLoNecesitan(permisos, selectedPermissionsSet, dependencias)
        // En tu propio puesto un permiso crítico no se apaga ni arrastrado: se bloquea con el mismo aviso que su casilla.
        if (!prender && isOwnRole && extra.some(p => CRITICAL_PERMISSIONS.includes(p))) {
          toast({
            title: t('rolePermissions.criticalPermission'),
            description: t('rolePermissions.criticalPermissionTooltip'),
            variant: 'destructive',
          })
          return
        }
        if (extra.length === 0) aplicar(permisos, prender, [])
        else setPendiente({ ancla, permisos, prender, extra })
      },
      pendiente,
      confirmar: () => pendiente && aplicar(pendiente.permisos, pendiente.prender, pendiente.extra),
      cancelar: () => setPendiente(null),
      dependencias,
    }
  }, [modoNuevo, dependencias, selectedPermissionsSet, pendiente, aplicar, isOwnRole, toast, t, todosPrendido])

  // Permission toggle
  const handlePermissionChange = useCallback((permission: string, enabled: boolean) => {
    setModifiedPermissions(prev => {
      return enabled ? [...prev, permission] : prev.filter(p => p !== permission)
    })
    // Marcar casillas una a una nunca produce el comodín: sólo el switch «Acceso total» (o un rol que ya llega con `*:*`).
    setWildcard(false)
    setHasChanges(true)
  }, [])

  // Category status for nav
  const getCategoryStatus = useCallback(
    (categoryKey: keyof typeof PERMISSION_CATEGORIES) => {
      const category = PERMISSION_CATEGORIES[categoryKey]
      if (!category) return { enabled: 0, total: 0, status: 'off' as const }

      const enabled = category.permissions.filter(p => selectedPermissionsSet.has(p)).length
      const total = category.permissions.length

      let status: 'active' | 'partial' | 'off'
      if (enabled === total) status = 'active'
      else if (enabled > 0) status = 'partial'
      else status = 'off'

      return { enabled, total, status }
    },
    [selectedPermissionsSet],
  )

  // Category expansion toggle
  const toggleCategoryExpansion = useCallback((categoryId: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev)
      if (next.has(categoryId)) next.delete(categoryId)
      else next.add(categoryId)
      return next
    })
  }, [])

  // Save mutation
  const updateMutation = useMutation({
    mutationFn: ({ permissions, denied }: { permissions: string[]; denied: string[] }) =>
      rolePermissionService.updateRolePermissions(venueId, role, permissions, denied),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
      toast({
        title: t('rolePermissions.updateSuccess'),
        description: t('rolePermissions.updateSuccessDesc', { role: roleLabel }),
      })
      setHasChanges(false)
      onClose()
    },
    onError: (error: any) => {
      if (avisoDelServidor(error)) return
      toast({
        title: tCommon('error'),
        description: motivoDelError(error, t('rolePermissions.updateError')),
        variant: 'destructive',
      })
    },
  })

  /** 409 → aviso con «Recargar»; 400 PERMISO_NECESARIO → aviso con «Apagar las dos». Lo demás, el aviso de siempre. */
  const avisoDelServidor = (error: any, cambios?: CambiosDelPuesto) => {
    const data = error?.response?.data
    if (error?.response?.status === 409) {
      setConflicto(motivoDelError(error, t('rolePermissions.dependencias.recargaLaPagina')))
      return true
    }
    if (error?.response?.status === 400 && data?.code === 'PUESTO_NO_EDITABLE') {
      // Recargar no lo arregla: el texto del servidor, sin botón, y el borrador se suelta (el editor queda en sólo lectura).
      setNoEditable(motivoDelError(error, t('rolePermissions.dependencias.puestoNoEditable')))
      setPendiente(null)
      setHasChanges(false)
      return true
    }
    if (cambios && error?.response?.status === 400 && data?.code === 'PERMISO_NECESARIO') {
      // Con `details` el aviso se arma aquí con los nombres que ve el dueño (el texto del servidor trae claves como
      // «tpv-commands:bulk»); sin `details` (SERVIDOR viejo), su texto tal cual y la clave sacada de él.
      const { permiso, loNecesita: delDetalle } = (data?.details ?? {}) as { permiso?: string; loNecesita?: string }
      if (permiso && delDetalle) {
        const mensaje = t('rolePermissions.dependencias.noSePuedeQuitar', {
          permiso: formatPermissionLabel(permiso, t),
          loNecesita: formatPermissionLabel(delDetalle, t),
        })
        setPermisoNecesario({ mensaje, cambios, loNecesita: delDetalle, permiso })
        return true
      }
      const loNecesita = /lo necesita «([^»]+)»/.exec(String(data?.message ?? ''))?.[1] ?? null
      setPermisoNecesario({
        mensaje: motivoDelError(error),
        cambios,
        loNecesita,
        permiso: /quitar «([^»]+)»/.exec(String(data?.message ?? ''))?.[1] ?? null,
      })
      return true
    }
    // Un 400 CAMBIOS_INVALIDOS que pide recargar (p. ej. «Falta la versión que se leyó; recarga la página»): también con
    // «Recargar». El SERVIDOR lo manda como `{ error, code }`, sin `message`: el texto sale de `motivoDelError`.
    if (error?.response?.status === 400 && /falta la versi[oó]n|recarga la p[aá]gina/i.test(motivoDelError(error, ''))) {
      setConflicto(motivoDelError(error))
      return true
    }
    return false
  }

  // Guardar en el editor nuevo: sólo lo tocado, con la versión que se leyó.
  const guardarMutation = useMutation({
    mutationFn: (cambios: CambiosDelPuesto) => rolePermissionService.guardarCambios(venueId, role, cambios, versionAlAbrir ?? ''),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
      toast({
        title: t('rolePermissions.updateSuccess'),
        description: t('rolePermissions.updateSuccessDesc', { role: roleLabel }),
      })
      setHasChanges(false)
      onClose()
    },
    onError: (error: any, cambios) => {
      if (avisoDelServidor(error, cambios)) return
      toast({
        title: tCommon('error'),
        description: motivoDelError(error, t('rolePermissions.updateError')),
        variant: 'destructive',
      })
    },
  })

  // «Recargar»: el aviso y el borrador se sueltan hasta que las DOS lecturas nuevas llegaron; si no, el editor se
  // reabriría con la lectura vieja (y su versión) y volvería a chocar con el 409 (D12).
  const recargar = useCallback(async () => {
    setRecargando(true)
    const lecturas = await Promise.allSettled([rolePermissionsQuery.refetch(), jerarquiaQuery.refetch()])
    setRecargando(false)
    // Si alguna lectura falló, el editor sigue con su aviso: soltar el borrador lo reabriría con la versión vieja.
    if (lecturas.some(l => l.status === 'rejected' || l.value.isError)) {
      toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.recargaFallo'), variant: 'destructive' })
      return
    }
    setConflicto(null)
    setPermisoNecesario(null)
    setPendiente(null)
    setAccionTodos(null)
    setHasChanges(false)
  }, [rolePermissionsQuery, jerarquiaQuery, toast, tCommon, t])

  // «Apagar las dos»: los cambios se rehacen con lo marcado AHORA (no con la foto del intento fallido), para no perder
  // lo que el dueño tocó después del aviso.
  const apagarLasDos = useCallback(() => {
    if (!permisoNecesario?.loNecesita || !dependencias) return
    const { loNecesita, permiso, cambios: delIntento } = permisoNecesario
    // «Las dos» son EXACTAMENTE la que el servidor dijo que no se podía quitar y la que la necesita. Lo demás sale de lo
    // marcado ahora, para no perder lo que el dueño tocó después del aviso ni apagar una tercera que volvió a marcar.
    // Sin saber cuál era la primera (servidor viejo), se usan las bajas del intento rechazado.
    const lasDos = permiso ? [permiso, loNecesita] : [...delIntento.desmarcar, loNecesita]
    const siguientes = modifiedPermissions.filter(p => !lasDos.includes(p))
    const cambios = cambiosDelRol(inicial, siguientes, dependencias)
    const desmarcar = [...new Set([...cambios.desmarcar, ...lasDos])]
    setPermisoNecesario(null)
    setModifiedPermissions(siguientes)
    guardarMutation.mutate({
      ...cambios,
      ...(accionTodos === 'apagar' ? { accesoTotal: false } : {}),
      marcar: cambios.marcar.filter(p => !desmarcar.includes(p)),
      desmarcar,
    })
  }, [permisoNecesario, guardarMutation, modifiedPermissions, inicial, dependencias, accionTodos])

  // Revert mutation
  const revertMutation = useMutation({
    mutationFn: (version?: string) => rolePermissionService.deleteRolePermissions(venueId, role, version),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
      toast({
        title: t('rolePermissions.revertSuccess'),
        description: t('rolePermissions.revertSuccessDesc', { role: roleLabel }),
      })
      setHasChanges(false)
      // La apariencia sin guardar se queda a la vista para guardarla: cerrar la perdería sin «Descartar» (Codex r8 #4).
      if (!hasConfigChanges) onClose()
    },
    onError: (error: any) => {
      if (avisoDelServidor(error)) return
      toast({
        title: tCommon('error'),
        description: motivoDelError(error, t('rolePermissions.revertError')),
        variant: 'destructive',
      })
    },
  })

  // Reactively detect config changes
  useEffect(() => {
    if (!open) return
    const config = roleConfigs.find(c => c.role === role)
    const origName = config?.displayName || DEFAULT_ROLE_DISPLAY_NAMES[role]
    const origDesc = config?.description || ''
    const origColor = config?.color || null
    const origShowAsSeller = config?.showAsSeller ?? true
    setHasConfigChanges(
      roleDisplayName !== origName || roleDescription !== origDesc || roleColor !== origColor || roleShowAsSeller !== origShowAsSeller,
    )
  }, [open, roleDisplayName, roleDescription, roleColor, roleShowAsSeller, roleConfigs, role])

  const guardarTodo = useCallback(async () => {
    if ((hasChanges && !permisosListos) || (hasConfigChanges && !aparienciaLista) || conflicto) return
    // Con borrador y una lectura con otra versión (otra pestaña guardó): «Recargar» antes de escribir nada, tampoco la
    // apariencia, ni cerrar como si no hubiera cambios (Codex r8 #3 y #5).
    if (modoNuevo && hasChanges && currentRolePermission?.version !== versionAlAbrir) {
      setConflicto(t('rolePermissions.dependencias.recargaLaPagina'))
      return
    }
    setConflicto(null)
    setPermisoNecesario(null)

    // Save role config changes if any (display name, description, color)
    if (hasConfigChanges) {
      try {
        const configUpdate: RoleConfigInput = {
          role,
          displayName: roleDisplayName || DEFAULT_ROLE_DISPLAY_NAMES[role],
          isActive: true,
          showAsSeller: roleShowAsSeller,
        }
        if (roleDescription) configUpdate.description = roleDescription
        if (roleColor) configUpdate.color = roleColor
        await updateConfigsAsync([configUpdate])
      } catch (error: any) {
        toast({
          title: tCommon('error'),
          description: error.response?.data?.message || t('roleDisplayNames.saveError', 'Failed to save role config.'),
          variant: 'destructive',
        })
        return
      }
    }
    // Puesto de sólo lectura: lo único que se guarda es la apariencia.
    if (soloLectura) {
      setHasChanges(false)
      setHasConfigChanges(false)
      onClose()
      return
    }

    // Save permissions ONLY when the user actually changed them. Two reasons:
    // (a) If only appearance was edited, the permission save would re-send the
    //     local modifiedPermissions which can be stale or even [] if the
    //     useQuery for rolePermissionsData hadn't resolved before the user
    //     clicked Save — sending [] wipes the role's effective custom perms.
    // (b) Avoids unnecessary round-trip writes that could collapse a stored
    //     ['*:*'] into a literal list snapshot if the catalog later grows
    //     (since allPermissions is derived from the dashboard's PERMISSION_CATEGORIES).
    // Editor nuevo: SÓLO las casillas que el dueño tocó, más «Todos los permisos» si lo movió (nunca todas las visibles,
    // r1 #9). Si todo quedó como al abrir, no se escribe nada.
    if (modoNuevo && dependencias) {
      const cambios: CambiosDelPuesto | null = !hasChanges
        ? null
        : accionTodos === 'prender'
          ? { marcar: [], desmarcar: [], accesoTotal: true }
          : { ...cambiosDelRol(inicial, modifiedPermissions, dependencias), ...(accionTodos === 'apagar' ? { accesoTotal: false } : {}) }
      if (cambios && (cambios.marcar.length > 0 || cambios.desmarcar.length > 0 || cambios.accesoTotal !== undefined)) {
        // Se espera la respuesta: «Guardando…» (y el editor inerte) dura toda la petición. El error ya lo avisa `onError`.
        await guardarMutation.mutateAsync(cambios).catch(() => undefined)
        return
      }
      setHasChanges(false)
      setHasConfigChanges(false)
      onClose()
      return
    }

    if (hasChanges) {
      let permissionsToSave = modifiedPermissions
      if (wildcard && isFullAccess) {
        permissionsToSave = ['*:*']
      }

      // Lo que el admin QUITÓ: de lo que el rol tendría de fábrica, lo que desmarcó.
      //
      // Se calcula contra `defaultEfectivos` y NO contra el catálogo completo. Mandar como
      // excluido algo que el rol nunca tuvo lo dejaría bloqueado para siempre —incluso si
      // mañana se lo damos por default—, que es justo el congelamiento que el campo
      // separado existe para evitar.
      //
      // Sin esto, desmarcar una casilla no hacía absolutamente nada: `permissions` es
      // aditivo en el backend, así que la pantalla creía reemplazar y el backend sumaba.
      const seleccionados = new Set(modifiedPermissions)
      // 🔴 Lo que el editor NO conoce se manda igual que llegó. Una pestaña abierta desde antes
      // de que existiera un permiso (p. ej. `sale-verifications:approve`, que PlayTelecom le
      // niega al MANAGER) no lo tiene en su catálogo ni en sus de fábrica: sin esto, guardar el
      // rol borraría esa exclusión y le devolvería el permiso en silencio.
      const conocidos = new Set<string>(allPermissions)
      const negadosDesconocidos = (currentRolePermission?.deniedPermissions ?? []).filter(p => !conocidos.has(p))
      const deniedToSave = Array.from(new Set([...defaultEfectivos.filter(p => !seleccionados.has(p)), ...negadosDesconocidos]))

      updateMutation.mutate({ permissions: permissionsToSave, denied: deniedToSave })
    } else if (hasConfigChanges) {
      // Appearance-only save already succeeded above; just close the modal.
      setHasConfigChanges(false)
      onClose()
    }
  }, [
    permisosListos,
    aparienciaLista,
    defaultEfectivos,
    modifiedPermissions,
    allPermissions,
    currentRolePermission,
    updateMutation,
    wildcard,
    isFullAccess,
    hasChanges,
    hasConfigChanges,
    role,
    roleDisplayName,
    roleDescription,
    roleColor,
    roleShowAsSeller,
    updateConfigsAsync,
    toast,
    tCommon,
    t,
    onClose,
    modoNuevo,
    dependencias,
    accionTodos,
    inicial,
    guardarMutation,
    soloLectura,
    conflicto,
    versionAlAbrir,
  ])
  // Mientras se guarda (también la apariencia, que va primero y espera al servidor) nada del editor se puede tocar:
  // lo que se manda es la lista de cuando se tocó «Guardar».
  const [guardando, setGuardando] = useState(false)
  const handleSave = useCallback(async () => {
    setGuardando(true)
    try {
      await guardarTodo()
    } finally {
      setGuardando(false)
    }
  }, [guardarTodo])

  const ocupado =
    updateMutation.isPending || guardarMutation.isPending || revertMutation.isPending || recargando || guardando || isUpdatingConfig
  // Mientras se guarda no se cierra ni se descarta: la petición ya salió y «Descartar» mentiría (Codex r7 #1).
  const handleClose = useCallback(() => {
    if (ocupado) return
    if (hasChanges || hasConfigChanges) {
      setShowUnsavedDialog(true)
      return
    }
    onClose()
  }, [ocupado, hasChanges, hasConfigChanges, onClose])

  const confirmDiscard = useCallback(() => {
    setShowUnsavedDialog(false)
    setHasChanges(false)
    onClose()
  }, [onClose])

  // Con «Todos los permisos» prendido las casillas quedan marcadas y en gris: para quitar una, primero se apaga.
  const casillasBloqueadas = ocupado || soloLectura || (modoNuevo && todosPrendido)

  // Niveles (Básico · Ampliado · Completo), D12: un atajo que marca una lista; el guardado es el de siempre.
  const nivelActual = useMemo(
    () => (modoNuevo && todosPrendido ? ({ nivel: 'todos' } as const) : nivelDeLaLista(modifiedPermissions, visibles)),
    [modifiedPermissions, visibles, modoNuevo, todosPrendido],
  )
  const motivoNivelApagado = !modoNuevo
    ? t('rolePermissions.niveles.motivoViejo')
    : soloLectura
      ? t('rolePermissions.niveles.motivoSoloLectura')
      : isOwnRole
        ? t('rolePermissions.niveles.motivoPropio')
        : conflicto || permisoNecesario
          ? t('rolePermissions.niveles.motivoAviso')
          : ocupado
            ? t('rolePermissions.niveles.motivoOcupado')
            : todosPrendido
              ? t('rolePermissions.niveles.motivoTodos')
              : null
  // Tocar un nivel marca las casillas AL MOMENTO, en el borrador (como tocar cualquier casilla): «Guardar» manda lo que se ve.
  // La nota de debajo dice sólo lo que hizo ESE toque; desaparece en cuanto el borrador cambia por otro lado. Con «Todos los
  // permisos» prendido no hay nivel (rumbo B): el selector queda en gris hasta apagarlo.
  const [nota, setNota] = useState<{
    nivel: NivelDePermisos
    despues: string[]
    dinero: string[]
    omitidas: string[]
    noQuitadas: string[]
    yaTiene: boolean
  } | null>(null)
  const notaVisible = nota && nota.despues === modifiedPermissions ? nota : null
  const elegirNivel = useCallback(
    (nivel: NivelDePermisos) => {
      if (!dependencias || todosPrendido || ocupado) return
      const r = aplicarNivel(nivel, { visibles, dependencias, puestoDeQuienEdita: staffInfo?.role ?? '', actuales: modifiedPermissions })
      const sinCambios = r.cambios.marcar.length === 0 && r.cambios.desmarcar.length === 0
      const yaTiene = sinCambios && nivelDeLaLista(modifiedPermissions, visibles).nivel === nivel
      const despues = sinCambios ? modifiedPermissions : r.marcadas
      if (!sinCambios) {
        setModifiedPermissions(despues)
        setWildcard(false)
        setPendiente(null)
        setHasChanges(true)
      }
      setNota({
        nivel,
        despues,
        dinero: r.cambios.marcar.filter(p => CASILLAS_DE_DINERO.includes(p)),
        omitidas: r.omitidas,
        noQuitadas: r.noQuitadas,
        yaTiene,
      })
    },
    [dependencias, visibles, staffInfo?.role, modifiedPermissions, todosPrendido, ocupado],
  )
  // Header actions
  const headerActions = (
    <div className="flex items-center gap-2">
      {currentRolePermission?.isCustom && !soloLectura && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // Con borrador, la versión con que se abrió (como «Guardar»): si otra pestaña guardó, 409 y «Recargar» (Codex r7 #3).
            setVersionDeRestablecer(modoNuevo ? versionAlAbrir : currentRolePermission.version)
            setShowRevertDialog(true)
          }}
          disabled={ocupado}
          className="text-destructive hover:text-destructive"
        >
          <RotateCcw className="h-4 w-4 mr-1.5" />
          {t('rolePermissions.revertToDefaults')}
        </Button>
      )}
      <Button
        onClick={handleSave}
        disabled={
          (!hasChanges && !hasConfigChanges) ||
          (soloLectura && !hasConfigChanges) ||
          ocupado ||
          // Con el aviso de «Recargar», otro intento chocaría igual.
          conflicto !== null ||
          // Wait for rolePermissionsData to load before allowing save. Without
          // this guard a click during the initial fetch sends modifiedPermissions=[]
          // and wipes the role (see handleSave comment).
          (hasChanges && !permisosListos)
        }
        size="sm"
        className="min-w-[100px]"
      >
        {guardando || updateMutation.isPending || guardarMutation.isPending ? (
          <>
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-1.5" />
            {t('rolePermissions.saving')}
          </>
        ) : (
          <>
            <Save className="h-4 w-4 mr-1.5" />
            {t('rolePermissions.saveChanges')}
          </>
        )}
      </Button>
    </div>
  )

  return (
    <>
      <FullScreenModal open={open} onClose={handleClose} closeDisabled={ocupado} title={roleLabel} actions={headerActions}>
        {/* Mientras se guarda o se recarga, TODO lo de adentro queda inerte (casillas, interruptores, niveles, «Apagar»/«Cancelar»):
            lo que se manda es lo del toque en «Guardar» y la pantalla no puede apartarse de eso (rumbo B, Codex r6 #1). */}
        <fieldset
          disabled={ocupado}
          aria-disabled={ocupado || undefined}
          aria-busy={ocupado || undefined}
          // `disabled` apaga los controles; esto, también lo que sólo pliega o despliega una sección (Codex r8 #6).
          style={ocupado ? { pointerEvents: 'none' } : undefined}
          className="min-w-0 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
        >
          {/* Self-modification warning */}
          {isOwnRole && (
            <Alert className="bg-yellow-50 dark:bg-yellow-950/50 border-yellow-200 dark:border-yellow-800">
              <AlertTriangle className="h-4 w-4 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
              <AlertDescription className="text-xs sm:text-sm text-yellow-800 dark:text-yellow-200">
                {t('rolePermissions.modifyingOwnRole')}
              </AlertDescription>
            </Alert>
          )}

          {/* 409 del SERVIDOR: su texto y «Recargar» (hz:e255fb63:D3) */}
          {conflicto && (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <AlertDescription>{conflicto}</AlertDescription>
              <Button size="sm" variant="outline" onClick={() => void recargar()} className="shrink-0">
                {t('rolePermissions.dependencias.recargar')}
              </Button>
            </Alert>
          )}
          {/* Puesto que no se edita por casillas (SUPERADMIN tras el corte, o 400 PUESTO_NO_EDITABLE): sin «Recargar» */}
          {avisoNoEditable && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{avisoNoEditable}</AlertDescription>
            </Alert>
          )}
          {/* 400 PERMISO_NECESARIO: su texto y «Apagar las dos», que manda también el permiso que obliga */}
          {permisoNecesario && (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <AlertDescription>{permisoNecesario.mensaje}</AlertDescription>
              {permisoNecesario.loNecesita && (
                <Button size="sm" variant="outline" onClick={apagarLasDos} disabled={casillasBloqueadas} className="shrink-0">
                  {t('rolePermissions.dependencias.apagarLasDos')}
                </Button>
              )}
            </Alert>
          )}

          {/* Role Appearance (display name, description, color) */}
          <AvisoDeCarga query={configQuery} hayDatos={aparienciaLista} />
          <Collapsible open={appearanceOpen && aparienciaLista} onOpenChange={setAppearanceOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                disabled={!aparienciaLista}
                className="w-full rounded-xl border border-border p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-accent/30 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Palette className="h-5 w-5 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-left">{t('roleDisplayNames.appearance', 'Apariencia')}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5 text-left">
                      {t('roleDisplayNames.appearanceDesc', 'Nombre, descripción y color del badge')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <Badge
                    variant="soft"
                    className="border"
                    style={
                      roleColor
                        ? {
                            backgroundColor: `${roleColor}20`,
                            color: roleColor,
                            borderColor: `${roleColor}40`,
                          }
                        : undefined
                    }
                  >
                    {roleDisplayName || DEFAULT_ROLE_DISPLAY_NAMES[role]}
                  </Badge>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${appearanceOpen ? 'rotate-180' : ''}`} />
                </div>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="rounded-xl border border-border border-t-0 rounded-t-none px-4 sm:px-5 pb-4 sm:pb-5 pt-3 space-y-4">
                {/* Display Name */}
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-display-name" className="text-sm">
                      {t('roleDisplayNames.displayName', 'Nombre para mostrar')}
                    </Label>
                    <Input
                      id="role-display-name"
                      value={roleDisplayName}
                      onChange={e => setRoleDisplayName(e.target.value)}
                      placeholder={DEFAULT_ROLE_DISPLAY_NAMES[role]}
                      maxLength={50}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="role-description" className="text-sm">
                      {t('roleDisplayNames.description', 'Descripción')}
                      <span className="text-muted-foreground ml-1">({tCommon('optional', 'opcional')})</span>
                    </Label>
                    <Input
                      id="role-description"
                      value={roleDescription}
                      onChange={e => setRoleDescription(e.target.value)}
                      placeholder={t('roleDisplayNames.descriptionPlaceholder', 'Breve descripción de este rol...')}
                      maxLength={200}
                    />
                  </div>
                </div>

                {/* Color */}
                <div className="space-y-1.5">
                  <Label className="text-sm">
                    {t('roleDisplayNames.badgeColor', 'Color del badge')}
                    <span className="text-muted-foreground ml-1">({tCommon('optional', 'opcional')})</span>
                  </Label>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setRoleColor(null)}
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${
                        roleColor === null ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:border-muted-foreground'
                      }`}
                      title={t('roleDisplayNames.defaultColor', 'Color por defecto')}
                    >
                      <X className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    {ROLE_COLORS.map(color => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setRoleColor(color)}
                        className={`w-7 h-7 rounded-full border-2 transition-all ${
                          roleColor === color ? 'border-primary ring-2 ring-primary/20 scale-110' : 'border-transparent hover:scale-105'
                        }`}
                        style={{ backgroundColor: color }}
                        title={color}
                      />
                    ))}
                  </div>
                </div>

                {/* Aparece como vendedor en el POS (founder, 2026-09-01):
                    default PRENDIDO — se apaga para roles que no venden, como
                    un VIEWER renombrado a "Investor". */}
                <div className="rounded-lg border border-input p-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <Label htmlFor="role-show-as-seller" className="text-sm">
                      {t('roleDisplayNames.showAsSeller', 'Aparece como vendedor en el punto de venta')}
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t(
                        'roleDisplayNames.showAsSellerDesc',
                        'Apágalo para que este rol no salga en la lista de "Vendedor" al cobrar (por ejemplo, inversionistas).',
                      )}
                    </p>
                  </div>
                  <Switch id="role-show-as-seller" checked={roleShowAsSeller} onCheckedChange={setRoleShowAsSeller} />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          <AvisoDeCarga query={rolePermissionsQuery} hayDatos={permisosListos} />
          <AvisoDeCarga query={jerarquiaQuery} hayDatos={permisosListos} />
          {(rolePermissionsQuery.isLoading || jerarquiaQuery.isLoading) && <Skeleton className="h-96 w-full rounded-xl" />}
          {permisosListos && (
            <>
              {/* Full Access toggle card */}
              <div className="rounded-xl border border-border p-4 sm:p-5 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold">{t('rolePermissions.allPermissions', 'Full Access')}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('rolePermissions.wildcardActive', 'This role has wildcard permissions (*:*) granting full access to all features.')}
                  </p>
                  {modoNuevo && accionTodos === 'apagar' && (
                    <p className="text-xs text-foreground mt-1.5">{t('rolePermissions.dependencias.sinPermisosNuevos')}</p>
                  )}
                </div>
                <Switch
                  checked={isFullAccess}
                  onCheckedChange={toggleFullAccess}
                  aria-label={t('rolePermissions.allPermissions')}
                  disabled={ocupado || soloLectura}
                  className="data-[state=checked]:bg-foreground dark:data-[state=checked]:bg-foreground flex-shrink-0"
                />
              </div>

              <NivelDelPuesto
                actual={nivelActual}
                onElegir={elegirNivel}
                motivoApagado={motivoNivelApagado}
                nota={notaVisible ? <NotaDeNivel nota={notaVisible} /> : null}
              />

              {/* Search */}
              <div id="casillas-del-puesto">
                <PermissionSearch value={searchTerm} onChange={setSearchTerm} className="max-w-lg" />
              </div>

              {/* Two-column layout: Category Nav | Detail Panel */}
              <DependenciasDelEditorContext.Provider value={editorDeDependencias && { ...editorDeDependencias, ocupado }}>
                <div className="grid gap-5 md:grid-cols-[280px_1fr] lg:grid-cols-[320px_1fr] min-h-[400px]">
                  {/* Left: Category navigation (desktop) */}
                  <div className="hidden md:block rounded-xl border border-border overflow-hidden sticky top-0 self-start h-[calc(100vh-320px)]">
                    <PermissionCategoryNav
                      superCategories={filteredAllCategories}
                      selectedCategoryKey={selectedCategoryKey}
                      onSelectCategory={setSelectedCategoryKey}
                      getCategoryStatus={getCategoryStatus}
                      className="h-full"
                    />
                  </div>

                  {/* Right: Detail panel */}
                  <div className="min-w-0">
                    {/* Mobile: collapsible list */}
                    <div className="md:hidden space-y-3">
                      {filteredAllCategories.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground text-sm">{t('rolePermissions.noResultsFound')}</div>
                      ) : (
                        filteredAllCategories.map(superCategory => (
                          <PermissionSuperCategory
                            key={superCategory.id}
                            superCategory={superCategory}
                            selectedPermissions={selectedPermissionsSet}
                            defaultPermissions={defaultPermissions}
                            impliedMap={modoNuevo ? undefined : impliedMap}
                            onChange={handlePermissionChange}
                            searchTerm={debouncedSearchTerm}
                            isExpanded={expandedCategories.has(superCategory.id)}
                            onToggleExpand={() => toggleCategoryExpansion(superCategory.id)}
                            disabled={casillasBloqueadas}
                            isOwnRole={isOwnRole}
                          />
                        ))
                      )}
                    </div>

                    {/* Desktop: selected category detail */}
                    <div className="hidden md:block">
                      {selectedCategoryKey ? (
                        <PermissionDetailPanel
                          categoryKey={selectedCategoryKey}
                          selectedPermissions={selectedPermissionsSet}
                          defaultPermissions={defaultPermissions}
                          impliedMap={modoNuevo ? undefined : impliedMap}
                          onChange={handlePermissionChange}
                          disabled={casillasBloqueadas}
                          isOwnRole={isOwnRole}
                          searchTerm={debouncedSearchTerm}
                        />
                      ) : (
                        <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">
                          {t('rolePermissions.selectRoleDesc', 'Choose a category to customize permissions')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </DependenciasDelEditorContext.Provider>
            </>
          )}
        </fieldset>
      </FullScreenModal>

      {/* Unsaved changes dialog */}
      <SimpleConfirmDialog
        open={showUnsavedDialog}
        onOpenChange={setShowUnsavedDialog}
        title={t('rolePermissions.unsavedChanges')}
        message={t('rolePermissions.unsavedChangesMessage')}
        confirmLabel={t('rolePermissions.discard')}
        cancelLabel={t('rolePermissions.cancel')}
        onConfirm={confirmDiscard}
        variant="destructive"
      />

      {/* Aplicar un nivel: el aviso sale de los mismos cambios que se guardan */}
      {/* Revert dialog */}
      <SimpleConfirmDialog
        open={showRevertDialog}
        onOpenChange={setShowRevertDialog}
        title={t('rolePermissions.confirmRevert', { role: roleLabel })}
        // En el modo nuevo el puesto se guarda con la lista de Avoqado y deja de recibir solo los permisos nuevos.
        message={modoNuevo ? t('rolePermissions.dependencias.restablecerListaExacta') : t('rolePermissions.confirmRevertMessage')}
        confirmLabel={t('rolePermissions.revertToDefaults')}
        cancelLabel={t('rolePermissions.cancel')}
        onConfirm={() => {
          revertMutation.mutate(versionDeRestablecer)
          setShowRevertDialog(false)
        }}
        isLoading={revertMutation.isPending}
        variant="destructive"
      />
    </>
  )
}

export default PermissionEditorModal
