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

export function EasyNoteApp({ services }: EasyNoteAppProps) {
  const [session, setSession] = useState<LocalSession | null>(() => loadRememberedSession())

  function login(username: string, password: string, remember: boolean) {
    if (username !== defaultUsername || password !== defaultPassword) return false

    const nextSession = { username: defaultUsername }
    if (remember) {
      window.localStorage.setItem(rememberedSessionKey, JSON.stringify(nextSession))
    } else {
      window.localStorage.removeItem(rememberedSessionKey)
    }
    setSession(nextSession)
    return true
  }

  function logout() {
    window.localStorage.removeItem(rememberedSessionKey)
    setSession(null)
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
        <aside className="sidebar" aria-label="应用导航">
          <p className="sidebar-label">工作区</p>
          <nav>
            <a className="nav-item active" href="#workspace" aria-current="page">
              当前工作区
            </a>
            <a className="nav-item" href="#settings">
              设置
            </a>
          </nav>
        </aside>

        <section className="workspace" aria-label="视频工作区">
          <div className="workspace-placeholder">
            <span className="placeholder-icon" aria-hidden="true">▶</span>
            <h2>准备开始</h2>
            <p>选择视频后，这里将显示播放与笔记工作区。</p>
          </div>
          <div className="boundary-list" aria-label="可替换服务边界">
            <span>平台：{services.platform.name}</span>
            <span>播放器：{services.player.name}</span>
            <span>AI：{services.ai.name}</span>
          </div>
        </section>
      </div>
    </main>
  )
}
