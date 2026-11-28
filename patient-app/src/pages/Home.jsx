import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LoginModal from '../components/LoginModal.jsx'
import { fetchCurrentUser, logout } from '../api/auth.js'
import { APP_ROLE, APP_NAME, APP_HOME } from '../app/config.js'
import brandLogo from '../assets/brand-logo.png'
import AiMascot from '../components/AiMascot.jsx'
import { clearActiveTrainingSession } from '../api/training.js'

export default function Home() {
  const navigate = useNavigate()
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  useEffect(() => {
    let alive = true
    fetchCurrentUser().then(value => { if (alive) { setUser(value); setReady(true) } })
    return () => { alive = false }
  }, [])
  return <main className="mobile-home patient-home" data-app-role={APP_ROLE}>
    <header className="home-topbar">
      <div className="home-brand"><img src={brandLogo} alt="" /><span>{APP_NAME}<small>AIsteriod</small></span></div>
      {user ? <button className="home-signout" onClick={async () => { await logout(); clearActiveTrainingSession(); setUser(null) }}>退出登录</button> : <span className="home-badge">每一步，都算数</span>}
    </header>
    <section className="home-hero"><div className="hero-copy">
      <p className="eyebrow">一起探索，一点点成长</p>
      <h1>{user ? "你好，" + (user.displayName || user.username) : <>今天，也有<br /><em>小小的进步</em></>}</h1>
      <p>在游戏里练习表达，<br />让每一次尝试，都被温柔回应。</p>
    </div><div className="hero-mascot"><AiMascot size={150} expression="happy" /></div></section>
    <div className="section-heading"><h2>开启今天的陪伴</h2><span>患者专属空间</span></div>
    <button data-app-entry className="home-entry patient-entry" onClick={() => user ? navigate(APP_HOME) : setLoginOpen(true)} disabled={!ready}>
      <span className="entry-icon" aria-hidden="true">✦</span>
      <span className="entry-copy"><strong>进入训练空间</strong><span>趣味游戏 · 语音交流 · 成长记录</span><small>{user ? "继续今天的工作与练习" : "使用患者账号登录或注册"}</small></span>
      <span className="entry-arrow" aria-hidden="true">↗</span>
    </button>
    <section className="home-note"><span aria-hidden="true">☀</span><p>按自己的节奏，慢慢来。<br /><strong>每一次参与，都是成长的一部分。</strong></p></section>
    <p className="home-footer">用算法的精准，读懂星星的语言</p>
    <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSuccess={current => { setUser(current); setLoginOpen(false); navigate(APP_HOME) }} />
  </main>
}
