import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'
import { StaffRole } from '@/types'

/**
 * Las dependencias a la vista en «Roles y permisos» («Permisos como Square», hz:e255fb63:D3, fase 3). Lo dan el editor de
 * ROLES con un SERVIDOR que acepta `cambios` y el de Conjuntos (hz:1c2e2347:D3) cuando lee el mapa del SERVIDOR; sin él
 * (servidor viejo, mapa sin leer) las casillas funcionan como siempre.
 *
 * Nada se prende ni se apaga sin que el dueño lo vea: tocar una casilla que arrastra otras deja la petición pendiente y
 * enseña, pegado a la casilla, «También se activará X» / «También se apagará Y (la necesita)».
 */
export interface PeticionPendiente {
  /** Dónde se enseña el aviso: el permiso de la casilla, o la clave del «Seleccionar todo» que lo pidió. */
  ancla: string
  permisos: string[]
  prender: boolean
  /** Lo que además se prende (lo que necesita) o se apaga (lo marcado que lo necesita). */
  extra: string[]
}

export interface EditorDeDependencias {
  /** Lo que `permiso` necesita y está apagado (en cadena). */
  faltan: (permiso: string) => string[]
  /** Prende o apaga; si arrastra otros, primero lo pregunta junto a `ancla`. */
  pedir: (ancla: string, permisos: string[], prender: boolean) => void
  pendiente: PeticionPendiente | null
  confirmar: () => void
  cancelar: () => void
  /** Hay un guardado o una lectura en vuelo: la confirmación no se puede aceptar (Codex r6 #1). */
  ocupado?: boolean
  /** El interruptor de una categoría «a medias» la COMPLETA (conjuntos de permisos, como antes); sin esto la apaga (puestos). */
  aMediasCompleta?: boolean
  /** El mapa del SERVIDOR (para acomodar lo avanzado debajo de lo básico). */
  dependencias?: Readonly<Record<string, readonly string[]>>
  /** Casillas que este puesto tiene siempre (dueño y administrador entran al panel): se ven marcadas y no se tocan. */
  fijas?: ReadonlySet<string>
  /** Aparatos con una versión anterior, que enseñan el contacto del cliente aunque la casilla esté apagada. */
  aparatosQueEnsenanElContacto?: number | null
}

/** Dueño y administrador entran al panel por su puesto: nadie deja un negocio sin quien lo abra (hz:e255fb63:D1; SERVIDOR `entraPorSuPuesto`). */
export const casillasFijas = (role: StaffRole): ReadonlySet<string> =>
  new Set(role === StaffRole.OWNER || role === StaffRole.ADMIN ? ['panel:access'] : [])

/** Las casillas que cuentan para los niveles: las fijas no se tocan ni hacen «Personalizado» un puesto. */
export const casillasDeNivel = (visibles: ReadonlySet<string>, role: StaffRole): ReadonlySet<string> => {
  const fijas = casillasFijas(role)
  return fijas.size === 0 ? visibles : new Set([...visibles].filter(p => !fijas.has(p)))
}

export const DependenciasDelEditorContext = createContext<EditorDeDependencias | null>(null)

export const useDependenciasDelEditor = () => useContext(DependenciasDelEditorContext)

/** Nombres de permisos como los ve el dueño, en una lista («A, B y C»). */
function useNombresDePermisos() {
  const { t, i18n } = useTranslation('settings')
  return (permisos: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(permisos.map(p => formatPermissionLabel(p, t)))
}

/**
 * «Necesita: X» bajo una casilla cuya dependencia está apagada. Si la casilla está MARCADA (un puesto convertido puede traerla
 * así), `onActivar` da el botón «Activar», que prende la dependencia por el mismo `pedir` (Codex f3 r1 #5).
 */
export function LineaNecesita({
  faltan,
  onActivar,
  disabled = false,
  className,
}: {
  faltan: string[]
  onActivar?: () => void
  disabled?: boolean
  className?: string
}) {
  const { t } = useTranslation('settings')
  const nombres = useNombresDePermisos()
  if (faltan.length === 0) return null
  return (
    <span className={className ?? 'block text-xs text-muted-foreground mt-0.5'}>
      {t('rolePermissions.dependencias.necesita', { nombres: nombres(faltan) })}
      {onActivar && (
        <Button type="button" size="sm" variant="link" className="h-auto p-0 ml-2 text-xs" disabled={disabled} onClick={onActivar}>
          {t('rolePermissions.dependencias.activar')}
        </Button>
      )}
    </span>
  )
}

/** Lo que el dueño debe saber de una casilla en ESTE puesto o negocio: por qué no se toca, o quién lo sigue viendo. */
export function NotaDeLaCasilla({ permiso, marcada }: { permiso: string; marcada: boolean }) {
  const { t } = useTranslation('settings')
  const dep = useDependenciasDelEditor()
  const aparatos = permiso === 'customers:view-contact' && !marcada ? (dep?.aparatosQueEnsenanElContacto ?? 0) : 0
  const texto = dep?.fijas?.has(permiso)
    ? t('rolePermissions.dependencias.siempreEntra')
    : aparatos > 0
      ? t('rolePermissions.dependencias.aparatosLoEnsenan', { count: aparatos })
      : null
  if (!texto) return null
  return <span className="block text-xs text-foreground mt-0.5">{texto}</span>
}

/** El aviso de lo que también se prende o se apaga, con sus dos botones. Va pegado a la casilla, no en una ventana. */
export function AvisoDeDependencia({ ancla }: { ancla: string }) {
  const { t } = useTranslation('settings')
  const nombres = useNombresDePermisos()
  const dep = useDependenciasDelEditor()
  const p = dep?.pendiente
  if (!dep || !p || p.ancla !== ancla) return null

  const lista = nombres(p.extra)
  const una = p.extra.length === 1
  const dos = p.permisos.length + p.extra.length === 2
  const texto = p.prender
    ? una
      ? t('rolePermissions.dependencias.seActivara', { nombres: lista })
      : t('rolePermissions.dependencias.seActivaran', { nombres: lista })
    : una
      ? t('rolePermissions.dependencias.seApagara', { nombres: lista })
      : t('rolePermissions.dependencias.seApagaran', { nombres: lista })
  const boton = p.prender
    ? dos
      ? t('rolePermissions.dependencias.activarLasDos')
      : t('rolePermissions.dependencias.activar')
    : dos
      ? t('rolePermissions.dependencias.apagarLasDos')
      : t('rolePermissions.dependencias.apagar')

  return (
    <div role="status" className="mt-1 mb-2 rounded-lg border border-input bg-muted/40 p-3 text-sm space-y-2">
      <p className="text-foreground">{texto}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={dep.ocupado} onClick={dep.confirmar}>
          {boton}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={dep.cancelar}>
          {t('rolePermissions.dependencias.cancelar')}
        </Button>
      </div>
    </div>
  )
}
