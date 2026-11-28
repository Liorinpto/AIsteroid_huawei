import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LoginModal from '../components/LoginModal.jsx'
import { fetchCurrentUser, logout } from '../api/auth.js'
import { APP_ROLE, APP_NAME, APP_HOME } from '../app/config.js'
import brandLogo from '../assets/brand-logo.png'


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
  return <main className="mobile-home doctor-home" data-app-role={APP_ROLE}>
    <header className="home-topbar">
      <div className="home-brand"><img src={brandLogo} alt="" /><span>{APP_NAME}<small>AIsteriod</small></span></div>
      {user ? <button className="home-signout" onClick={async () => { await logout(); setUser(null) }}>退出登录</button> : <span className="home-badge">专业陪伴成长</span>}
    </header>
    <section className="home-hero"><div className="hero-copy">
      <p className="eyebrow">关注进展，让陪伴更有方向</p>
      <h1>{user ? "你好，" + (user.displayName || user.username) : <>让每次训练<br /><em>都有迹可循</em></>}</h1>
      <p>查看患者训练与沟通记录，<br />为下一次练习设定合适的难度。</p>
    </div><div className="workspace-emblem" aria-hidden="true">✚</div></section>
    <div className="section-heading"><h2>我的医生工作台</h2><span>医生专属空间</span></div>
    <button data-app-entry className="home-entry doctor-entry" onClick={() => user ? navigate(APP_HOME) : setLoginOpen(true)} disabled={!ready}>
      <span className="entry-icon" aria-hidden="true">✚</span>
      <span className="entry-copy"><strong>进入医生工作台</strong><span>患者管理 · 训练设置 · 记录查看</span><small>{user ? "继续今天的工作与练习" : "使用医生账号登录或注册"}</small></span>
      <span className="entry-arrow" aria-hidden="true">↗</span>
    </button>
    <section className="home-note"><span aria-hidden="true">▤</span><p>连接同一训练平台，查看关联患者的进展。<br /><strong>设置按患者保存，新的训练会应用最新难度。</strong></p></section>
    <p className="home-footer">用算法的精准，读懂星星的语言</p>
    <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} onSuccess={current => { setUser(current); setLoginOpen(false); navigate(APP_HOME) }} />
  </main>
}
