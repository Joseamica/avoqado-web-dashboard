import { useTranslation } from 'react-i18next'
import { CheckboxFilterContent } from './CheckboxFilterContent'
import { FilterPill } from './FilterPill'

/** La pastilla del filtro que llega en la dirección (`?existencia=agotados`): sólo se pinta mientras está puesto. */
export function FiltroAgotados({ onQuitar }: { onQuitar: () => void }) {
  const { t } = useTranslation('common')
  const etiqueta = t('common:existencia.label')
  const agotados = t('common:existencia.agotados')
  return (
    <FilterPill label={etiqueta} activeValue={agotados} onClear={onQuitar}>
      <CheckboxFilterContent
        title={etiqueta}
        options={[{ value: 'agotados', label: agotados }]}
        selectedValues={['agotados']}
        onApply={valores => valores.length === 0 && onQuitar()}
      />
    </FilterPill>
  )
}
