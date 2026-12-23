import { isValidElement, useEffect, useId, type ReactNode } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { useDocumentTitleContext } from '@/hooks/useDocumentTitleContext'
import { buildDocumentTitle } from '@/lib/document-title'

type PageTitleWithInfoProps = {
  title: ReactNode
  tooltip?: string
  className?: string
  iconClassName?: string
}

function extractTitleText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map(extractTitleText).filter(Boolean).join(' ').trim()
  }

  if (isValidElement(node)) {
    return extractTitleText(node.props.children)
  }

  return ''
}

export function PageTitleWithInfo({ title, tooltip, className, iconClassName }: PageTitleWithInfoProps) {
  const resolvedTitle = extractTitleText(title).replace(/\s+/g, ' ').trim()
  const titleOwnerId = useId()
  const documentTitleContext = useDocumentTitleContext()

  useEffect(() => {
    if (!resolvedTitle) return

    if (documentTitleContext) {
      documentTitleContext.setPageTitle(titleOwnerId, resolvedTitle)

      return () => {
        documentTitleContext.clearPageTitle(titleOwnerId)
      }
    }

    document.title = buildDocumentTitle(resolvedTitle)
  }, [documentTitleContext, resolvedTitle, titleOwnerId])

  return (
    <div className="flex items-center gap-2">
      <h1 className={className}>{title}</h1>
      {tooltip ? <InfoTip text={tooltip} iconClassName={iconClassName} /> : null}
    </div>
  )
}
