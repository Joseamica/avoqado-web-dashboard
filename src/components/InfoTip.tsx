import { useState } from 'react'
import { Info } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** La «i» que explica algo. También se abre al tocarla: en tableta y teléfono no hay cursor (hz:fb02e3e1:D3). */
export function InfoTip({ text, iconClassName }: { text: string; iconClassName?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={text}
            onClick={e => {
              // Sin preventDefault, Radix lo cierra al hacer clic.
              e.preventDefault()
              setOpen(true)
            }}
            className="cursor-pointer text-muted-foreground/70 hover:text-foreground"
          >
            <Info className={cn('h-4 w-4', iconClassName)} />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs leading-relaxed">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
