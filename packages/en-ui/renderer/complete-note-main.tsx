import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import { initI18n, subscribeUiLocaleSync } from '@en-i18n'
import './globals.css'
import { CompleteNotePage, type CompleteNoteDocument } from './complete-note-page'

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
      (data) => {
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

async function mountCompleteNote() {
  await initI18n()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <CompleteNoteApp />
    </StrictMode>,
  )
}

void mountCompleteNote()