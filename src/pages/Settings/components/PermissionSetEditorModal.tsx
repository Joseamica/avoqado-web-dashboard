import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, Settings2, FolderOpen, Loader2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'

import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { esConjuntoDesactualizado, esPanelDesactualizado, recargarElPanel, motivoDelRechazo } from '@/lib/permissions/editorDePermisos'
import { Input } from '@/components/ui/input'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/roleHierarchy'
import { DEFAULT_PERMISSIONS } from '@/lib/permissions/defaultPermissions'
import { sinCasillasSinUso } from '@/lib/permissions/casillasSinUso'
import { concedidosPorComodin, sinHistorialDelEquipo } from '@/lib/permissions/comodines'
import {
  DASHBOARD_SUPER_CATEGORIES,
  TPV_SUPER_CATEGORIES,
  filterCategoriesByModules,
  categoriaTrasBuscar,
  filterPermissionsBySearch,
} from '@/lib/permissions/permissionGroups'
import { useAuth } from '@/context/AuthContext'
import { StaffRole } from '@/types'
import permissionSetService, { type PermissionSet } from '@/services/permissionSet.service'
import rolePermissionService from '@/services/rolePermission.service'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { loQueNecesita, losQueLoNecesitan } from '@/lib/permissions/cambiosDelRol'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'

import PermissionSearch from './PermissionSearch'
import PermissionCategoryNav from './PermissionCategoryNav'
import PermissionDetailPanel from './PermissionDetailPanel'
import PermissionSuperCategory from './PermissionSuperCategory'
import { DependenciasDelEditorContext, type EditorDeDependencias, type PeticionPendiente } from './DependenciasDelEditor'

type EditorStep = 'preset' | 'customize'

// Permission level presets based on role defaults
const PERMISSION_PRESETS = [
  {
    id: 'standard' as const,
    role: StaffRole.CASHIER,
  },
  {
    id: 'enhanced' as const,
    role: StaffRole.MANAGER,
  },
  {
    id: 'complete' as const,
    role: StaffRole.ADMIN,
  },
]

interface PermissionSetEditorModalProps {
  open: boolean
  onClose: () => void
  permissionSet: PermissionSet | null
  venueId: string
}

/**
 * La lista con la que abre un nivel: su fábrica con lo que necesita para funcionar YA marcado («Inicio» con «Analítica»), la misma
 * que `plantillaDelNivel` del SERVIDOR. Un conjunto es lista exacta (hz:58b9ff48:D2): concede sólo lo marcado, así que nada se le
 * suma después sin verse.
 */
const plantillaDelNivel = (rol: StaffRole): string[] => [...(DEFAULT_PERMISSIONS[rol] || [])]

/** Sólo los tres niveles de fábrica que el SERVIDOR acepta como punto de partida (hz:1c2e2347:D3). */
const nivelDePartida = (rol?: string) => (rol === 'CASHIER' || rol === 'MANAGER' || rol === 'ADMIN' ? rol : undefined)

