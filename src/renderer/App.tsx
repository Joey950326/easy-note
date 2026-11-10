import type { ApplicationServices } from '../application/ports'
import './app.css'

export interface EasyNoteAppProps {
  readonly services: ApplicationServices
}

export function EasyNoteApp({ services }: EasyNoteAppProps) {
  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">本地视频笔记工作区</p>
          <h1>Easy Note</h1>
        </div>
        <span className="status-badge">基础壳已启动</span>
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
