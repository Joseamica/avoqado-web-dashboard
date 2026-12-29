import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { normalizeSearch } from '@/lib/utils'

const igual = (a: string, b: string) => normalizeSearch(a) === normalizeSearch(b)

interface ListaDeTextosFieldProps {
  label: string
  help: string
  placeholder: string
  value: string[]
  onChange: (valores: string[]) => void
  /** ¿Hay algo escrito sin agregar? La ficha prende «Guardar» desde ahí: apagado, ese primer toque se perdía. */
  onEscribiendo: (hay: boolean) => void
}

/**
 * Lista de textos cortos de la ficha del producto (alérgenos, etiquetas; hz:2cf27d4c:D1). Enter, coma o salir del campo agregan lo
 * escrito, así «Guardar» nunca pierde lo que quedó a medias. «|» también separa: es el separador del archivo del menú.
 */
export function ListaDeTextosField({ label, help, placeholder, value, onChange, onEscribiendo }: ListaDeTextosFieldProps) {
  const { t } = useTranslation('menu')
  const id = useId()
  const [texto, setTexto] = useState('')

  const escribir = (nuevo: string) => {
    setTexto(nuevo)
    onEscribiendo(nuevo.trim() !== '')
  }

  const agregar = (escrito: string) => {
    const lista = [...value]
    for (const v of escrito.split(/[,|]/).map(v => v.trim())) if (v && !lista.some(x => igual(x, v))) lista.push(v)
    if (lista.length > value.length) onChange(lista)
    escribir('')
  }

  return (
    <div className="grid max-w-96 gap-2">
      <Label htmlFor={id}>{label}</Label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map(v => (
            <li key={v} className="max-w-full">
              <Badge variant="secondary" className="max-w-full gap-1 pr-1">
                <span className="truncate">{v}</span>
                <button
                  type="button"
                  aria-label={t('products.listas.quitar', { valor: v })}
                  className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                  onClick={() => onChange(value.filter(x => x !== v))}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Input
        id={id}
        aria-describedby={`${id}-ayuda`}
        placeholder={placeholder}
        value={texto}
        onChange={e => (/[,|]/.test(e.target.value) ? agregar(e.target.value) : escribir(e.target.value))}
        onKeyDown={e => {
          if (e.key !== 'Enter') return
          e.preventDefault() // agrega; no guarda la ficha
          agregar(texto)
        }}
        onBlur={() => agregar(texto)}
      />
      <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
        {help}
      </p>
    </div>
  )
}
