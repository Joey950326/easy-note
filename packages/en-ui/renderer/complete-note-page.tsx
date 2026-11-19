import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { Parents, Root } from 'mdast'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { visit } from 'unist-util-visit'
import { Button } from '@/components/ui/button'
import { useTranslation } from 'react-i18next'

export type CompleteNoteDocument = {
  readonly title: string
  readonly markdown: string
  readonly filename: string
}

function remarkHtmlAsText() {
  return (tree: Root) => {
    visit(tree, 'html', (node, index, parent: Parents | undefined) => {
      if (parent && index !== undefined) {
        parent.children[index] = { type: 'text', value: node.value }
      }
    })
  }
}

function isAllowedLinkHref(href: string | undefined): href is string {
  if (!href) return false
  try {
    const url = new URL(href)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function CompleteNotePage(props: {
  document: CompleteNoteDocument
  onCopy: (markdown: string) => Promise<void> | void
  onExport: (filename: string, markdown: string) => Promise<void> | void
  onOpenLink: (url: string) => Promise<void> | void
  onClose: () => void
}) {
  const { document, onCopy, onExport, onOpenLink, onClose } = props
  const { t } = useTranslation()
  const [statusMessage, setStatusMessage] = useState('')

  const remarkPlugins = useMemo(() => [remarkGfm, remarkHtmlAsText], [])

  const handleCopy = useCallback(async () => {
    try {
      await onCopy(document.markdown)
      setStatusMessage(t('completeNote.copied'))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setStatusMessage(t('completeNote.copyFailed', { message }))
    }
  }, [document.markdown, onCopy, t])

  const handleExport = useCallback(async () => {
    try {
      await onExport(document.filename, document.markdown)
      setStatusMessage(t('completeNote.exported'))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setStatusMessage(t('completeNote.exportFailed', { message }))
    }
  }, [document.filename, document.markdown, onExport, t])

  const markdownComponents = useMemo(
    () => ({
      a: ({
        href,
        children,
      }: {
        href?: string
        children?: ReactNode
      }) => {
        if (isAllowedLinkHref(href)) {
          return (
            <a
              href={href}
              className="text-accent underline-offset-4 hover:underline"
              onClick={(event) => {
                event.preventDefault()
                void onOpenLink(href)
              }}
              onAuxClick={(event) => {
                event.preventDefault()
                void onOpenLink(href)
              }}
            >
              {children}
            </a>
          )
        }
        return <span>{children}</span>
      },
      img: ({ alt }: { alt?: string }) => (alt ? <span>{alt}</span> : null),
      pre: ({ children }: { children?: ReactNode }) => (
        <pre className="overflow-x-auto rounded-md bg-card p-3">{children}</pre>
      ),
      table: ({ children }: { children?: ReactNode }) => (
        <div className="my-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">{children}</table>
        </div>
      ),
      th: ({ children }: { children?: ReactNode }) => (
        <th className="border border-border px-3 py-2 text-left font-medium">{children}</th>
      ),
      td: ({ children }: { children?: ReactNode }) => (
        <td className="border border-border px-3 py-2">{children}</td>
      ),
    }),
    [onOpenLink],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      <header className="shrink-0 border-b border-border px-4 py-3">
        <p className="text-xs text-muted-foreground">{t('completeNote.eyebrow')}</p>
        <h1 className="mt-1 text-xl font-semibold">{document.title}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopy()}>
            {t('completeNote.copy')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleExport()}>
            {t('completeNote.export')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t('completeNote.close')}
          </Button>
        </div>
        {statusMessage ? (
          <div role="alert" className="mt-3 text-sm text-muted-foreground">
            {statusMessage}
          </div>
        ) : null}
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <article className="mx-auto max-w-[900px] px-4 py-6 text-sm leading-relaxed [&_h1]:mb-4 [&_h1]:mt-6 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mb-3 [&_h2]:mt-5 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:text-lg [&_h3]:font-semibold [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6">
          <ReactMarkdown remarkPlugins={remarkPlugins} components={markdownComponents}>
            {document.markdown}
          </ReactMarkdown>
        </article>
      </main>
    </div>
  )
}