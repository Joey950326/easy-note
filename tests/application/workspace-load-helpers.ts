import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

export function commitBrowseAddress(url: string) {
  const input = screen.getByRole('textbox', { name: '浏览地址' })
  fireEvent.change(input, { target: { value: url } })
  const form = input.closest('form')
  if (!form) throw new Error('浏览地址输入框不在 form 内')
  fireEvent.submit(form)
}

export function loadWorkspaceVideo(url: string) {
  commitBrowseAddress(url)
  clickLoadVideoSubmit()
}

export function clickLoadVideoSubmit() {
  const submit = document.querySelector<HTMLButtonElement>('.workspace-load-form button')
  if (!submit) throw new Error('找不到加载视频按钮')
  fireEvent.click(submit)
}

export async function waitForVideoLoadIdle() {
  await waitFor(() => {
    const submit = document.querySelector<HTMLButtonElement>('.workspace-load-form button')
    expect(submit).toBeTruthy()
    expect(submit?.getAttribute('aria-busy')).not.toBe('true')
    expect(submit?.textContent).toBe('加载视频')
  })
}
