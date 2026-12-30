import { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, RotateCcw, Save, ChevronDown, Palette, X } from 'lucide-react'
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounce } from '@/hooks/useDebounce'
import { useRoleConfig, roleConfigQueryKey } from '@/hooks/use-role-config'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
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
import { esPanelDesactualizado, recargarElPanel } from '@/lib/permissions/editorDePermisos'
import rolePermissionService, {
  type AparienciaDelPuesto,
  type CambiosDeApariencia,
  type CambiosDelPuesto,
  type RolePermission,
} from '@/services/rolePermission.service'
import { PERMISSION_CATEGORIES, CRITICAL_PERMISSIONS } from '@/lib/permissions/roleHierarchy'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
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
import {
  casillasFijas,
  casillasDeNivel,
  DependenciasDelEditorContext,
  type EditorDeDependencias,
  type PeticionPendiente,
} from './DependenciasDelEditor'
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
  const { getDisplayName: getRoleDisplayName, updateConfigsAsync, isUpdating: isUpdatingConfig } = useRoleConfig()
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
  // D12, rumbo C: la Apariencia sale de la MISMA lectura que las casillas (`apariencia` y `versionApariencia` del GET) y se guarda
  // en la MISMA petición y transacción. Con un SERVIDOR viejo, que no la manda, «Apariencia» queda en gris.
  const [aparienciaAlAbrir, setAparienciaAlAbrir] = useState<AparienciaDelPuesto | undefined>(undefined)
  const [versionAparienciaAlAbrir, setVersionAparienciaAlAbrir] = useState<string | undefined>(undefined)
  const aparienciaLista = aparienciaAlAbrir !== undefined
  // El SERVIDOR manda la versión pero no la Apariencia: quien edita no tiene «role-config:read» (Codex r18 #4). Queda en gris y se dice.
  const aparienciaSinPermiso = !aparienciaLista && versionAparienciaAlAbrir !== undefined
  // SÓLO lo que el dueño cambió contra la lectura con que abrió: eso se manda, y si no hay nada no hay borrador de Apariencia.
  // Un nombre vacío guarda el de fábrica (el que se ve de ejemplo en el campo), como el panel publicado; nunca se descarta en silencio
  // (Codex r20 #5).
  const aparienciaPedida = useMemo<CambiosDeApariencia>(() => {
    const a = aparienciaAlAbrir
    if (!a) return {}
    const r: CambiosDeApariencia = {}
    const nombre = roleDisplayName.trim() || DEFAULT_ROLE_DISPLAY_NAMES[role]
    if (nombre !== a.displayName) r.displayName = nombre
    if (roleDescription.trim() !== (a.description ?? '')) r.description = roleDescription.trim()
    if (roleColor !== a.color) r.color = roleColor
    if (roleShowAsSeller !== a.showAsSeller) r.showAsSeller = roleShowAsSeller
    return r
  }, [aparienciaAlAbrir, roleDisplayName, roleDescription, roleColor, roleShowAsSeller, role])
  const hasConfigChanges = Object.keys(aparienciaPedida).length > 0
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
  // Si el puesto estaba personalizado en la lectura del borrador: de ahí sale «Revertir a Predeterminados» (Codex r9 #7).
  const [restableceAlAbrir, setRestableceAlAbrir] = useState(false)
  // «Restablecer» guarda la versión al abrir su confirmación y no la refresca aunque la lista se recargue (r1 #10).
  // Las dos versiones se fijan al abrir la confirmación: una lectura que llegue mientras está abierta no las cambia (Codex r19 #1).
  const [versionDeRestablecer, setVersionDeRestablecer] = useState<{ version?: string; versionApariencia?: string }>({})
  const [pendiente, setPendiente] = useState<PeticionPendiente | null>(null)
  // «Recargar» en curso: mientras la lectura nueva no llega, el editor no se toca (lo que se cambiara se perdería al llegar).
  const [recargando, setRecargando] = useState(false)
  // 409 (otra persona cambió el puesto, o ya se guardó con la versión nueva): el texto del servidor con «Recargar».
  const [conflicto, setConflicto] = useState<string | null>(null)
  // 4d-1: el 409 dice que ESTA página es de antes; «Recargar» carga el panel nuevo en vez de releer el puesto.
  const [panelViejo, setPanelViejo] = useState(false)
  // Una escritura sin respuesta: no se sabe si quedó. El aviso y el diálogo de salir lo dicen así (Codex r11 #3).
  const [enDuda, setEnDuda] = useState(false)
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

  const roleLabel = aparienciaAlAbrir?.displayName ?? getRoleDisplayName(role)

  // All permissions flat list
  const allPermissions = useMemo(() => Object.values(PERMISSION_CATEGORIES).flatMap(cat => cat.permissions), [])

  const fijas = useMemo(() => casillasFijas(role), [role])
  const selectedPermissionsSet = useMemo(() => new Set([...modifiedPermissions, ...fijas]), [modifiedPermissions, fijas])

  /**
   * Lo que el rol tendría de fábrica. Es la base contra
   * la que se calcula qué quitó el admin — no el catálogo completo. Mandar como "excluido"
   * algo que el rol nunca tuvo bloquearía un permiso que quizá le demos por default mañana,
   * o sea que reintroduciría el congelamiento que este diseño existe para evitar.
   */
  const defaultEfectivos = useMemo(
    // Abiertos igual que llegan los del rol (`expandWildcards` del SERVIDOR): si no, desmarcar un permiso de un rol con
    // comodín mandaba a negar el comodín entero, que el SERVIDOR no aplica.
    () => expandirComodines(DEFAULT_PERMISSIONS[role] || [], allPermissions),
    [role, allPermissions],
  )

  // Fetch role permissions
  const rolePermissionsQuery = useQuery({
    queryKey: ['rolePermissions', venueId],
    // Con límite: una lectura colgada no deja el editor esperando para siempre; falla y sale «Reintentar» (Codex r15 #5).
    // 30 s en total, reintentos incluidos (Codex r17 #7).
    queryFn: leerConPlazoTotal(config => rolePermissionService.getAllRolePermissions(venueId, config)),
    enabled: !!venueId && open,
    retry: false,
  })

  // Las dependencias del editor vienen del SERVIDOR (`dependenciasDelEditor`).
  const jerarquiaQuery = useQuery({
    queryKey: ['roleHierarchyInfo'],
    queryFn: leerConPlazoTotal(config => rolePermissionService.getRoleHierarchyInfo(config)),
    enabled: open,
    retry: false,
  })
  const dependenciasDelGet = jerarquiaQuery.data?.data?.dependenciasDelEditor
  // Las del borrador, como la versión: si el SERVIDOR publica otras con el editor abierto, lo que se ve y lo que se manda
  // salen de las mismas, y el SERVIDOR contesta su 409 con «Recargar» (Codex r8 #7).
  const [dependenciasAlAbrir, setDependenciasAlAbrir] = useState<typeof dependenciasDelGet>(undefined)
  const dependencias = hasChanges ? (dependenciasAlAbrir ?? dependenciasDelGet) : dependenciasDelGet

  const currentRolePermission = rolePermissionsQuery.data?.data.find(rp => rp.role === role)
  const aparatosQueEnsenanElContacto = rolePermissionsQuery.data?.aparatosQueEnsenanElContacto
  // Sin `admiteCambios`, sin `version` o sin dependencias (SERVIDOR viejo): el editor se comporta como hoy y manda `permissions`.
  const modoNuevoDelGet =
    currentRolePermission?.admiteCambios === true && currentRolePermission.version !== undefined && !!dependenciasDelGet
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
  // Sin borrador manda la lectura; con borrador, el formato con que se empezó a editar (Codex f3 r1 #3).
  const modoNuevo = hasChanges ? modoAlAbrir : modoNuevoDelGet
  // Tras el corte SUPERADMIN no se edita por casillas (el SERVIDOR lo dice con `admiteCambios: false` mientras los demás
  // puestos ya lo admiten). Antes del corte ningún puesto lo admite y SUPERADMIN se edita como siempre.
  const corteHecho = rolePermissionsQuery.data?.data.some(rp => rp.admiteCambios === true) ?? false
  const noEditableDelGet = role === StaffRole.SUPERADMIN && corteHecho && currentRolePermission?.admiteCambios !== true
  const avisoNoEditable = noEditable ?? (noEditableDelGet ? t('rolePermissions.dependencias.puestoNoEditable') : null)
  const soloLectura = avisoNoEditable !== null

  // Una lectura con otra versión (de las casillas o de la Apariencia) que la del borrador: otra persona (u otra pestaña) guardó.
  // Con borrador no se toma: se enseña «Recargar» y la puerta de escritura se niega (puerta única, D12).
  const versionDelGet = currentRolePermission?.version
  const versionAparienciaDelGet = currentRolePermission?.versionApariencia
  const desfasado =
    (modoNuevo && versionAlAbrir !== undefined && versionDelGet !== undefined && versionDelGet !== versionAlAbrir) ||
    (versionAparienciaAlAbrir !== undefined &&
      versionAparienciaDelGet !== undefined &&
      versionAparienciaDelGet !== versionAparienciaAlAbrir)
  const sucio = hasChanges || hasConfigChanges
  // Una vez enseñado, «Recargar» se queda hasta tocarlo: deshacer el único cambio no lo quita ni toma solo la lectura de otra persona
  // (Codex r18 #5).
  // Se recuerda QUÉ lectura lo causó, no un sí/no: al adoptar esa lectura («Recargar») se apaga solo, sin depender del orden en que
  // React corre este efecto y la continuación de «Recargar» (visto en el navegador: con un sí/no el aviso volvía tras recargar).
  const [desfaseVistoDe, setDesfaseVistoDe] = useState<string | null>(null)
  const llaveDelGet = `${modoNuevo ? versionDelGet : ''}|${versionAparienciaDelGet ?? ''}`
  const llaveDelBorrador = `${modoNuevo ? versionAlAbrir : ''}|${versionAparienciaAlAbrir ?? ''}`
  const desfaseAhora = desfasado && sucio
  useEffect(() => {
    if (desfaseAhora) setDesfaseVistoDe(llaveDelGet)
  }, [desfaseAhora, llaveDelGet])
  const desfaseVisto = desfaseVistoDe !== null && desfaseVistoDe !== llaveDelBorrador
  const avisoRecargar = conflicto ?? (desfaseAhora || desfaseVisto ? t('rolePermissions.dependencias.recargaLaPagina') : null)
  // Casillas y Apariencia en UNA petición (rumbo C): con el SERVIDOR que edita por cambios y manda la versión de la Apariencia.
  // Si no (SERVIDOR viejo, antes del corte, o SUPERADMIN en sólo lectura), la Apariencia va sola por su ruta de siempre.
  const guardadoUnico = modoNuevo && !soloLectura && versionAparienciaAlAbrir !== undefined
  // Por la ruta vieja el color guardado no se puede quitar (sólo acepta un color): ahí «Color por defecto» se apaga (Codex r13 #1).
  const colorSinQuitar = !guardadoUnico && !!aparienciaAlAbrir?.color

  // Toma una lectura como base del borrador: lo que se pinta, su versión, si está personalizado y sus dependencias.
  const adoptar = useCallback(
    (rp: RolePermission, deps: typeof dependenciasDelGet) => {
      const modo = rp.admiteCambios === true && rp.version !== undefined && !!deps
      setPendiente(null)
      setModoAlAbrir(modo)
      setDependenciasAlAbrir(deps)
      setRestableceAlAbrir(rp.puedeRestablecer ?? rp.isCustom)
      setVersionAlAbrir(rp.version)
      // La Apariencia, de la MISMA lectura (rumbo C).
      setAparienciaAlAbrir(rp.apariencia)
      setVersionAparienciaAlAbrir(rp.versionApariencia)
      if (rp.apariencia) {
        setRoleDisplayName(rp.apariencia.displayName)
        setRoleDescription(rp.apariencia.description ?? '')
        setRoleColor(rp.apariencia.color)
        setRoleShowAsSeller(rp.apariencia.showAsSeller)
      }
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

  // Al abrir se empieza de cero (va ANTES de tomar la lectura: en el mismo turno, lo limpio y luego lo leído).
  useEffect(() => {
    if (open) {
      setHasChanges(false)
      setAparienciaAlAbrir(undefined)
      setVersionAparienciaAlAbrir(undefined)
      setNoEditable(null)
      setEnDuda(false)
      setDesfaseVistoDe(null)
      setSearchTerm('')
      setExpandedCategories(new Set())
      setAppearanceOpen(false)
    }
  }, [open, role])

  // La lectura se toma al abrir y cada vez que llega una nueva SIN borrador (ni de casillas ni de Apariencia).
  const tomarLectura = open && permisosListos && currentRolePermission !== undefined && !sucio && !desfaseVisto
  useEffect(() => {
    if (tomarLectura && currentRolePermission) adoptar(currentRolePermission, dependenciasDelGet)
  }, [tomarLectura, currentRolePermission, dependenciasDelGet, adoptar])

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
  const { superCategorias: allSuperCategories, casillasVisibles: visibles, listas: casillasListas } = useCategoriasVisibles(venueId)
  const deNivel = useMemo(() => casillasDeNivel(visibles, role), [visibles, role])

  const filteredAllCategories = useMemo(
    () => filterPermissionsBySearch(allSuperCategories, debouncedSearchTerm, t),
    [allSuperCategories, debouncedSearchTerm, t],
  )

  useEffect(() => {
    setSelectedCategoryKey(actual => categoriaTrasBuscar(filteredAllCategories, actual, debouncedSearchTerm))
  }, [filteredAllCategories, debouncedSearchTerm])

  // Default permissions for this role
  const defaultPermissions = useMemo(() => DEFAULT_PERMISSIONS[role] || [], [role])
  // hz:e255fb63:D1: mesero, cajera y cocina de antes los conservan, pero la fábrica ya no los trae: «Revertir» los apaga y lo dice.
  const pierdeAlRevertir = ['panel:access', 'customers:view-contact'].filter(
    p => currentRolePermission?.permisosAbiertos?.includes(p) && !defaultEfectivos.includes(p),
  )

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
      pedir: (ancla, tocadas, prender) => {
        const permisos = tocadas.filter(p => !fijas.has(p))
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
      fijas,
      aparatosQueEnsenanElContacto,
    }
  }, [
    modoNuevo,
    dependencias,
    selectedPermissionsSet,
    pendiente,
    aplicar,
    isOwnRole,
    toast,
    t,
    todosPrendido,
    fijas,
    aparatosQueEnsenanElContacto,
  ])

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

  // Refresca los nombres de los puestos (la consulta de «Equipo» y del filtro de la tabla), también si nadie la está mirando: así
  // una lectura vieja que siguiera en vuelo se cancela y no queda como fresca (Codex r18 #9).
  const refrescarNombres = useCallback(
    () =>
      // Una primera lectura todavía sin datos no se cancela con el refresco: TanStack la reutilizaría y su nombre viejo quedaría como
      // fresco. Se cancela antes, y la nueva sale aunque nadie la mire (Codex r19 #5).
      void queryClient
        .cancelQueries({ queryKey: roleConfigQueryKey(venueId) })
        .then(() => queryClient.invalidateQueries({ queryKey: roleConfigQueryKey(venueId), refetchType: 'all' })),
    [queryClient, venueId],
  )

  /** 409 → aviso con «Recargar»; 400 PERMISO_NECESARIO → aviso con «Apagar las dos». Lo demás, el aviso de siempre. */
  const avisoDelServidor = useCallback(
    (error: any, cambios?: CambiosDelPuesto) => {
      const data = error?.response?.data
      // Sin respuesta (red caída o tiempo agotado) no se sabe si el SERVIDOR lo aplicó: se dice así y se pide «Recargar». Repetir
      // con la misma versión daría 409 si sí quedó (Codex r10 #6).
      if (sinDesenlace(error)) {
        setConflicto(t('rolePermissions.dependencias.sinConfirmar'))
        setEnDuda(true)
        // Pudo quedar el nombre nuevo: «Equipo» y la tabla vuelven a preguntar aunque el dueño salga sin «Recargar» (Codex r18 #9).
        refrescarNombres()
        return true
      }
      if (error?.response?.status === 409) {
        setConflicto(motivoDelError(error, t('rolePermissions.dependencias.recargaLaPagina')))
        if (esPanelDesactualizado(error)) setPanelViejo(true)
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
    },
    [t, refrescarNombres],
  )

  // «Recargar»: el aviso y el borrador se sueltan hasta que las DOS lecturas nuevas llegaron; si no, el editor se
  // reabriría con la lectura vieja (y su versión) y volvería a chocar con el 409 (D12). La lectura nueva se toma aunque haya
  // Apariencia sin guardar, que se queda como está (sus campos se llenan uno por uno).
  const recargar = useCallback(async () => {
    // Sin conexión la lectura ni arranca (se pausa): se dice al momento, no tras el plazo (Codex r19 #4).
    if (!onlineManager.isOnline()) {
      toast({ title: tCommon('error'), description: t('rolePermissions.dependencias.recargaFallo'), variant: 'destructive' })
      return
    }
    setRecargando(true)
    // Sin red la consulta se pausa y una lectura colgada no termina nunca: pasado el plazo de la lectura (30 s, reintentos
    // incluidos) se suelta con su aviso y «Recargar» vuelve a servir (Codex r11 #4; antes 20 s, que cortaba una lectura que todavía
    // podía llegar, r18 #8). Si la lectura llega después, con borrador no se toma sola.
    let limite: ReturnType<typeof setTimeout> | undefined
    const lecturas = await Promise.race([
      Promise.allSettled([rolePermissionsQuery.refetch(), jerarquiaQuery.refetch()]),
      new Promise<null>(r => (limite = setTimeout(() => r(null), 31_000))),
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
    setDesfaseVistoDe(null)
    // Los nombres que usan «Equipo» y la tabla: también cuando se perdió la respuesta y nadie los refrescó (Codex r18 #9).
    refrescarNombres()
    const rp = lp.value.data?.data.find(r => r.role === role)
    if (rp) adoptar(rp, lj.value.data?.data?.dependenciasDelEditor)
  }, [rolePermissionsQuery, jerarquiaQuery, toast, tCommon, t, role, adoptar, refrescarNombres])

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

  // 🔴 La ÚNICA puerta de escritura del editor (D12, rumbo del founder del 7-dic tras Codex r9): «Guardar Cambios», «Apagar
  // las dos» y «Revertir a Predeterminados» pasan por aquí, y la Apariencia sólo se escribe desde aquí. Se niega si ya hay
  // una escritura en curso (también en el mismo instante: doble clic, o «Guardar» y «Revertir» juntos) o si el borrador quedó
  // atrás de una lectura nueva («Recargar»). Rumbo C (founder, 7-dic): casillas y Apariencia van en UNA petición, cada una con la
  // versión que se leyó; el SERVIDOR las guarda juntas o ninguna. Un solo desenlace: guardado (se cierra), rechazado (aviso) o en
  // duda («No pudimos confirmar si se guardó: toca Recargar»).
  const escribiendo = useRef(false)
  const [guardando, setGuardando] = useState(false)
  type Escritura =
    | { tipo: 'guardar'; apagado?: { siguientes: string[]; cambios: CambiosDelPuesto } }
    | { tipo: 'revertir'; version: string | undefined; versionApariencia: string | undefined }
  const escribir = useCallback(
    async (accion: Escritura) => {
      if (escribiendo.current) return
      // También la Apariencia sola espera al editor cargado: la puerta es la misma para todo (Codex r10 #1).
      if (!permisosListos || lecturaEnPausa) return
      if (avisoRecargar) {
        setConflicto(avisoRecargar)
        return
      }
      escribiendo.current = true
      setGuardando(true)
      try {
        if (accion.tipo === 'revertir') {
          try {
            await rolePermissionService.deleteRolePermissions(
              venueId,
              role,
              accion.version,
              guardadoUnico ? accion.versionApariencia : undefined,
            )
          } catch (error: any) {
            if (!avisoDelServidor(error)) {
              toast({
                title: tCommon('error'),
                description: motivoDelError(error, t('rolePermissions.revertError')),
                variant: 'destructive',
              })
            }
            return
          }
          queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
          toast({ title: t('rolePermissions.revertSuccess'), description: t('rolePermissions.revertSuccessDesc', { role: roleLabel }) })
          // Lo que no se había guardado se descarta (el diálogo lo dijo): el editor se cierra y nunca enseña la lista de antes
          // como si fuera la de ahora (Codex r9 #5).
          setHasChanges(false)
          onClose()
          return
        }

        setConflicto(null)
        setPermisoNecesario(null)
        // Lo que se manda de las casillas: SÓLO las que el dueño tocó, más «Todos los permisos» si lo movió (nunca todas las
        // visibles, r1 #9).
        let cambios: CambiosDelPuesto | null = null
        if (accion.apagado) {
          cambios = accion.apagado.cambios
        } else if (hasChanges && modoNuevo && dependencias && !soloLectura) {
          cambios =
            accionTodos === 'prender'
              ? { marcar: [], desmarcar: [], accesoTotal: true }
              : {
                  ...cambiosDelRol(inicial, modifiedPermissions, dependencias),
                  ...(accionTodos === 'apagar' ? { accesoTotal: false } : {}),
                }
        }
        const hayCambios = !!cambios && (cambios.marcar.length > 0 || cambios.desmarcar.length > 0 || cambios.accesoTotal !== undefined)
        const listo = () => {
          setHasChanges(false)
          queryClient.invalidateQueries({ queryKey: ['rolePermissions', venueId] })
          refrescarNombres()
          // Aquí y no en cada casilla: por aquí pasa toda manera de apagarlo (casilla, categoría, arrastre desde el buscador, nivel).
          const siguen = cambios?.desmarcar.includes('customers:view-contact') ? aparatosQueEnsenanElContacto : 0
          toast({
            title: t('rolePermissions.updateSuccess'),
            description: [
              t('rolePermissions.updateSuccessDesc', { role: roleLabel }),
              siguen ? t('rolePermissions.dependencias.aparatosSiguen', { count: siguen }) : '',
            ]
              .filter(Boolean)
              .join(' '),
          })
          onClose()
        }

        if (guardadoUnico) {
          if (!hayCambios && !hasConfigChanges) {
            setHasChanges(false)
            onClose()
            return
          }
          try {
            await rolePermissionService.guardarCambios(
              venueId,
              role,
              cambios ?? { marcar: [], desmarcar: [] },
              versionAlAbrir ?? '',
              // La versión de la Apariencia viaja SIEMPRE: también sin Apariencia que guardar, un cambio ajeno del nombre da 409
              // y «Recargar» (Codex r18 #1).
              { ...(hasConfigChanges ? { apariencia: aparienciaPedida } : {}), versionApariencia: versionAparienciaAlAbrir ?? '' },
            )
          } catch (error: any) {
            if (!avisoDelServidor(error, cambios ?? undefined)) {
              toast({
                title: tCommon('error'),
                description: motivoDelError(error, t('rolePermissions.updateError')),
                variant: 'destructive',
              })
            }
            return
          }
          listo()
          return
        }

        // Camino viejo (SERVIDOR sin el guardado único, antes del corte, o SUPERADMIN en sólo lectura): la Apariencia va sola por
        // su ruta y después los permisos, como antes de D12. Su color no se puede quitar (esa ruta sólo acepta un color).
        if (hasConfigChanges && aparienciaAlAbrir) {
          const configUpdate: RoleConfigInput = {
            role,
            displayName: aparienciaPedida.displayName ?? aparienciaAlAbrir.displayName,
            isActive: true,
          }
          if (aparienciaPedida.description !== undefined) configUpdate.description = aparienciaPedida.description
          if (aparienciaPedida.color) configUpdate.color = aparienciaPedida.color
          if (aparienciaPedida.showAsSeller !== undefined) configUpdate.showAsSeller = aparienciaPedida.showAsSeller
          try {
            await updateConfigsAsync([configUpdate])
          } catch (error: any) {
            // Sin respuesta: el mismo aviso fijo con «Recargar» que el guardado único, y la puerta cerrada hasta recargar; otro
            // «Guardar» escribiría encima con el nombre de antes (Codex r18 #6).
            if (sinDesenlace(error)) {
              avisoDelServidor(error)
              return
            }
            toast({
              title: tCommon('error'),
              description: sinDesenlace(error)
                ? t('rolePermissions.dependencias.sinConfirmar')
                : t('rolePermissions.dependencias.aparienciaNoSeGuardo', {
                    motivo: error?.response?.data?.message || t('roleDisplayNames.saveError', 'Failed to save role config.'),
                  }),
              variant: 'destructive',
            })
            return
          }
        }
        const aparienciaSiQuedo = () => {
          if (hasConfigChanges) toast({ title: t('rolePermissions.dependencias.aparienciaSiQuedo', { role: roleLabel }) })
        }
        if (!soloLectura && modoNuevo && cambios && hayCambios) {
          try {
            await rolePermissionService.guardarCambios(venueId, role, cambios, versionAlAbrir ?? '')
          } catch (error: any) {
            if (!avisoDelServidor(error, cambios)) {
              toast({
                title: tCommon('error'),
                description: motivoDelError(error, t('rolePermissions.updateError')),
                variant: 'destructive',
              })
            }
            aparienciaSiQuedo()
            return
          }
        } else if (!soloLectura && !modoNuevo && hasChanges) {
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
              toast({
                title: tCommon('error'),
                description: motivoDelError(error, t('rolePermissions.updateError')),
                variant: 'destructive',
              })
            }
            aparienciaSiQuedo()
            return
          }
        }
        listo()
      } finally {
        escribiendo.current = false
        setGuardando(false)
      }
    },
    [
      hasChanges,
      permisosListos,
      lecturaEnPausa,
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
      guardadoUnico,
      aparienciaPedida,
      aparienciaAlAbrir,
      versionAparienciaAlAbrir,
      updateConfigsAsync,
      refrescarNombres,
      aparatosQueEnsenanElContacto,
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
    if (hasChanges || hasConfigChanges || enDuda) {
      setShowUnsavedDialog(true)
      return
    }
    onClose()
  }, [guardando, hasChanges, hasConfigChanges, enDuda, onClose])

  const confirmDiscard = useCallback(() => {
    setShowUnsavedDialog(false)
    setHasChanges(false)
    onClose()
  }, [onClose])

  // Con «Todos los permisos» prendido las casillas quedan marcadas y en gris: para quitar una, primero se apaga.
  const casillasBloqueadas = ocupado || soloLectura || (modoNuevo && todosPrendido)

  // Niveles (Básico · Ampliado · Completo), D12: un atajo que marca una lista; el guardado es el de siempre.
  const nivelActual = useMemo(
    () => (modoNuevo && todosPrendido ? ({ nivel: 'todos' } as const) : nivelDeLaLista(modifiedPermissions, deNivel)),
    [modifiedPermissions, deNivel, modoNuevo, todosPrendido],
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
    aparatos: number
    yaTiene: boolean
  } | null>(null)
  const notaVisible = nota && nota.despues === modifiedPermissions ? nota : null
  const elegirNivel = useCallback(
    (nivel: NivelDePermisos) => {
      if (!dependencias || todosPrendido || ocupado) return
      const r = aplicarNivel(nivel, {
        visibles: deNivel,
        dependencias,
        puestoDeQuienEdita: staffInfo?.role ?? '',
        actuales: modifiedPermissions,
      })
      const sinCambios = r.cambios.marcar.length === 0 && r.cambios.desmarcar.length === 0
      const yaTiene = sinCambios && nivelDeLaLista(modifiedPermissions, deNivel).nivel === nivel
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
        aparatos: r.cambios.desmarcar.includes('customers:view-contact') ? (aparatosQueEnsenanElContacto ?? 0) : 0,
        yaTiene,
      })
    },
    [dependencias, deNivel, staffInfo?.role, modifiedPermissions, todosPrendido, ocupado, aparatosQueEnsenanElContacto],
  )
  // Header actions
  const headerActions = (
    <div className="flex items-center gap-2">
      {/* Sale de la lectura con que se armó el borrador (Codex r9 #7) y sólo con el editor ya cargado (r9 #4). */}
      {permisosListos && !lecturaEnPausa && restableceAlAbrir && !soloLectura && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // La versión con que se armó el borrador (como «Guardar»): si otra pestaña guardó, 409 y «Recargar» (Codex r7 #3).
            setVersionDeRestablecer({
              version: modoNuevo ? versionAlAbrir : currentRolePermission?.version,
              versionApariencia: versionAparienciaAlAbrir,
            })
            setShowRevertDialog(true)
          }}
          disabled={ocupado || avisoRecargar !== null}
          className="text-destructive hover:text-destructive"
        >
          <RotateCcw className="h-4 w-4 sm:mr-1.5" />
          {/* En un celular sólo el ícono: con el texto, «Guardar Cambios» salía cortado (hz:99e19f75:D10). */}
          <span className="max-sm:sr-only">{t('rolePermissions.revertToDefaults')}</span>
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
          lecturaEnPausa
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
      <FullScreenModal
        open={open}
        onClose={handleClose}
        closeDisabled={guardando}
        title={aparienciaLista || aparienciaSinPermiso ? roleLabel : `${roleLabel} …`}
        actions={headerActions}
      >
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
              <Button size="sm" variant="outline" onClick={() => (panelViejo ? recargarElPanel() : void recargar())} className="shrink-0">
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
                  disabled={casillasBloqueadas || avisoRecargar !== null || lecturaEnPausa || !permisosListos}
                  className="shrink-0"
                >
                  {t('rolePermissions.dependencias.apagarLasDos')}
                </Button>
              )}
            </Alert>
          )}

          {/* Role Appearance (display name, description, color) */}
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
                      {aparienciaSinPermiso
                        ? t('rolePermissions.dependencias.aparienciaSinPermiso')
                        : t('roleDisplayNames.appearanceDesc', 'Nombre, descripción y color del badge')}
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
                    {aparienciaLista ? roleDisplayName || DEFAULT_ROLE_DISPLAY_NAMES[role] : aparienciaSinPermiso ? roleLabel : '…'}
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
                      disabled={colorSinQuitar}
                      onClick={() => {
                        setRoleColor(null)
                      }}
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                        roleColor === null ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:border-muted-foreground'
                      }`}
                      title={
                        colorSinQuitar
                          ? t('rolePermissions.dependencias.colorNoSeQuita')
                          : t('roleDisplayNames.defaultColor', 'Color por defecto')
                      }
                      aria-label={
                        colorSinQuitar
                          ? t('rolePermissions.dependencias.colorNoSeQuita')
                          : t('roleDisplayNames.defaultColor', 'Color por defecto')
                      }
                    >
                      <X className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    {ROLE_COLORS.map(color => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => {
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
                  <Switch
                    id="role-show-as-seller"
                    checked={roleShowAsSeller}
                    onCheckedChange={v => {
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
          {!(permisosListos && casillasListas) && !rolePermissionsQuery.isError && !jerarquiaQuery.isError && (
            <Skeleton className="h-96 w-full rounded-xl" />
          )}
          {permisosListos && casillasListas && (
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
        message={enDuda ? t('rolePermissions.dependencias.salirEnDuda') : t('rolePermissions.unsavedChangesMessage')}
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
          pierdeAlRevertir.length > 0
            ? t('rolePermissions.dependencias.revertirQuita', {
                permisos: pierdeAlRevertir.map(p => formatPermissionLabel(p, t)).join(' · '),
              })
            : '',
          pierdeAlRevertir.includes('customers:view-contact') && aparatosQueEnsenanElContacto
            ? t('rolePermissions.dependencias.aparatosSiguen', { count: aparatosQueEnsenanElContacto })
            : '',
          sucio ? t('rolePermissions.dependencias.revertirDescarta') : '',
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel={t('rolePermissions.revertToDefaults')}
        cancelLabel={t('rolePermissions.cancel')}
        onConfirm={() => {
          setShowRevertDialog(false)
          void escribir({
            tipo: 'revertir',
            version: versionDeRestablecer.version,
            versionApariencia: versionDeRestablecer.versionApariencia,
          })
        }}
        isLoading={guardando}
        variant="destructive"
      />
    </>
  )
}

export default PermissionEditorModal
