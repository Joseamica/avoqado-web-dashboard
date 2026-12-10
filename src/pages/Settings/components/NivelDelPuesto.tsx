import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { NIVELES, type NivelDeLaLista, type NivelDePermisos } from '@/lib/permissions/nivelesDePermisos'

/**
 * Elegir un nivel (Básico · Ampliado · Completo) para un puesto, como el «Nivel de permiso» de Square. Un nivel sólo marca una
 * lista de casillas, que se ve debajo y se afina: «Personalizado» es cuando lo marcado no es ninguno de los tres.
 */
export function NivelDelPuesto({
  actual,
  onElegir,
  motivoApagado,
  nota,
}: {
  /** `todos`: el puesto tiene «Todos los permisos» (un modo propio, no un nivel). */
  actual: NivelDeLaLista | { nivel: 'todos' }
  onElegir: (nivel: NivelDePermisos) => void
  /** Si hay motivo, el selector queda apagado y lo explica (nunca desaparece en silencio). */
  motivoApagado?: string | null
  /** Lo que hizo el último toque (con «Deshacer»). */
  nota?: ReactNode
}) {
  const { t } = useTranslation('settings')
  const apagado = !!motivoApagado
  return (
    <section className="rounded-xl border border-border p-4 sm:p-5 space-y-3" aria-label={t('rolePermissions.niveles.titulo')}>
      <div>
        <h3 className="text-sm font-semibold">{t('rolePermissions.niveles.titulo')}</h3>
        <p className="text-xs text-muted-foreground mt-0.5">{t('rolePermissions.niveles.ayuda')}</p>
      </div>
      <div role="radiogroup" aria-label={t('rolePermissions.niveles.titulo')} className="grid gap-3 md:grid-cols-4">
        {NIVELES.map(nivel => {
          const elegido = actual.nivel === nivel
          return (
            <button
              key={nivel}
              type="button"
              role="radio"
              aria-checked={elegido}
              disabled={apagado}
              onClick={() => onElegir(nivel)}
              data-testid={`nivel-${nivel}`}
              className={cn(
                'text-left rounded-lg border p-3 transition-colors cursor-pointer',
                elegido ? 'border-foreground ring-1 ring-foreground' : 'border-border hover:bg-accent/40',
                apagado && 'cursor-not-allowed opacity-60 hover:bg-transparent',
              )}
            >
              <div className="text-sm font-semibold">{t(`rolePermissions.niveles.${nivel}.nombre`)}</div>
              <div className="text-xs text-muted-foreground mt-1">{t(`rolePermissions.niveles.${nivel}.frase`)}</div>
              <div className="text-xs text-muted-foreground/80 mt-1.5 font-medium">{t(`rolePermissions.niveles.${nivel}.ejemplos`)}</div>
            </button>
          )
        })}
        <button
          type="button"
          role="radio"
          aria-checked={actual.nivel === 'personalizado'}
          disabled={apagado}
          onClick={() => document.getElementById('casillas-del-puesto')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
          data-testid="nivel-personalizar"
          className={cn(
            'text-left rounded-lg border p-3 transition-colors cursor-pointer',
            actual.nivel === 'personalizado' ? 'border-foreground ring-1 ring-foreground' : 'border-border hover:bg-accent/40',
            apagado && 'cursor-not-allowed opacity-60 hover:bg-transparent',
          )}
        >
          <div className="text-sm font-semibold">{t('rolePermissions.niveles.personalizar.nombre')}</div>
          <div className="text-xs text-muted-foreground mt-1">{t('rolePermissions.niveles.personalizar.frase')}</div>
          <div className="text-xs text-muted-foreground/80 mt-1.5 font-medium">{t('rolePermissions.niveles.personalizar.ejemplos')}</div>
        </button>
      </div>
      {actual.nivel === 'todos' && (
        <p className="text-xs text-foreground" data-testid="nivel-todos">
          <span className="font-semibold">{t('rolePermissions.allPermissions')}</span>
        </p>
      )}
      {actual.nivel === 'personalizado' && (
        <p className="text-xs text-foreground" data-testid="nivel-personalizado">
          <span className="font-semibold">{t('rolePermissions.niveles.personalizado')}</span>{' '}
          {t('rolePermissions.niveles.cercano', {
            nivel: t(`rolePermissions.niveles.${actual.cercano}.nombre`),
            sobran: actual.sobran,
            faltan: actual.faltan,
          })}
        </p>
      )}
      {motivoApagado && <p className="text-xs text-muted-foreground">{motivoApagado}</p>}
      {nota}
    </section>
  )
}

export default NivelDelPuesto
