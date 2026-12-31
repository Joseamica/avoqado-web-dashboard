import { useLocation } from "react-router-dom"
import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"
import { cn } from "@/lib/utils"
import { sinInglesDeAxios } from "@/utils/apiError"

export function Toaster() {
  const { toasts } = useToast()
  const location = useLocation()

  // Show toast at top for onboarding pages
  const isOnboarding = location.pathname.startsWith('/onboarding')

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, fijo, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{sinInglesDeAxios(title)}</ToastTitle>}
              {description && <ToastDescription>{sinInglesDeAxios(description)}</ToastDescription>}
            </div>
            {action}
            {/* El que se queda se tiene que poder quitar con el dedo: su ✕ siempre se ve. */}
            <ToastClose className={fijo ? "opacity-100 before:absolute before:-inset-2" : undefined} />
          </Toast>
        )
      })}
      <ToastViewport
        className={cn(
          isOnboarding && "sm:top-0 sm:bottom-auto",
          // En el celular los avisos salen arriba: uno que se queda taparía la ✕ y el «Guardar» de la ventana. Va debajo del encabezado (h-16).
          toasts.some(t => t.fijo && t.open) && "max-sm:top-16",
          // Con un pie pegado con botones (`data-pie-pegado`), abajo los taparían: también arriba.
          "[body:has([data-pie-pegado])_&]:top-16 [body:has([data-pie-pegado])_&]:bottom-auto",
        )}
      />
    </ToastProvider>
  )
}
