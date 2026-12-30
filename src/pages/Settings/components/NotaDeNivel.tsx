import { useTranslation } from 'react-i18next'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'

export interface DatosDeNota {
  nivel: string
  dinero: string[]
  omitidas: string[]
  noQuitadas: string[]
  /** Aparatos con una versión anterior que siguen enseñando el contacto que este nivel apagó. */
  aparatos: number
  yaTiene: boolean
}

/**
 * Lo que hizo el último toque en un nivel, y nada más: el dinero que se prendió y lo que no se pudo marcar. No dice qué va a
 * guardar «Guardar»: eso es lo que se ve en pantalla.
 */
export function NotaDeNivel({ nota }: { nota: DatosDeNota }) {
  const { t, i18n } = useTranslation('settings')
  const lista = (ps: readonly string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(ps.map(p => formatPermissionLabel(p, t)))
  const base = 'rolePermissions.niveles.nota'
  const lineas = [
    nota.yaTiene ? t(`${base}.yaTiene`) : t(`${base}.aplicado`, { nivel: t(`rolePermissions.niveles.${nota.nivel}.nombre`) }),
    nota.dinero.length > 0 && t(`${base}.dinero`, { lista: lista(nota.dinero) }),
    nota.omitidas.length > 0 && t(`${base}.omitidas`, { lista: lista(nota.omitidas) }),
    nota.noQuitadas.length > 0 && t(`${base}.noQuitadas`, { lista: lista(nota.noQuitadas) }),
    nota.aparatos > 0 && t('rolePermissions.dependencias.aparatosSiguen', { count: nota.aparatos }),
  ].filter(Boolean) as string[]
  return (
    <div className="rounded-md bg-muted/50 p-3 text-sm space-y-1" role="status" data-testid="nota-de-nivel">
      {lineas.map(l => (
        <p key={l}>{l}</p>
      ))}
    </div>
  )
}

export default NotaDeNivel
