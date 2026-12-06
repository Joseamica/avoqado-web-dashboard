import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PERMISSION_CATEGORIES } from '@/lib/permissions/defaultPermissions'
import { formatPermissionLabel } from '@/lib/permissions/permissionGroups'
import { CASILLAS_DE_DINERO, type NivelDePermisos, type ResultadoDeNivel } from '@/lib/permissions/nivelesDePermisos'

/** Categoría de cada casilla del catálogo (lo que no tiene casilla cae en «otros»). */
const CATEGORIA_DE = new Map<string, string>(
  Object.entries(PERMISSION_CATEGORIES).flatMap(([clave, c]) => (c.permissions as readonly string[]).map(p => [p, clave] as const)),
)

function agrupar(permisos: readonly string[]): [string, string[]][] {
  const grupos = new Map<string, string[]>()
  for (const p of permisos) {
    const clave = CATEGORIA_DE.get(p) ?? 'otros'
    grupos.set(clave, [...(grupos.get(clave) ?? []), p])
  }
  return [...grupos.entries()]
}

/**
 * La confirmación de aplicar un nivel. TODO lo que dice sale de `resultado.cambios`, que es el mismo cálculo (`cambiosDelRol`) que
 * arma el PUT al guardar: lo que se lee aquí es lo que se guarda, sin otra cuenta. El dinero va arriba y resaltado, y aun así la
 * lista completa va debajo: nada se esconde porque una lista de «dinero» esté incompleta.
 */
export function AvisoDeNivel({
  nivel,
  resultado,
  personas,
  conToques = false,
  onCancelar,
  onAplicar,
}: {
  nivel: NivelDePermisos
  resultado: ResultadoDeNivel
  personas: number
  /** Hay cambios hechos a mano en el editor: la lista de abajo ya los incluye, porque es lo que se va a guardar. */
  conToques?: boolean
  onCancelar: () => void
  onAplicar: () => void
}) {
  const { t } = useTranslation('settings')
  const etiqueta = (p: string) => formatPermissionLabel(p, t)
  const lista = (ps: readonly string[]) => new Intl.ListFormat(undefined, { type: 'conjunction' }).format(ps.map(etiqueta))
  const { marcar, desmarcar } = resultado.cambios
  const sinCambios = marcar.length === 0 && desmarcar.length === 0
  const dineroSube = marcar.filter(p => CASILLAS_DE_DINERO.includes(p))
  const dineroBaja = desmarcar.filter(p => CASILLAS_DE_DINERO.includes(p))
  const nombreCategoria = (clave: string) =>
    clave === 'otros'
      ? t('rolePermissions.niveles.aviso.otros')
      : t(`rolePermissions.categories.${clave.toLowerCase()}`, {
          defaultValue: PERMISSION_CATEGORIES[clave as keyof typeof PERMISSION_CATEGORIES]?.label ?? clave,
        })

  const bloque = (titulo: string, permisos: readonly string[], prefijo: string) =>
    permisos.length === 0 ? null : (
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">{titulo}</p>
        {agrupar(permisos).map(([clave, ps]) => (
          <div key={clave}>
            <p className="text-xs font-medium text-muted-foreground">{nombreCategoria(clave)}</p>
            <ul className="text-sm list-disc pl-5">
              {ps.map(p => (
                <li key={p} data-testid={`${prefijo}-${p}`}>
                  {etiqueta(p)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    )

  return (
    <Dialog open onOpenChange={abierto => !abierto && onCancelar()}>
      <DialogContent className="sm:max-w-[560px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl">
            {t('rolePermissions.niveles.aviso.titulo', { nivel: t(`rolePermissions.niveles.${nivel}.nombre`) })}
          </DialogTitle>
          <DialogDescription>
            {personas > 0
              ? t('rolePermissions.niveles.aviso.personas', { count: personas })
              : t('rolePermissions.niveles.aviso.personasCero')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {conToques && <p className="text-sm text-muted-foreground">{t('rolePermissions.niveles.aviso.conToques')}</p>}
          {sinCambios && (
            <p className="text-sm">
              {resultado.omitidas.length + resultado.noQuitadas.length > 0
                ? t('rolePermissions.niveles.aviso.sinCambiosConOmitidas')
                : t('rolePermissions.niveles.aviso.sinCambios')}
            </p>
          )}
          {(dineroSube.length > 0 || dineroBaja.length > 0) && (
            <div className="rounded-md border border-amber-500/60 bg-amber-500/10 p-3 text-sm space-y-1">
              {dineroSube.length > 0 && <p>{t('rolePermissions.niveles.aviso.dineroSube', { lista: lista(dineroSube) })}</p>}
              {dineroBaja.length > 0 && <p>{t('rolePermissions.niveles.aviso.dineroBaja', { lista: lista(dineroBaja) })}</p>}
            </div>
          )}
          {bloque(t('rolePermissions.niveles.aviso.podran', { count: marcar.length }), marcar, 'aviso-marcar')}
          {bloque(t('rolePermissions.niveles.aviso.dejaran', { count: desmarcar.length }), desmarcar, 'aviso-desmarcar')}
          {resultado.omitidas.length > 0 && (
            <p className="text-sm">{t('rolePermissions.niveles.aviso.omitidas', { lista: lista(resultado.omitidas) })}</p>
          )}
          {resultado.noQuitadas.length > 0 && (
            <p className="text-sm">{t('rolePermissions.niveles.aviso.noQuitadas', { lista: lista(resultado.noQuitadas) })}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancelar}>
            {t('rolePermissions.cancel')}
          </Button>
          <Button onClick={onAplicar} disabled={sinCambios}>
            {t('rolePermissions.niveles.aviso.aplicar')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default AvisoDeNivel
