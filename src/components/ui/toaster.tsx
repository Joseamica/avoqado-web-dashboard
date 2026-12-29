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
import { sinInglesDeAxios } from "@/utils/apiError"

export function Toaster() {
  const { toasts } = useToast()
  const location = useLocation()

  // Show toast at top for onboarding pages
  const isOnboarding = location.pathname.startsWith('/onboarding')

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, fijo: _fijo, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{sinInglesDeAxios(title)}</ToastTitle>}
              {description && <ToastDescription>{sinInglesDeAxios(description)}</ToastDescription>}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport
        className={isOnboarding
          ? "sm:top-0 sm:bottom-auto"
          : undefined
        }
      />
    </ToastProvider>
  )
}
