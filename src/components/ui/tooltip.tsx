import * as React from "react"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"

import { cn } from "@/lib/utils"

const TooltipProvider = TooltipPrimitive.Provider

const Tooltip = TooltipPrimitive.Root

const AbrirAlTocar = React.createContext<(() => void) | null>(null)

/**
 * Tooltip de algo que sólo explica (una «i»): también se abre al tocarlo, porque en tableta y teléfono no hay cursor
 * (hz:fb02e3e1:D3). No lo uses en un botón que hace algo: cancela su acción por default.
 */
const TapTooltip = ({ children }: { children: React.ReactNode }) => {
  const [open, setOpen] = React.useState(false)
  const abrir = React.useCallback(() => setOpen(true), [])
  return (
    <AbrirAlTocar.Provider value={abrir}>
      <TooltipPrimitive.Root open={open} onOpenChange={setOpen}>
        {children}
      </TooltipPrimitive.Root>
    </AbrirAlTocar.Provider>
  )
}

const TooltipTrigger = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>
>(({ className, onClick, ...props }, ref) => {
  const abrir = React.useContext(AbrirAlTocar)
  return (
    <TooltipPrimitive.Trigger
      ref={ref}
      className={cn("cursor-pointer", className)}
      {...props}
      onClick={event => {
        onClick?.(event)
        if (!abrir) return
        event.preventDefault() // sin esto, Radix lo cierra al hacer clic
        abrir()
      }}
    />
  )
})
TooltipTrigger.displayName = TooltipPrimitive.Trigger.displayName

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        "z-50 overflow-hidden rounded-md bg-foreground px-3 py-1.5 text-xs text-background animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
))
TooltipContent.displayName = TooltipPrimitive.Content.displayName

export { Tooltip, TapTooltip, TooltipTrigger, TooltipContent, TooltipProvider }