export default function PermissionSetEditorModal({ open, onClose, permissionSet, venueId }: PermissionSetEditorModalProps) {
  const { t } = useTranslation('settings')
  const queryClient = useQueryClient()
  const { toast } = useToast()
  // 4d-1 (hz:a3cf9914:D28): el SERVIDOR dice que esta página es de antes de que las casillas cambiaran de significado, o que otra
  // persona cambió el conjunto mientras estaba abierto. No se escribió nada; su texto y «Recargar», que carga lo de hoy.
  const [panelViejo, setPanelViejo] = useState<string | null>(null)
  const avisoDePanelViejo = (error: any) => {
    if (!esPanelDesactualizado(error) && !esConjuntoDesactualizado(error)) return false
    setPanelViejo(error?.response?.data?.message || t('rolePermissions.dependencias.recargaLaPagina'))
    return true
  }
  const { checkModuleAccess } = useAuth()

  // Las categorías que esta tienda puede ver (las de un módulo sólo si lo tiene). Esconder no toca
  // `selectedPermissions`: lo que el conjunto ya tiene se guarda igual.
  const visibleSuperCategories = useMemo(
    () => ({
      dashboard: filterCategoriesByModules(DASHBOARD_SUPER_CATEGORIES, checkModuleAccess),
      tpv: filterCategoriesByModules(TPV_SUPER_CATEGORIES, checkModuleAccess),
    }),
    [checkModuleAccess],
  )

  const isEditing = !!permissionSet

  // Step state
  const [step, setStep] = useState<EditorStep>('preset')
  const [selectedPreset, setSelectedPreset] = useState<string>('standard')

  // Form state
  const [name, setName] = useState('')
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([])

  // UI state for customize step
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearchTerm = useDebounce(searchTerm, 300)
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string | null>(null)
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set())

  // La lista con la que se abrió: el SERVIDOR la compara para saber si quien guarda la tocó (hz:4f44541a:D3, Codex r4 #1).
  const listaAlAbrir = useRef<string[]>([])
  // hz:7930a176:D1: el doble clic llega antes de que isPending apague el botón; este candado corta el segundo envío.
  const enVuelo = useRef(false)
  // hz:1c2e2347:D3: la casilla que espera «También se activará…» (ver `editorDeDependencias`).
  const [pendiente, setPendiente] = useState<PeticionPendiente | null>(null)

  // Load existing data when editing, or reset for creation
  useEffect(() => {
    if (open) {
      if (permissionSet) {
        // Editing: go straight to customize step
        setName(permissionSet.name)
        setSelectedPermissions([...permissionSet.permissions])
        listaAlAbrir.current = [...permissionSet.permissions]
        setStep('customize')
      } else {
        // Creating: start at preset step with standard preset loaded
        setName('')
        setSelectedPreset('standard')
        setSelectedPermissions(plantillaDelNivel(StaffRole.CASHIER))
        listaAlAbrir.current = plantillaDelNivel(StaffRole.CASHIER)
        setStep('preset')
      }
      setSearchTerm('')
      setExpandedCategories(new Set())
      setPendiente(null)
      // Auto-select first category for customize step
      const allSuperCats = [...visibleSuperCategories.dashboard, ...visibleSuperCategories.tpv]
      if (allSuperCats.length > 0 && allSuperCats[0].categoryKeys.length > 0) {
        setSelectedCategoryKey(allSuperCats[0].categoryKeys[0])
      } else {
        setSelectedCategoryKey(null)
      }
    }
    // Sin `visibleSuperCategories` a propósito: este efecto reinicia el conjunto, y la sesión puede
    // refrescar los módulos de la tienda a media edición (borraría lo que el admin lleva marcado).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, permissionSet])

  // Lo que un comodín del conjunto ya concede (p. ej. `orders:*` del preset completo) se ve marcado y bloqueado con «incluido
  // en…», como en el editor de roles: apagarlo sin quitar el comodín no tendría efecto, y abrir el comodín concedería otros
  // permisos por sus dependencias.
  const catalogo = useMemo(() => Object.values(PERMISSION_CATEGORIES).flatMap(cat => cat.permissions), [])
  const concedidos = useMemo(() => concedidosPorComodin(selectedPermissions, catalogo), [selectedPermissions, catalogo])
  const selectedPermissionsSet = useMemo(() => new Set([...selectedPermissions, ...concedidos.keys()]), [selectedPermissions, concedidos])

  // Filter super categories by search
  const filteredAllCategories = useMemo(
    () => [
      ...filterPermissionsBySearch(visibleSuperCategories.dashboard, debouncedSearchTerm, t),
      ...filterPermissionsBySearch(visibleSuperCategories.tpv, debouncedSearchTerm, t),
    ],
    [visibleSuperCategories, debouncedSearchTerm, t],
  )

  useEffect(() => {
    setSelectedCategoryKey(actual => categoriaTrasBuscar(filteredAllCategories, actual, debouncedSearchTerm))
  }, [filteredAllCategories, debouncedSearchTerm])

  const handlePermissionChange = useCallback(
    (permission: string, enabled: boolean) => {
      // Lo que concede un comodín no se toca: ni su casilla ni las acciones en bloque («Deseleccionar todo»).
      if (concedidos.has(permission)) return
      setSelectedPermissions(prev => (enabled ? [...prev, permission] : prev.filter(p => p !== permission)))
    },
    [concedidos],
  )

  // hz:1c2e2347:D3: las casillas que se necesitan se prenden y se apagan juntas, como en el editor de puestos: «También se activará
  // X», pegado a la casilla, con sus dos botones. El mapa es el del SERVIDOR; sin él no se edita (abajo) y el SERVIDOR contesta
  // «Recarga la página» si el guardado deja una casilla sin lo que necesita.
  const jerarquiaQuery = useQuery({
    // En la sucursal que se edita (Codex r3 #1): en la de la sesión, otra pestaña en otra sucursal daba 403 y el editor no abría.
    queryKey: ['roleHierarchyInfo', venueId],
    // Con plazo, como el editor de puestos: una lectura colgada termina en «Reintentar» y no en «Cargando…» para siempre.
    queryFn: leerConPlazoTotal(config => rolePermissionService.getRoleHierarchyInfo(config, venueId)),
    enabled: open,
    retry: false,
  })
  // Sólo lo que un conjunto puede guardar (las casillas del catálogo): una dependencia que no es casilla (p. ej. «tpv-commands:bulk») no
  // se ofrece ni se pide; el SERVIDOR tampoco la exige (Codex r1 #2 y #6).
  const mapaDelServidor = jerarquiaQuery.data?.data?.dependenciasDelEditor
  const dependencias = useMemo(() => {
    if (!mapaDelServidor) return undefined
    const casillas = new Set<string>(catalogo)
    return Object.fromEntries(Object.entries(mapaDelServidor).map(([p, ds]) => [p, ds.filter(d => casillas.has(d))]))
  }, [mapaDelServidor, catalogo])
  // Sin el mapa no se edita ni se guarda (Codex r1 #5): una casilla marcada sin él no preguntaría por lo que necesita y el SERVIDOR
  // contestaría 409. Mientras se lee (o sin red, en pausa): «Cargando…»; si la lectura falla: el aviso con «Reintentar» (Codex r2 #3).
  const sinMapa = !dependencias
  // La misma lectura que la tabla de atrás. Si falla, sólo falta el aviso.
  const puestosQuery = useQuery({
    queryKey: ['rolePermissions', venueId],
    queryFn: leerConPlazoTotal(config => rolePermissionService.getAllRolePermissions(venueId, config)),
    enabled: open && !!venueId,
    retry: false,
  })
  const aparatosQueEnsenanElContacto = puestosQuery.data?.aparatosQueEnsenanElContacto
  // «Guardar» espera a esa lectura (la pide también la tabla): si no, el aviso de los aparatos callaría por no saber (Codex estreno r3 H1).
  const contandoAparatos = puestosQuery.isLoading
  const aplicar = useCallback(
    (permisos: string[], prender: boolean, extra: string[]) => {
      const todos = new Set([...permisos, ...extra].filter(p => !concedidos.has(p)))
      setSelectedPermissions(prev => (prender ? [...new Set([...prev, ...todos])] : prev.filter(p => !todos.has(p))))
      setPendiente(null)
    },
    [concedidos],
  )
  const editorDeDependencias = useMemo<EditorDeDependencias | null>(() => {
    if (!dependencias) return null
    return {
      faltan: p => loQueNecesita(p, dependencias).filter(d => !selectedPermissionsSet.has(d)),
      pedir: (ancla, permisos, prender) => {
        // Lo que concede un comodín no se toca (su casilla está bloqueada con «incluido en…»).
        const propios = permisos.filter(p => !concedidos.has(p))
        if (propios.length === 0) return
        const extra = prender
          ? [...new Set(propios.flatMap(p => loQueNecesita(p, dependencias)))].filter(
              d => !selectedPermissionsSet.has(d) && !propios.includes(d),
            )
          : losQueLoNecesitan(propios, selectedPermissionsSet, dependencias)
        // Apagar algo que necesita una casilla que da un comodín: habría que quitar el comodín primero.
        const porComodin = prender ? undefined : extra.find(p => concedidos.has(p))
        if (porComodin) {
          toast({
            title: t('rolePermissions.dependencias.noSePuedeQuitar', {
              permiso: formatPermissionLabel(propios[0], t),
              loNecesita: formatPermissionLabel(porComodin, t),
            }),
            variant: 'destructive',
          })
          return
        }
        if (extra.length === 0) aplicar(propios, prender, [])
        else setPendiente({ ancla, permisos: propios, prender, extra })
      },
      pendiente,
      confirmar: () => pendiente && aplicar(pendiente.permisos, pendiente.prender, pendiente.extra),
      cancelar: () => setPendiente(null),
      dependencias,
      aparatosQueEnsenanElContacto,
    }
  }, [dependencias, selectedPermissionsSet, concedidos, pendiente, aplicar, toast, t, aparatosQueEnsenanElContacto])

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

  const toggleCategoryExpansion = useCallback((categoryId: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev)
      if (next.has(categoryId)) next.delete(categoryId)
      else next.add(categoryId)
      return next
    })
  }, [])

  // Select a preset and immediately load its permissions
  const handlePresetSelect = useCallback((presetId: string) => {
    setSelectedPreset(presetId)
    const preset = PERMISSION_PRESETS.find(p => p.id === presetId)
    if (preset) {
      setSelectedPermissions(plantillaDelNivel(preset.role))
      listaAlAbrir.current = plantillaDelNivel(preset.role)
    }
  }, [])

  // Go to customize step (permissions already loaded from preset)
  const handleCustomize = () => {
    setStep('customize')
  }

  // Mutations
  /** Al guardar sin el contacto: en cuántos aparatos se sigue viendo. Si ya venía apagado, no se repite. */
  const avisoDeAparatos = () => {
    const contacto = ['customers:view-contact']
    const loVe = (l: string[]) => l.includes(contacto[0]) || concedidosPorComodin(l, contacto).size > 0
    if (!aparatosQueEnsenanElContacto || loVe(selectedPermissions) || (permissionSet && !loVe(permissionSet.permissions))) return undefined
    return t('rolePermissions.dependencias.aparatosSiguen', { count: aparatosQueEnsenanElContacto })
  }

  const createMutation = useMutation({
    mutationFn: (perms: string[]) =>
      permissionSetService.create(venueId, {
        name: name.trim(),
        permissions: perms,
        withoutTeamSalesHistory: sinHistorialDelEquipo(perms, catalogo),
        // hz:1c2e2347:D3: el nivel de fábrica del que partió; el SERVIDOR pone su lista (lo que ya venía así no bloquea).
        nivel: nivelDePartida(PERMISSION_PRESETS.find(p => p.id === selectedPreset)?.role),
      }),
    onSettled: () => {
      enVuelo.current = false
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['permission-sets', venueId] })
      toast({ title: t('rolePermissions.permissionSets.createSuccess', 'Permission set created'), description: avisoDeAparatos() })
      onClose()
    },
    onError: (error: unknown) => {
      if (avisoDePanelViejo(error)) return
      toast({
        title: t('rolePermissions.permissionSets.createError', 'Failed to create permission set'),
        description: motivoDelRechazo(error, p => formatPermissionLabel(p, t)),
        variant: 'destructive',
      })
    },
  })

  const updateMutation = useMutation({
    mutationFn: () =>
      permissionSetService.update(venueId, permissionSet!.id, {
        name: name.trim(),
        permissions: selectedPermissions,
        withoutTeamSalesHistory: sinHistorialDelEquipo(selectedPermissions, catalogo),
        basePermissions: listaAlAbrir.current,
      }),
    onSettled: () => {
      enVuelo.current = false
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['permission-sets', venueId] })
      toast({ title: t('rolePermissions.permissionSets.updateSuccess', 'Permission set updated'), description: avisoDeAparatos() })
      onClose()
    },
    onError: (error: unknown) => {
      if (avisoDePanelViejo(error)) return
      toast({
        title: t('rolePermissions.permissionSets.updateError', 'Failed to update permission set'),
        description: motivoDelRechazo(error, p => formatPermissionLabel(p, t)),
        variant: 'destructive',
      })
    },
  })

  const canSave = name.trim().length > 0 && sinCasillasSinUso(selectedPermissions).length > 0 && !contandoAparatos

  const handleSave = () => {
    if (!canSave) return
    if (enVuelo.current) return
    enVuelo.current = true

    if (isEditing) {
      updateMutation.mutate()
    } else {
      createMutation.mutate(selectedPermissions)
    }
  }

  const isSaving = createMutation.isPending || updateMutation.isPending

  // Determine title and header actions based on step
  const title =
    step === 'preset'
      ? isEditing
        ? t('rolePermissions.permissionSets.editTitle', 'Edit Permission Set')
        : t('rolePermissions.permissionSets.createTitle', 'Create Permission Set')
      : name.trim() || t('rolePermissions.permissionSets.createTitle', 'Create Permission Set')

  return (
    <FullScreenModal
      open={open}
      onClose={onClose}
      title={title}
      actions={
        <div className="flex items-center gap-2">
          {step === 'preset' && (
            <>
              <Button variant="outline" onClick={handleCustomize} disabled={isSaving} size="sm" className="gap-1.5">
                <Settings2 className="h-4 w-4" />
                {t('rolePermissions.permissionSets.customize', 'Personalizar')}
              </Button>
              <Button onClick={handleSave} disabled={!canSave || isSaving} size="sm" className="gap-1.5">
                <Save className="h-4 w-4" />
                {isSaving
                  ? t('rolePermissions.permissionSets.saving', 'Saving...')
                  : t('rolePermissions.permissionSets.saveBtn', 'Guardar')}
              </Button>
            </>
          )}
          {step === 'customize' && (
            <Button onClick={handleSave} disabled={!canSave || isSaving || sinMapa} size="sm" className="gap-1.5">
              <Save className="h-4 w-4" />
              {isSaving
                ? t('rolePermissions.permissionSets.saving', 'Saving...')
                : t('rolePermissions.permissionSets.saveChanges', 'Guardar Cambios')}
            </Button>
          )}
        </div>
      }
    >
      <NoCerrarMientras guarda={isSaving} />
      {panelViejo && (
        <div className="max-w-2xl mx-auto px-4 pt-4">
          <Alert variant="destructive" className="flex items-center justify-between gap-4">
            <AlertDescription>{panelViejo}</AlertDescription>
            <Button size="sm" variant="outline" onClick={() => recargarElPanel()} className="shrink-0 cursor-pointer">
              {t('rolePermissions.dependencias.recargar')}
            </Button>
          </Alert>
        </div>
      )}

      {/* ========== STEP 1: Preset Selection ========== */}
      {step === 'preset' && (
        <div className="max-w-2xl mx-auto px-4 py-8 space-y-8">
          {/* Name Input */}
          <Input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t('rolePermissions.permissionSets.namePlaceholder', 'Nombre del conjunto de permisos')}
            className="text-base h-12"
            autoFocus
          />

          {/* Permission Level */}
          <div className="space-y-3">
            <h3 className="text-base font-semibold">{t('rolePermissions.permissionSets.levelTitle', 'Nivel de permiso')}</h3>
            <div className="space-y-3">
              {PERMISSION_PRESETS.map(preset => {
                const presetPerms = plantillaDelNivel(preset.role)
                const isSelected = selectedPreset === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetSelect(preset.id)}
                    className={`w-full text-left p-4 rounded-xl border-2 transition-all ${
                      isSelected ? 'border-primary bg-primary/5' : 'border-border hover:border-border/80 hover:bg-accent/5'
                    }`}
                  >
                    <div className="font-medium">{t(`rolePermissions.permissionSets.presets.${preset.id}.title`, preset.id)}</div>
                    <p className="text-sm text-muted-foreground mt-1">
                      {t(`rolePermissions.permissionSets.presets.${preset.id}.description`, '')}
                    </p>
                    <div className="flex items-center gap-1.5 mt-2.5 text-xs text-muted-foreground">
                      <FolderOpen className="h-3.5 w-3.5" />
                      {t(`rolePermissions.permissionSets.presets.${preset.id}.examples`, `${presetPerms.length} permisos`)}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            {t(
              'rolePermissions.permissionSets.presetHint',
              'Personaliza el conjunto de permisos de estos niveles en función de las necesidades de tu negocio.',
            )}
          </p>
        </div>
      )}

      {/* ========== STEP 2: Customize (same UI as role editor) ========== */}
      {step === 'customize' && sinMapa && jerarquiaQuery.isError && (
        <div className="p-6">
          <AvisoDeCarga query={jerarquiaQuery} hayDatos={false} />
        </div>
      )}
      {step === 'customize' && sinMapa && !jerarquiaQuery.isError && (
        <div className="flex h-full items-center justify-center" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('common:loading')} />
        </div>
      )}
      {step === 'customize' && !sinMapa && (
        <DependenciasDelEditorContext.Provider
          // Conjuntos: el interruptor de una categoría «a medias» la completa, como antes (Codex r1 #4); el de puestos la apaga.
          value={editorDeDependencias && { ...editorDeDependencias, ocupado: isSaving, aMediasCompleta: true }}
        >
          <div className="flex flex-col h-full">
            {/* Name + Search */}
            <div className="px-4 pt-4 pb-2 flex flex-col sm:flex-row gap-2">
              <Input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('rolePermissions.permissionSets.namePlaceholder', 'Nombre del conjunto de permisos')}
                className="h-10 sm:w-64"
              />
              <PermissionSearch value={searchTerm} onChange={setSearchTerm} className="flex-1 max-w-lg" />
            </div>

            {/* Two-column layout: Category Nav | Detail Panel */}
            <div className="flex-1 grid gap-5 md:grid-cols-[260px_1fr] px-4 pb-4 min-h-0">
              {/* Left: Category navigation (desktop) */}
              <div className="hidden md:block rounded-xl border border-border overflow-hidden self-start h-[calc(100vh-200px)] sticky top-0">
                <PermissionCategoryNav
                  superCategories={filteredAllCategories}
                  selectedCategoryKey={selectedCategoryKey}
                  onSelectCategory={setSelectedCategoryKey}
                  getCategoryStatus={getCategoryStatus}
                  className="h-full"
                />
              </div>

              {/* Right: Detail panel */}
              <div className="min-w-0 overflow-y-auto">
                {/* Mobile: collapsible list */}
                <div className="md:hidden space-y-3">
                  {filteredAllCategories.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground text-sm">{t('rolePermissions.noResultsFound')}</div>
                  ) : (
                    filteredAllCategories.map(superCat => (
                      <PermissionSuperCategory
                        key={superCat.id}
                        superCategory={superCat}
                        selectedPermissions={selectedPermissionsSet}
                        impliedMap={concedidos}
                        defaultPermissions={[]}
                        onChange={handlePermissionChange}
                        searchTerm={debouncedSearchTerm}
                        isExpanded={expandedCategories.has(superCat.id)}
                        onToggleExpand={() => toggleCategoryExpansion(superCat.id)}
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
                      impliedMap={concedidos}
                      defaultPermissions={[]}
                      onChange={handlePermissionChange}
                      searchTerm={debouncedSearchTerm}
                    />
                  ) : (
                    <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">
                      {t('rolePermissions.permissionSets.selectCategory', 'Selecciona una categoría')}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </DependenciasDelEditorContext.Provider>
      )}
    </FullScreenModal>
  )
}
