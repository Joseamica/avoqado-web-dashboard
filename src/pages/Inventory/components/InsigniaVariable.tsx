import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

/** Ingrediente de la receta que un extra puede sustituir, con el grupo de donde sale el sustituto. */
export function InsigniaVariable({ grupo }: { grupo?: string | null }) {
  const { t } = useTranslation('inventory')
  return (
    <TooltipProvider delayDuration={200}>
      <TapTooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
            <RefreshCw className="h-3 w-3" />
            {t('recipes.ingredients.variableIngredient')}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p className="text-xs">
            {t('recipes.ingredients.variableIngredientDesc')}
            {grupo && (
              <>
                <br />
                <strong>{t('recipes.ingredients.linkedModifierGroup')}:</strong> {grupo}
              </>
            )}
          </p>
        </TooltipContent>
      </TapTooltip>
    </TooltipProvider>
  )
}
