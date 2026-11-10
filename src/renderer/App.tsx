import { useState, type FormEvent } from 'react'
import type { ApplicationServices } from '../application/ports'
import './app.css'

const rememberedSessionKey = 'easy-note.local-session'
const defaultUsername = 'user'
const defaultPassword = '123456'

export interface EasyNoteAppProps {
  readonly services: ApplicationServices
}

interface LocalSession {
  readonly username: string
}

type AppPage = 'workspace' | 'settings'

function loadRememberedSession(): LocalSession | null {
  try {
    const value = window.localStorage.getItem(rememberedSessionKey)
    if (!value) return null

    const session: unknown = JSON.parse(value)
    if (
      typeof session === 'object' &&
      session !== null &&
      'username' in session &&
      typeof session.username === 'string' &&
      session.username === defaultUsername
    ) {
      return { username: session.username }
    }
  } catch {
    window.localStorage.removeItem(rememberedSessionKey)
  }

  return null
}

function LoginPage({ onLogin }: { readonly onLogin: (username: string, password: string, remember: boolean) => boolean }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const accepted = onLogin(username, password, remember)
    if (!accepted) setError('用户名或密码错误')
  }

  return (
    <main className="app-shell auth-shell">
      <section className="login-panel" aria-label="本地用户登录">
        <p className="eyebrow">本地视频笔记工作区</p>
        <h1>登录 Easy Note</h1>
        <p className="login-intro">使用本地账号进入视频工作区。</p>
        <form className="login-form" onSubmit={submit}>
          <label>
            用户名
            <input
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label>
            密码
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <label className="remember-option">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            记住登录状态
          </label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" className="primary-button">登录</button>
        </form>
      </section>
    </main>
  )
}

function WorkspacePage({ services }: { readonly services: ApplicationServices }) {
  return (
    <section className="workspace" aria-label="视频工作区">
      <div className="workspace-grid">
        <section className="video-area" aria-label="视频区域">
          <div className="section-heading">
            <div>
              <p className="section-kicker">当前工作区</p>
              <h2>视频区域</h2>
            </div>
            <span className="empty-state-badge">空工作区</span>
          </div>
          <div className="video-empty-state">
            <span className="placeholder-icon" aria-hidden="true">▶</span>
            <h3>准备开始</h3>
            <p>粘贴视频链接，开始创建你的学习工作区。</p>
            <label className="video-url-field">
              视频 URL
              <input type="url" placeholder="粘贴 Bilibili 或 YouTube 视频链接" />
            </label>
          </div>
        </section>

        <section className="assistant-area" aria-label="AI 助手区域">
          <div className="section-heading">
            <div>
              <p className="section-kicker">辅助记录</p>
              <h2>AI 助手</h2>
            </div>
          </div>
          <div className="assistant-empty-state">
            <span className="assistant-icon" aria-hidden="true">✦</span>
            <h3>等待视频</h3>
            <p>选择视频后，AI 助手将在这里提供分析与笔记。</p>
          </div>
        </section>
      </div>
      <div className="boundary-list" aria-label="可替换服务边界">
        <span>平台：{services.platform.name}</span>
        <span>播放器：{services.player.name}</span>
        <span>AI：{services.ai.name}</span>
      </div>
    </section>
  )
}

function SettingsPage({ username }: { readonly username: string }) {
  return (
    <section className="settings-page" aria-label="设置页面">
      <p className="section-kicker">应用设置</p>
      <h2>设置</h2>
      <div className="settings-placeholder">
        <h3>账户信息</h3>
        <p>当前本地用户：{username}</p>
        <p>设置页面暂未提供更多配置。</p>
      </div>
    </section>
  )
}

function Sidebar({ page, onPageChange, username }: {
  readonly page: AppPage
  readonly onPageChange: (nextPage: AppPage) => void
  readonly username: string
}) {
  return (
    <aside className="sidebar" aria-label="应用导航">
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">E</span>
        <span>Easy Note</span>
      </div>
      <p className="sidebar-label">导航</p>
      <nav aria-label="应用导航">
        <button
          type="button"
          className={`nav-item ${page === 'workspace' ? 'active' : ''}`}
          aria-current={page === 'workspace' ? 'page' : undefined}
          onClick={() => onPageChange('workspace')}
        >
          <span aria-hidden="true">▦</span>
          工作区
        </button>
        <button
          type="button"
          className={`nav-item ${page === 'settings' ? 'active' : ''}`}
          aria-current={page === 'settings' ? 'page' : undefined}
          onClick={() => onPageChange('settings')}
        >
          <span aria-hidden="true">⚙</span>
          设置
        </button>
      </nav>
      <div className="sidebar-user">
        <p className="sidebar-label">当前用户</p>
        <strong>{username}</strong>
      </div>
    </aside>
  )
}

export function EasyNoteApp({ services }: EasyNoteAppProps) {
  const [session, setSession] = useState<LocalSession | null>(() => loadRememberedSession())
  const [page, setPage] = useState<AppPage>('workspace')

  function login(username: string, password: string, remember: boolean) {
    if (username !== defaultUsername || password !== defaultPassword) return false

    const nextSession = { username: defaultUsername }
    if (remember) {
      window.localStorage.setItem(rememberedSessionKey, JSON.stringify(nextSession))
    } else {
      window.localStorage.removeItem(rememberedSessionKey)
    }
    setSession(nextSession)
    setPage('workspace')
    return true
  }

  function logout() {
    window.localStorage.removeItem(rememberedSessionKey)
    setSession(null)
    setPage('workspace')
  }

  if (!session) return <LoginPage onLogin={login} />

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">本地视频笔记工作区</p>
          <h1>Easy Note</h1>
        </div>
        <div className="session-actions">
          <span className="user-badge">本地用户：{session.username}</span>
          <button type="button" className="logout-button" onClick={logout}>退出登录</button>
        </div>
      </header>

      <div className="workspace-layout">
        <Sidebar page={page} onPageChange={setPage} username={session.username} />
        <div className="page-content">
          {page === 'workspace' ? <WorkspacePage services={services} /> : <SettingsPage username={session.username} />}
        </div>
      </div>
    </main>
  )
}
