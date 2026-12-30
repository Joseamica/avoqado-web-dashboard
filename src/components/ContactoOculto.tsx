import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { InfoTip } from '@/components/InfoTip'
import { nombreCompleto } from '@/lib/nombreCompleto'

/**
 * Teléfono o correo de un cliente que esta persona no puede ver (hz:e255fb63:D1): el SERVIDOR manda `null` en el dato y, al lado, que sí hay
 * uno. Sin el campo, todo se ve como siempre.
 */
export interface ContactoOculto {
  telefono: boolean
  correo: boolean
}

export interface ConContactoOculto {
  contactoOculto?: ContactoOculto | null
  /** Otra persona del negocio se ve igual; sólo lo manda la lista de clientes. */
  nombreRepetido?: boolean
}

type Persona = ConContactoOculto & {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  phone?: string | null
}

/** En puro texto, para lo que ya es un botón, una opción o parte de una frase. Donde quepa la explicación va `<DatoOculto>`. */
export function useContacto() {
  const { t } = useTranslation('common')
  return useMemo(
    () => ({
      correo: (c: Persona) => c.email || (c.contactoOculto?.correo ? t('contactoOculto.correo') : ''),
      telefono: (c: Persona) => c.phone || (c.contactoOculto?.telefono ? t('contactoOculto.telefono') : ''),
      /** Con los dos ocultos, una sola frase: en una lista para elegir, dos en cada renglón estorban. */
      ambosOcultos: (c: Persona) => (c.contactoOculto?.telefono && c.contactoOculto.correo ? t('contactoOculto.contacto') : ''),
      /** Su nombre o, si no tiene, su contacto; '' para que la pantalla ponga su propio respaldo. */
      nombre: (c: Persona) => nombreCompleto(c) || c.email || c.phone || (c.contactoOculto ? t('contactoOculto.sinNombre') : ''),
      nombreRepetido: (c: Persona) => (c.nombreRepetido ? t('contactoOculto.nombreRepetido') : ''),
    }),
    [t],
  )
}

/**
 * «Teléfono oculto» y su porqué, con mouse, teclado o al tocar; nada si no hay uno oculto. Sin `dato`, el que haya (primero el correo).
 * No va dentro de otro botón.
 */
export function DatoOculto({
  de,
  dato = de.contactoOculto?.correo ? 'correo' : 'telefono',
}: {
  de: ConContactoOculto
  dato?: keyof ContactoOculto
}) {
  const { t } = useTranslation('common')
  if (!de.contactoOculto?.[dato]) return null
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {t(`contactoOculto.${dato}`)}
      <InfoTip text={t(`contactoOculto.${dato}Ayuda`)} iconClassName="h-3.5 w-3.5" />
    </span>
  )
}

/** Correo y teléfono en un renglón. */
export function Contacto({ de }: { de: Persona }) {
  if (!de.contactoOculto) return <>{[de.email, de.phone].filter(Boolean).join(' · ')}</>
  return (
    <span className="flex flex-wrap gap-x-3">
      {de.email || <DatoOculto de={de} dato="correo" />}
      {de.phone || <DatoOculto de={de} dato="telefono" />}
    </span>
  )
}

/** Al elegir a alguien, la frase completa. En la tabla de Clientes no se elige: `corto`, con su explicación al tocar. */
export function NombreRepetido({ de, corto }: { de: ConContactoOculto; corto?: boolean }) {
  const { t } = useTranslation('common')
  if (!de.nombreRepetido) return null
  const aviso = t('contactoOculto.nombreRepetido')
  if (!corto) return <span className="block text-xs text-muted-foreground">{aviso}</span>
  return (
    <span className="flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
      {t('contactoOculto.nombreRepetidoCorto')}
      <InfoTip text={aviso} iconClassName="h-3.5 w-3.5" />
    </span>
  )
}
