import { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, RotateCcw, Save, ChevronDown, Palette, X } from 'lucide-react'
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounce } from '@/hooks/useDebounce'
import { useRoleConfig, roleConfigQueryKey } from '@/hooks/use-role-config'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { esSinPermiso, reintentarSalvoSinPermisoNiPlazo } from '@/lib/reintentoSinPermiso'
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
import rolePermissionService, { type CambiosDelPuesto, type RolePermission } from '@/services/rolePermission.service'
import roleConfigService from '@/services/role-config.service'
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

// Sin respuesta (red caída, tiempo agotado) o un 5xx (un intermediario, o el SERVIDOR que ya escribió y falló al armar su
// respuesta): pudo quedar o no. No se sabe cómo terminó y nunca se dice «no se guardó» (Codex r10 #6 y r12 #6).
const sinDesenlace = (error: any) => (!error?.response && typeof error?.code === 'string') || error?.response?.status >= 500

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
  // La que dejó atrás una escritura propia: una lectura con ella sólo va atrasada, no es de otra persona (puerta única, D12).
  const [versionReemplazada, setVersionReemplazada] = useState<string | undefined>(undefined)
  // Si el puesto estaba personalizado en la lectura del borrador: de ahí sale «Revertir a Predeterminados» (Codex r9 #7).
  const [personalizadoAlAbrir, setPersonalizadoAlAbrir] = useState(false)
  // «Restablecer» guarda la versión al abrir su confirmación y no la refresca aunque la lista se recargue (r1 #10).
  const [versionDeRestablecer, setVersionDeRestablecer] = useState<string | undefined>(undefined)
  const [pendiente, setPendiente] = useState<PeticionPendiente | null>(null)
  // «Recargar» en curso: mientras la lectura nueva no llega, el editor no se toca (lo que se cambiara se perdería al llegar).
  const [recargando, setRecargando] = useState(false)
  // 409 (otra persona cambió el puesto, o ya se guardó con la versión nueva): el texto del servidor con «Recargar».
  const [conflicto, setConflicto] = useState<string | null>(null)
  // Una escritura sin respuesta: no se sabe si quedó. El aviso y el diálogo de salir lo dicen así (Codex r11 #3).
  const [enDuda, setEnDuda] = useState(false)
  // Lo mismo para la Apariencia, aparte: «Recargar» sólo relee permisos y no la resuelve (Codex r14 #2). La resuelve la lectura
  // que llega después de escribir: con ella, lo que el dueño escribió y no quedó vuelve a contar como «sin guardar».
  const [aparienciaEnDuda, setAparienciaEnDuda] = useState(false)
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
  // El SERVIDOR no deja quitar un color ya guardado (sólo acepta un color): «Color por defecto» se apaga para no prometer lo que no
  // se guarda (Codex r8 #8 y r13 #1).
  const colorGuardado = roleConfigs.find(c => c.role === role)?.color || null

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
    // Con límite: una lectura colgada no deja el editor esperando para siempre; falla y sale «Reintentar» (Codex r15 #5).
    queryFn: () => rolePermissionService.getAllRolePermissions(venueId, { timeout: 30_000 }),
    enabled: !!venueId && open,
    retry: reintentarSalvoSinPermisoNiPlazo,
  })

  // Las dependencias del editor vienen del SERVIDOR (`dependenciasDelEditor`), no del mapa viejo de este repo.
  const jerarquiaQuery = useQuery({
    queryKey: ['roleHierarchyInfo'],
    queryFn: () => rolePermissionService.getRoleHierarchyInfo({ timeout: 30_000 }),
    enabled: open,
    retry: reintentarSalvoSinPermisoNiPlazo,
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
  // Sin red la consulta queda en pausa (ni cargando ni con error): también se espera, nunca se abre el editor viejo (Codex r9 #4).
  // Sin red las lecturas se pausan: la copia en memoria puede ser vieja y nada se escribe sobre ella (Codex r14 #4).
  // También si se cae la red con el editor ya cargado (las lecturas quedan quietas, no en pausa) (Codex r15 #4).
  const enLinea = useSyncExternalStore(
    useCallback(cb => onlineManager.subscribe(cb), []),
    () => onlineManager.isOnline(),
  )
  const lecturaEnPausa = rolePermissionsQuery.isPaused || jerarquiaQuery.isPaused || !enLinea
  const permisosListos =
    currentRolePermission !== undefined &&
    (jerarquiaQuery.data !== undefined || (jerarquiaQuery.isError && currentRolePermission.admiteCambios !== true))
  // Es otra lectura: guardar la apariencia sin ella pondría el nombre de fábrica encima del propio. Se pone en `true` abajo,
  // después del efecto que limpia al abrir.
  const [aparienciaLista, setAparienciaLista] = useState(false)
  // Qué campos de Apariencia editó el dueño (nombre, descripción, color, vendedor) desde que abrió o desde su último guardado de
  // Apariencia: ésos se mandan, y una lectura nueva no los pisa aunque vuelva a teclear el valor de antes (Codex r10 #2 y r12 #4).
  const tocado = useRef([false, false, false, false])
  // Sin permiso de ver la Apariencia (403) no hay lectura que esperar: los permisos se guardan solos (Codex r16 #6).
  const aparienciaSinPermiso = esSinPermiso(configQuery.error)
  // Hay un borrador de Apariencia (o una duda) que todavía no se puede comparar con lo del SERVIDOR: nada se escribe hasta que
  // llegue la lectura, para no cerrar el editor dejándolo sin saber si quedó (Codex r15 #2). Cuenta como borrador: una lectura
  // nueva de permisos no se toma sola y pide «Recargar» (Codex r16 #2).
  const aparienciaPorResolver = !aparienciaLista && !aparienciaSinPermiso && (aparienciaEnDuda || tocado.current.some(Boolean))
  // Sin borrador manda la lectura; con borrador, el formato con que se empezó a editar (Codex f3 r1 #3).
  const modoNuevo = hasChanges ? modoAlAbrir : modoNuevoDelGet
  // Tras el corte SUPERADMIN no se edita por casillas (el SERVIDOR lo dice con `admiteCambios: false` mientras los demás
  // puestos ya lo admiten). Antes del corte ningún puesto lo admite y SUPERADMIN se edita como siempre.
  const corteHecho = rolePermissionsQuery.data?.data.some(rp => rp.admiteCambios === true) ?? false
  const noEditableDelGet = role === StaffRole.SUPERADMIN && corteHecho && currentRolePermission?.admiteCambios !== true
  const avisoNoEditable = noEditable ?? (noEditableDelGet ? t('rolePermissions.dependencias.puestoNoEditable') : null)
  const soloLectura = avisoNoEditable !== null

  // Una lectura con otra versión que la del borrador: otra persona (u otra pestaña) guardó. Con borrador (permisos o
  // Apariencia) no se toma: se enseña «Recargar» y la puerta de escritura se niega (puerta única, D12, Codex r9 #1 y #7).
  const versionDelGet = currentRolePermission?.version
  const lecturaAtrasada = versionDelGet !== undefined && versionDelGet === versionReemplazada
  const desfasado =
    modoNuevo && versionAlAbrir !== undefined && versionDelGet !== undefined && versionDelGet !== versionAlAbrir && !lecturaAtrasada
  const sucio = hasChanges || hasConfigChanges || aparienciaPorResolver
  // Para revisar, después de cada espera del guardado, si llegó otra versión de permisos mientras tanto (Codex r16 #4).
  const desfasadoAhora = useRef(false)
  desfasadoAhora.current = desfasado
  const avisoRecargar = conflicto ?? (desfasado && sucio ? t('rolePermissions.dependencias.recargaLaPagina') : null)

  // Toma una lectura como base del borrador: lo que se pinta, su versión, si está personalizado y sus dependencias.
  const adoptar = useCallback(
    (rp: RolePermission, deps: typeof dependenciasDelGet) => {
      const modo = rp.admiteCambios === true && rp.version !== undefined && !!deps
      setPendiente(null)
      setModoAlAbrir(modo)
      setDependenciasAlAbrir(deps)
      setPersonalizadoAlAbrir(rp.isCustom)
      setVersionAlAbrir(rp.version)
      setVersionReemplazada(undefined)
      if (modo) {
        // Se pinta con `permisosAbiertos` (`*:refund` marca «Realizar reembolsos», r1 #12). Con «Todos los permisos», todo
        // lo conocido queda marcado (y en gris mientras siga prendido).
        const abiertos = rp.permisosAbiertos ?? rp.permissions
        const marcados = rp.accesoTotal ? [...new Set([...abiertos, ...allPermissions])] : abiertos
        setModifiedPermissions(marcados)
        setInicial(marcados)
        setAntesDeTodos(marcados)
        setAccesoTotalAlAbrir(rp.accesoTotal === true)
        setAccionTodos(null)
        return
      }
      if (rp.permissions.includes('*:*')) {
        setModifiedPermissions(allPermissions)
        setWildcard(true)
      } else {
        setModifiedPermissions(rp.permissions)
        setWildcard(false)
      }
    },
    [allPermissions],
  )

  // La lectura se toma al abrir y cada vez que llega una nueva SIN borrador; nunca la que sólo va atrás de lo que este editor
  // acaba de guardar.
  const tomarLectura =
    open && permisosListos && currentRolePermission !== undefined && !hasChanges && !lecturaAtrasada && !((hasConfigChanges || aparienciaPorResolver) && desfasado)
  useEffect(() => {
    if (tomarLectura && currentRolePermission) adoptar(currentRolePermission, dependenciasDelGet)
  }, [tomarLectura, currentRolePermission, dependenciasDelGet, adoptar])

  // Con qué se llenó CADA campo de apariencia la última vez (nombre, descripción, color, vendedor); `null` = todavía no se
  // llenan desde que se abrió.
  // 🔴 La Apariencia que se enseña y contra la que se compara es SIEMPRE una lectura que terminó después de abrir y después de la
  // última escritura (Codex r15: comparar con copias locales, respuestas del PUT o lecturas en camino abría un caso por ronda).
  // Al abrir y tras cada escritura se relee; mientras tanto «Apariencia» está en gris y el título lleva «…».
  const leerDesde = useRef(Date.now())
  const refetchApariencia = useRef(configQuery.refetch)
  refetchApariencia.current = configQuery.refetch
  const releerApariencia = useCallback(() => {
    leerDesde.current = Date.now()
    setAparienciaLista(false)
    // Una lectura que ya iba en camino salió ANTES: se cancela y sale otra, para que la que llegue sea posterior (Codex r16 #1).
    void queryClient.cancelQueries({ queryKey: roleConfigQueryKey(venueId) }).then(() => refetchApariencia.current?.())
  }, [queryClient, venueId])

  // Reset state when modal opens. Sólo al abrir: la apariencia (otra consulta) puede llegar DESPUÉS de que el dueño ya
  // tocó casillas, y no debe borrar su borrador ni apagar «Guardar Cambios» (Codex f3 r2 #3).
  useEffect(() => {
    if (open) {
      setHasChanges(false)
      setHasConfigChanges(false)
      setNoEditable(null)
      setEnDuda(false)
      setAparienciaEnDuda(false)
      setSearchTerm('')
      setExpandedCategories(new Set())
      setAppearanceOpen(false)
      tocado.current = [false, false, false, false]
      // También con la copia en memoria fresca: un guardado sin respuesta pudo quedar después de esa lectura (Codex r15 #3).
      releerApariencia()
    }
  }, [open, role, releerApariencia])

  // La Apariencia queda lista cuando TERMINA BIEN una lectura posterior a `leerDesde`; si falla o se pausa sin red, sigue en gris
  // con su aviso y «Reintentar» (Codex r12 #3, r13 #4). Esa lectura también resuelve una duda: lo que quedó ya no cuenta como
  // «sin guardar», y lo que no quedó, sí.
  useEffect(() => {
    if (!open || aparienciaLista) return
    if (configQuery.data !== undefined && !configQuery.isFetching && (configQuery.dataUpdatedAt ?? 0) >= leerDesde.current) {
      // Lo que la lectura ya trae (lo que sí quedó, también con el nombre sin espacios al final) deja de ser borrador: una lectura
      // posterior lo vuelve a llenar y «Guardar» no lo manda otra vez (Codex r16 #3). Lo que no quedó sigue como borrador.
      const config = roleConfigs.find(c => c.role === role)
      const leido = [config?.displayName || DEFAULT_ROLE_DISPLAY_NAMES[role], config?.description || '', config?.color || null, config?.showAsSeller ?? true]
      const escrito = [roleDisplayName.trim(), roleDescription, roleColor, roleShowAsSeller]
      tocado.current = tocado.current.map((t, i) => t && escrito[i] !== leido[i])
      setAparienciaLista(true)
      setAparienciaEnDuda(false)
    }
  }, [open, role, configQuery.data, configQuery.isFetching, configQuery.dataUpdatedAt, aparienciaLista, roleConfigs, roleDisplayName, roleDescription, roleColor, roleShowAsSeller])

  // Los campos de apariencia toman lo que llega de la consulta, CAMPO POR CAMPO: uno que el dueño editó se queda como lo dejó
  // (Codex f3 r3, regresión 1: en bloque, editar sólo el nombre dejaba «vendedor» viejo y guardar lo volvía a prender).
  useEffect(() => {
    if (!open || !aparienciaLista) return
    const config = roleConfigs.find(c => c.role === role)
    if (!tocado.current[0]) setRoleDisplayName(config?.displayName || DEFAULT_ROLE_DISPLAY_NAMES[role])
    if (!tocado.current[1]) setRoleDescription(config?.description || '')
    if (!tocado.current[2]) setRoleColor(config?.color || null)
    // Default PRENDIDO: todos salen como vendedor mientras no se apague.
    if (!tocado.current[3]) setRoleShowAsSeller(config?.showAsSeller ?? true)
  }, [open, role, roleConfigs, aparienciaLista])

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

  /** 409 → aviso con «Recargar»; 400 PERMISO_NECESARIO → aviso con «Apagar las dos». Lo demás, el aviso de siempre. */
  const avisoDelServidor = useCallback((error: any, cambios?: CambiosDelPuesto) => {
    const data = error?.response?.data
    // Sin respuesta (red caída o tiempo agotado) no se sabe si el SERVIDOR lo aplicó: se dice así y se pide «Recargar». Repetir
    // con la misma versión daría 409 si sí quedó (Codex r10 #6).
    if (sinDesenlace(error)) {
      setConflicto(t('rolePermissions.dependencias.sinConfirmar'))
      setEnDuda(true)
      return true
    }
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
  }, [t])

  // «Recargar»: el aviso y el borrador se sueltan hasta que las DOS lecturas nuevas llegaron; si no, el editor se
  // reabriría con la lectura vieja (y su versión) y volvería a chocar con el 409 (D12). La lectura nueva se toma aunque haya
  // Apariencia sin guardar, que se queda como está (sus campos se llenan uno por uno).
  const recargar = useCallback(async () => {
    setRecargando(true)
    // Sin red la consulta se pausa y una lectura colgada no termina nunca: a los 20 s se suelta con su aviso y «Recargar»
    // vuelve a servir (Codex r11 #4). Si la lectura llega después, con borrador no se toma sola.
    let limite: ReturnType<typeof setTimeout> | undefined
    const lecturas = await Promise.race([
      Promise.allSettled([rolePermissionsQuery.refetch(), jerarquiaQuery.refetch()]),
      new Promise<null>(r => (limite = setTimeout(() => r(null), 20_000))),
    ])
    clearTimeout(limite)
    setRecargando(false)
    // Si alguna lectura falló, el editor sigue con su aviso: soltar el borrador lo reabriría con la versión vieja.
    const [lp, lj] = lecturas ?? []
    if (!lp || !lj || lp.status === 'rejected' || lj.status === 'rejected' || lp.value.isError || lj.value.isError) {
      toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.recargaFallo'), variant: 'destructive' })
      return
    }
    setConflicto(null)
    setEnDuda(false)
    setPermisoNecesario(null)
    setHasChanges(false)
    const rp = lp.value.data?.data.find(r => r.role === role)
    if (rp) adoptar(rp, lj.value.data?.data?.dependenciasDelEditor)
  }, [rolePermissionsQuery, jerarquiaQuery, toast, tCommon, t, role, adoptar])

  // «Apagar las dos»: «las dos» son EXACTAMENTE la que el servidor dijo que no se podía quitar y la que la necesita; lo demás
  // sale de lo marcado AHORA (no se pierde lo tocado después del aviso ni se apaga una tercera que se volvió a marcar). Sin
  // saber cuál era la primera (servidor viejo), se usan las bajas del intento rechazado. Lo que arrastran (lo marcado que las
  // necesita) se dice en el aviso y se apaga en pantalla: lo que se ve es lo que se manda (Codex r9 #2).
  const apagadoDeLasDos = useMemo(() => {
    if (!permisoNecesario?.loNecesita || !dependencias) return null
    const { loNecesita, permiso, cambios: delIntento } = permisoNecesario
    const lasDos = permiso ? [permiso, loNecesita] : [...delIntento.desmarcar, loNecesita]
    const sinLasDos = modifiedPermissions.filter(p => !lasDos.includes(p))
    const base = cambiosDelRol(inicial, sinLasDos, dependencias)
    const fuera = new Set([...base.desmarcar, ...lasDos])
    const cambios: CambiosDelPuesto = {
      ...(accionTodos === 'apagar' ? { accesoTotal: false } : {}),
      marcar: base.marcar.filter(p => !fuera.has(p)),
      desmarcar: [...fuera],
    }
    return { siguientes: sinLasDos.filter(p => !fuera.has(p)), arrastradas: sinLasDos.filter(p => fuera.has(p)), cambios }
  }, [permisoNecesario, dependencias, modifiedPermissions, inicial, accionTodos])

  // Reactively detect config changes
  useEffect(() => {
    if (!open) return
    const config = roleConfigs.find(c => c.role === role)
    const origName = config?.displayName || DEFAULT_ROLE_DISPLAY_NAMES[role]
    const origDesc = config?.description || ''
    const origColor = config?.color || null
    const origShowAsSeller = config?.showAsSeller ?? true
    // Sólo cuenta lo que el dueño tocó: tras guardar la Apariencia (y antes de que llegue la lectura nueva) nada queda «sin guardar»
    // aunque la lista en memoria todavía sea la de antes (Codex r13 #2 y #5).
    const t = tocado.current
    setHasConfigChanges(
      aparienciaLista &&
        ((t[0] && roleDisplayName.trim() !== origName) ||
          (t[1] && roleDescription !== origDesc) ||
          (t[2] && roleColor !== origColor) ||
          (t[3] && roleShowAsSeller !== origShowAsSeller)),
    )
  }, [open, roleDisplayName, roleDescription, roleColor, roleShowAsSeller, roleConfigs, role, aparienciaLista])

  // 🔴 La ÚNICA puerta de escritura del editor (D12, rumbo del founder del 7-dic tras Codex r9): «Guardar Cambios», «Apagar
  // las dos» y «Revertir a Predeterminados» pasan por aquí, y la Apariencia sólo se escribe desde aquí. Se niega si ya hay
  // una escritura en curso (también en el mismo instante: doble clic, o «Guardar» y «Revertir» juntos) o si el borrador quedó
  // atrás de una lectura nueva («Recargar»). Siempre manda la versión con que se armó el borrador. Primero la Apariencia (otro
  // registro, sin versión: repetirla no duplica nada) y luego los permisos (con versión). Si la Apariencia falla, no se manda
  // nada más; si fallan los permisos, la versión no avanzó y el editor sigue con su borrador (Codex r12).
  const escribiendo = useRef(false)
  const [guardando, setGuardando] = useState(false)
  type Escritura =
    | { tipo: 'guardar'; apagado?: { siguientes: string[]; cambios: CambiosDelPuesto } }
    | { tipo: 'revertir'; version: string | undefined }
  const escribir = useCallback(
    async (accion: Escritura) => {
      if (escribiendo.current) return
      // También la Apariencia sola espera al editor cargado: la puerta es la misma para todo (Codex r10 #1).
      if (!permisosListos || lecturaEnPausa || (accion.tipo === 'guardar' && aparienciaPorResolver)) return
      if (avisoRecargar) {
        setConflicto(avisoRecargar)
        return
      }
      escribiendo.current = true
      setGuardando(true)
      try {
        if (accion.tipo === 'revertir') {
          try {
            await rolePermissionService.deleteRolePermissions(venueId, role, accion.version)
          } catch (error: any) {
            if (!avisoDelServidor(error)) {
              toast({ title: tCommon('error'), description: motivoDelError(error, t('rolePermissions.revertError')), variant: 'destructive' })
            }
            return
          }
          queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
          toast({ title: t('rolePermissions.revertSuccess'), description: t('rolePermissions.revertSuccessDesc', { role: roleLabel }) })
          // Lo que no se había guardado se descarta (el diálogo lo dijo): el editor se cierra y nunca enseña la lista de antes
          // como si fuera la de ahora (Codex r9 #5).
          setHasChanges(false)
          setHasConfigChanges(false)
          onClose()
          return
        }

        // Primero la Apariencia (nombre, descripción, color, vendedor), como en develop. Si falla, no se manda nada más y el editor
        // sigue con todo su borrador. Con los permisos primero, una Apariencia que fallaba después (quitarse el permiso de editar
        // nombres en el mismo guardado, una lectura caída) dejaba el guardado a medias y había que cerrar el editor (Codex r12 #1-#3).
        // Sólo lo que el dueño tocó: un campo que no tocó no pisa lo que otra persona guardó (Codex r10 #2).
        let escribioApariencia = false
        if (hasConfigChanges) {
          const tocados = [...tocado.current]
          let leida: { displayName?: string } | undefined
          try {
            // El nombre que el dueño no tocó se lee justo antes de escribir (el SERVIDOR lo pide): el de la caché, de hasta 5 min,
            // pisaría el que otra persona guardó (Codex r11 #1).
            if (!tocados[0]) leida = (await roleConfigService.getRoleConfigs(venueId, { timeout: 30_000 })).configs.find(c => c.role === role)
          } catch {
            toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.aparienciaSinLeer'), variant: 'destructive' })
            return
          }
          // Lo que cambió mientras se leía el nombre: otra versión de permisos con un borrador de permisos, o la red (Codex r16 #4).
          if (hasChanges && desfasadoAhora.current) {
            setConflicto(t('rolePermissions.dependencias.recargaLaPagina'))
            return
          }
          if (!onlineManager.isOnline()) {
            toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.sinRedNadaSeMando'), variant: 'destructive' })
            return
          }
          const configUpdate: RoleConfigInput = {
            role,
            displayName: (tocados[0] ? roleDisplayName : leida?.displayName) || DEFAULT_ROLE_DISPLAY_NAMES[role],
            isActive: true,
          }
          // Vacía también se manda: el SERVIDOR la guarda vacía (Codex r13 #1). El color no se puede quitar (el SERVIDOR sólo acepta un
          // color): por eso «Color por defecto» está en gris si ya hay uno guardado.
          if (tocados[1]) configUpdate.description = roleDescription
          if (tocados[2] && roleColor) configUpdate.color = roleColor
          if (tocados[3]) configUpdate.showAsSeller = roleShowAsSeller
          try {
            await updateConfigsAsync([configUpdate])
          } catch (error: any) {
            // Sin desenlace no se sabe si quedó, y repetirla no duplica nada (no lleva versión). Un 4xx no escribió nada. Con la
            // duda se relee: hasta que llegue, nada se escribe y salir lo dice (Codex r13 #6, r15 #2).
            if (sinDesenlace(error)) {
              setAparienciaEnDuda(true)
              releerApariencia()
            }
            toast({
              title: tCommon('error'),
              description: sinDesenlace(error)
                ? t('rolePermissions.dependencias.aparienciaSinConfirmar')
                : t('rolePermissions.dependencias.aparienciaNoSeGuardo', {
                    motivo: error?.response?.data?.message || t('roleDisplayNames.saveError', 'Failed to save role config.'),
                  }),
              variant: 'destructive',
            })
            return
          }
          escribioApariencia = true
          tocado.current = [false, false, false, false]
          setHasConfigChanges(false)
          setAparienciaEnDuda(false)
          // Lo que se ve después es lo que guardó el SERVIDOR (p. ej. el nombre sin espacios al final): se relee (Codex r13 #2).
          releerApariencia()
        }
        // Los avisos de antes («Apagar las dos») se quitan hasta que la Apariencia quedó: si falla, siguen (Codex r13 #3).
        setConflicto(null)
        setPermisoNecesario(null)
        // Si después fallan los permisos, el dueño sabe que la Apariencia sí quedó.
        const aparienciaSiQuedo = () => {
          if (escribioApariencia) toast({ title: t('rolePermissions.dependencias.aparienciaSiQuedo', { role: roleLabel }) })
        }
        // Lo que cambió mientras se guardaba la Apariencia (Codex r16 #4): otra versión de permisos → «Recargar»; sin red → no se
        // mandan y el borrador sigue.
        if (escribioApariencia && hasChanges && !soloLectura) {
          if (desfasadoAhora.current) {
            setConflicto(t('rolePermissions.dependencias.recargaLaPagina'))
            aparienciaSiQuedo()
            return
          }
          if (!onlineManager.isOnline()) {
            toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.sinRedPermisosNoSeMandaron'), variant: 'destructive' })
            aparienciaSiQuedo()
            return
          }
        }
        if (!soloLectura) {
          // Editor nuevo: SÓLO las casillas que el dueño tocó, más «Todos los permisos» si lo movió (nunca todas las visibles,
          // r1 #9). Si todo quedó como al abrir, no se escribe nada.
          let lista = modifiedPermissions
          let cambios: CambiosDelPuesto | null = null
          if (accion.apagado) {
            lista = accion.apagado.siguientes
            cambios = accion.apagado.cambios
            setModifiedPermissions(lista)
          } else if (hasChanges && modoNuevo && dependencias) {
            cambios =
              accionTodos === 'prender'
                ? { marcar: [], desmarcar: [], accesoTotal: true }
                : { ...cambiosDelRol(inicial, modifiedPermissions, dependencias), ...(accionTodos === 'apagar' ? { accesoTotal: false } : {}) }
          }
          const hayCambios = !!cambios && (cambios.marcar.length > 0 || cambios.desmarcar.length > 0 || cambios.accesoTotal !== undefined)
          if (modoNuevo && cambios && hayCambios) {
            try {
              const r = await rolePermissionService.guardarCambios(venueId, role, cambios, versionAlAbrir ?? '')
              // Lo guardado es ahora la base del borrador: una lectura que todavía no trae este guardado no se toma por la de otra
              // persona.
              const nueva = r?.data?.version
              if (nueva && nueva !== versionAlAbrir) {
                setVersionReemplazada(versionAlAbrir)
                setVersionAlAbrir(nueva)
              }
            } catch (error: any) {
              if (!avisoDelServidor(error, cambios)) {
                toast({ title: tCommon('error'), description: motivoDelError(error, t('rolePermissions.updateError')), variant: 'destructive' })
              }
              aparienciaSiQuedo()
              return
            }
            setInicial(lista)
            setAntesDeTodos(lista)
            if (cambios.accesoTotal !== undefined) setAccesoTotalAlAbrir(cambios.accesoTotal)
            setAccionTodos(null)
            setHasChanges(false)
            queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
            toast({ title: t('rolePermissions.updateSuccess'), description: t('rolePermissions.updateSuccessDesc', { role: roleLabel }) })
          } else if (!modoNuevo && hasChanges) {
            // SERVIDOR viejo: la lista completa. Lo que el admin QUITÓ se calcula contra lo que el rol tendría de fábrica
            // (`defaultEfectivos`), nunca contra el catálogo: excluir algo que el rol nunca tuvo lo congelaría para siempre.
            // 🔴 Lo que el editor NO conoce se manda igual que llegó (p. ej. `sale-verifications:approve` negado en una
            // pestaña abierta antes de que existiera): sin esto, guardar le devolvería el permiso en silencio.
            const permissionsToSave = wildcard && isFullAccess ? ['*:*'] : modifiedPermissions
            const seleccionados = new Set(modifiedPermissions)
            const conocidos = new Set<string>(allPermissions)
            const negadosDesconocidos = (currentRolePermission?.deniedPermissions ?? []).filter(p => !conocidos.has(p))
            const deniedToSave = Array.from(new Set([...defaultEfectivos.filter(p => !seleccionados.has(p)), ...negadosDesconocidos]))
            try {
              await rolePermissionService.updateRolePermissions(venueId, role, permissionsToSave, deniedToSave)
            } catch (error: any) {
              if (!avisoDelServidor(error)) {
                toast({ title: tCommon('error'), description: motivoDelError(error, t('rolePermissions.updateError')), variant: 'destructive' })
              }
              aparienciaSiQuedo()
              return
            }
            setHasChanges(false)
            queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
            toast({ title: t('rolePermissions.updateSuccess'), description: t('rolePermissions.updateSuccessDesc', { role: roleLabel }) })
          } else {
            setHasChanges(false)
          }
        }

        setHasChanges(false)
        setHasConfigChanges(false)
        onClose()
      } finally {
        escribiendo.current = false
        setGuardando(false)
      }
    },
    [
      hasChanges,
      permisosListos,
      lecturaEnPausa,
      aparienciaPorResolver,
      releerApariencia,
      hasConfigChanges,
      avisoRecargar,
      venueId,
      role,
      avisoDelServidor,
      toast,
      tCommon,
      t,
      queryClient,
      roleLabel,
      onClose,
      soloLectura,
      modifiedPermissions,
      modoNuevo,
      dependencias,
      accionTodos,
      inicial,
      versionAlAbrir,
      wildcard,
      isFullAccess,
      allPermissions,
      currentRolePermission,
      defaultEfectivos,
      roleDisplayName,
      roleShowAsSeller,
      roleDescription,
      roleColor,
      updateConfigsAsync,
    ],
  )
  const handleSave = useCallback(() => void escribir({ tipo: 'guardar' }), [escribir])
  const apagarLasDos = useCallback(() => {
    if (apagadoDeLasDos) void escribir({ tipo: 'guardar', apagado: apagadoDeLasDos })
  }, [apagadoDeLasDos, escribir])

  const ocupado = guardando || recargando || isUpdatingConfig
  // Mientras se guarda no se cierra ni se descarta: la petición ya salió y «Descartar» mentiría (Codex r7 #1). Mientras sólo se
  // recarga sí se sale: una lectura sin red no encierra al dueño (Codex r10 #5); el editor se desmonta y la lectura se pierde.
  const handleClose = useCallback(() => {
    if (guardando) return
    // En duda también se pregunta, aunque no quede borrador: el diálogo dice que no se sabe si quedó (Codex r13 #6).
    if (hasChanges || hasConfigChanges || enDuda || aparienciaEnDuda) {
      setShowUnsavedDialog(true)
      return
    }
    onClose()
  }, [guardando, hasChanges, hasConfigChanges, enDuda, aparienciaEnDuda, onClose])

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
        : avisoRecargar || permisoNecesario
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
      {/* Sale de la lectura con que se armó el borrador (Codex r9 #7) y sólo con el editor ya cargado (r9 #4). */}
      {permisosListos && !lecturaEnPausa && personalizadoAlAbrir && !soloLectura && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // La versión con que se armó el borrador (como «Guardar»): si otra pestaña guardó, 409 y «Recargar» (Codex r7 #3).
            setVersionDeRestablecer(modoNuevo ? versionAlAbrir : currentRolePermission?.version)
            setShowRevertDialog(true)
          }}
          disabled={ocupado || avisoRecargar !== null}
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
          avisoRecargar !== null ||
          // Hasta que el editor cargó (también con sólo Apariencia, Codex r10 #1): sin la lectura, lo no marcado viajaría como
          // «quitado» y el puesto perdería casi todo.
          !permisosListos ||
          // Sin red, con la copia de antes, el editor espera: nada se escribe hasta que las lecturas vuelvan (Codex r14 #4).
          lecturaEnPausa ||
          // Un borrador de Apariencia que todavía no se puede comparar con la lectura nueva (tras una duda) (Codex r15 #2).
          aparienciaPorResolver
        }
        size="sm"
        className="min-w-[100px]"
      >
        {guardando ? (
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
      <FullScreenModal open={open} onClose={handleClose} closeDisabled={guardando} title={aparienciaLista || aparienciaSinPermiso ? roleLabel : `${roleLabel} …`} actions={headerActions}>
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
          {avisoRecargar && (
            <Alert variant="destructive" className="flex items-center justify-between gap-4">
              <AlertDescription>{avisoRecargar}</AlertDescription>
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
              <AlertDescription>
                <span>{permisoNecesario.mensaje}</span>
                {apagadoDeLasDos && apagadoDeLasDos.arrastradas.length > 0 && (
                  <span className="block mt-1">
                    {t(
                      apagadoDeLasDos.arrastradas.length === 1
                        ? 'rolePermissions.dependencias.seApagara'
                        : 'rolePermissions.dependencias.seApagaran',
                      { nombres: apagadoDeLasDos.arrastradas.map(p => `«${formatPermissionLabel(p, t)}»`).join(', ') },
                    )}
                  </span>
                )}
              </AlertDescription>
              {permisoNecesario.loNecesita && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={apagarLasDos}
                  // Las mismas esperas que «Guardar Cambios»: si la puerta se negaría, el botón no se ve disponible (Codex r16 #5).
                  disabled={casillasBloqueadas || avisoRecargar !== null || lecturaEnPausa || !permisosListos || aparienciaPorResolver}
                  className="shrink-0"
                >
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
                    {/* Mientras llega la lectura nueva no se enseña un nombre que puede ser el de antes (Codex r12 #3). */}
                    {aparienciaLista ? roleDisplayName || DEFAULT_ROLE_DISPLAY_NAMES[role] : '…'}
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
                      onChange={e => {
                        tocado.current[0] = true
                        setRoleDisplayName(e.target.value)
                      }}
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
                      onChange={e => {
                        tocado.current[1] = true
                        setRoleDescription(e.target.value)
                      }}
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
                      disabled={!!colorGuardado}
                      onClick={() => {
                        tocado.current[2] = true
                        setRoleColor(null)
                      }}
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                        roleColor === null ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:border-muted-foreground'
                      }`}
                      title={colorGuardado ? t('rolePermissions.dependencias.colorNoSeQuita') : t('roleDisplayNames.defaultColor', 'Color por defecto')}
                      aria-label={colorGuardado ? t('rolePermissions.dependencias.colorNoSeQuita') : t('roleDisplayNames.defaultColor', 'Color por defecto')}
                    >
                      <X className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    {ROLE_COLORS.map(color => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => {
                          tocado.current[2] = true
                          setRoleColor(color)
                        }}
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
                  <Switch id="role-show-as-seller" checked={roleShowAsSeller} onCheckedChange={v => {
                      tocado.current[3] = true
                      setRoleShowAsSeller(v)
                    }}
                  />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {/* Un solo aviso para las dos lecturas (cada una con su «Reintentar» si es la que falló). */}
          <AvisoDeCarga query={rolePermissionsQuery.isError ? rolePermissionsQuery : jerarquiaQuery} hayDatos={permisosListos} />
          {/* Cargando, o sin red con la lectura en pausa: el editor espera, nunca abre a medias. */}
          {!permisosListos && !rolePermissionsQuery.isError && !jerarquiaQuery.isError && <Skeleton className="h-96 w-full rounded-xl" />}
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
        message={enDuda || aparienciaEnDuda ? t('rolePermissions.dependencias.salirEnDuda') : t('rolePermissions.unsavedChangesMessage')}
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
        // Con cambios sin guardar, también dice que se descartan (Codex r9 #5).
        message={[
          modoNuevo ? t('rolePermissions.dependencias.restablecerListaExacta') : t('rolePermissions.confirmRevertMessage'),
          sucio ? t('rolePermissions.dependencias.revertirDescarta') : '',
          // «Revertir» no toca la Apariencia: si su guardado quedó en duda, se dice cómo comprobarlo (Codex r14 #2).
          aparienciaEnDuda ? t('rolePermissions.dependencias.revertirAparienciaEnDuda') : '',
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel={t('rolePermissions.revertToDefaults')}
        cancelLabel={t('rolePermissions.cancel')}
        onConfirm={() => {
          setShowRevertDialog(false)
          void escribir({ tipo: 'revertir', version: versionDeRestablecer })
        }}
        isLoading={guardando}
        variant="destructive"
      />
    </>
  )
}

export default PermissionEditorModal
