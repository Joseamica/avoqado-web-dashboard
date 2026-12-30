import { Info } from 'lucide-react'
import { TapTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** La «i» que explica algo, con mouse, teclado o al tocarla. */
export function InfoTip({ text, iconClassName }: { text: string; iconClassName?: string }) {
  return (
    <TooltipProvider delayDuration={0}>
      <TapTooltip>
        <TooltipTrigger asChild>
          {/* `stopPropagation`: en un renglón que se toca (una tabla), pedir la explicación no abre la ficha. */}
          <button
            type="button"
            aria-label={text}
            onClick={e => e.stopPropagation()}
            className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
          >
            <Info className={cn('h-4 w-4', iconClassName)} />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs leading-relaxed">{text}</TooltipContent>
      </TapTooltip>
    </TooltipProvider>
  )
}
