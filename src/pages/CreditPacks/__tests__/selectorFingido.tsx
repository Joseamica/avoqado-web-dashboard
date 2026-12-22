interface Opcion {
  value: string
  label: string
  disabled?: boolean
}

/** El selector real es un Popover de Radix + cmdk; aquí basta con ver lo elegido y poder elegir un producto. */
export function MultiSelectCombobox(p: { options: Opcion[]; selected: Opcion[]; onChange: (elegidas: Opcion[]) => void }) {
  return (
    <div>
      {p.selected.map(o => (
        <span key={o.value}>{o.label}</span>
      ))}
      {p.options.map(o => (
        <button key={o.value} type="button" disabled={o.disabled} onClick={() => p.onChange([...p.selected, o])}>
          elegir {o.label}
        </button>
      ))}
    </div>
  )
}
