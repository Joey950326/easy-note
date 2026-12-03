import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import { initI18n, subscribeUiLocaleSync, type UiLocale } from '@en-i18n'
import './globals.css'
import { CompleteNotePage, type CompleteNoteDocument } from './complete-note-page'

type CompleteNoteSnapshot = {
  readonly video: { readonly title: string }
  readonly markdown: string
  readonly filename: string
  readonly locale?: 'en' | 'zh-CN'
}

function resolveCompleteNoteLocale(locale: unknown): UiLocale {
  return locale === 'en' ? 'en' : 'zh-CN'
}

function completeNoteDocumentTitle(locale: UiLocale, videoTitle: string) {
  return locale === 'en' ? `Full note - ${videoTitle}` : `完整笔记 - ${videoTitle}`
}

function CompleteNoteApp() {
  const { t } = useTranslation()
  const [note, setNote] = useState<CompleteNoteDocument | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => subscribeUiLocaleSync(), [])

  useEffect(() => {
    const bridge = window.easyNote?.completeNote
    if (!bridge) {
      setError(t('completeNote.bridgeMissing'))
      return
    }
    void bridge.read().then(
      (data: CompleteNoteSnapshot) => {
        setNote({
          title: data.video.title,
          markdown: data.markdown,
          filename: data.filename,
        })
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      },
    )
  }, [t])

  if (error) {
    return (
      <div className="h-full bg-background p-4 text-foreground" role="alert">
        {error}
      </div>
    )
  }

  if (!note) {
    return null
  }

  const bridge = window.easyNote!.completeNote!

  return (
    <CompleteNotePage
      document={note}
      onCopy={(content) => bridge.copy(content)}
      onExport={(filename, content) => bridge.exportMarkdown(filename, content)}
      onOpenLink={(url) => bridge.openLink(url)}
      onClose={() => window.close()}
    />
  )
}

export async function mountCompleteNote() {
  const bridge = window.easyNote?.completeNote
  let locale: UiLocale = 'zh-CN'
  if (bridge) {
    try {
      const data = (await bridge.read()) as CompleteNoteSnapshot
      locale = resolveCompleteNoteLocale(data.locale)
      await initI18n({ lng: locale })
      document.title = completeNoteDocumentTitle(locale, data.video.title)
    } catch {
      await initI18n({ lng: locale })
    }
  } else {
    await initI18n({ lng: locale })
  }

  const root = document.getElementById('root')
  if (!root) {
    throw new Error('Complete note root element is missing')
  }
  createRoot(root).render(
    <StrictMode>
      <CompleteNoteApp />
    </StrictMode>,
  )
}

if (!import.meta.env.VITEST) {
  void mountCompleteNote()
}