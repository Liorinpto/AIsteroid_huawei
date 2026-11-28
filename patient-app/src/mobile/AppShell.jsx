import { APP_NAME } from '../app/config.js'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { NativeApp, Network } from './harmony.js'
import { cancelSpeech } from '../api/speech.js'
import { NativeVoice } from './nativeVoice.js'
import { isHarmony } from './transport.js'
import { getServerUrl } from './serverConfig.js'
import ServerSettings from './ServerSettings.jsx'

export default function AppShell({ children }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [connected, setConnected] = useState(navigator.onLine)
  const [exitOpen, setExitOpen] = useState(false)
  const needsSetup = isHarmony && !getServerUrl()
  const dock = !needsSetup && ['/', '/patient', '/patient/games', '/settings'].includes(location.pathname)

  useEffect(() => {
    let disposed = false
    const handles = []
    function keep(promise) {
      void promise.then((handle) => disposed ? handle.remove() : handles.push(handle)).catch(() => {})
    }
    void Network.getStatus().then((status) => { if (!disposed) setConnected(status.connected) }).catch(() => {})
    keep(Network.addListener('networkStatusChange', (status) => setConnected(status.connected)))
    if (isHarmony) {
      keep(NativeApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          cancelSpeech()
          window.dispatchEvent(new Event('app-pause'))
          void NativeVoice.abort({}).catch(() => {})
        }
      }))
      keep(NativeApp.addListener('backButton', () => {
        if (exitOpen) { setExitOpen(false); return }
        if (document.querySelector('[data-mobile-dialog]')) {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
          return
        }
        if (document.activeElement?.matches('input,textarea')) { document.activeElement.blur(); return }
        if (needsSetup || location.pathname === '/') { setExitOpen((open) => !open); return }
        if (window.history.state?.idx > 0) navigate(-1)
        else navigate('/', { replace: true })
      }))
    }
    return () => { disposed = true; handles.forEach((handle) => { void handle.remove() }) }
  }, [location.pathname, navigate, needsSetup, exitOpen])

  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])

  return <div className={dock ? 'app-shell with-dock' : 'app-shell'}>
    {!connected && <div className="connection-banner" role="status">网络已断开，请连接网络后重试。未提交的内容请保留。</div>}
    {needsSetup ? <ServerSettings firstRun /> : children}
    {dock && <nav className="mobile-dock" aria-label="应用导航">
      <Link to="/" aria-current={location.pathname === '/' ? 'page' : undefined}><span aria-hidden="true">⌂</span>首页</Link>
      <Link to="/settings" aria-current={location.pathname === '/settings' ? 'page' : undefined}><span aria-hidden="true">⚙</span>连接设置</Link>
    </nav>}
    {exitOpen && <div className="mobile-dialog-backdrop" role="presentation">
      <section className="mobile-dialog" data-mobile-dialog role="dialog" aria-modal="true" aria-labelledby="exit-title">
        <h2 id="exit-title">退出{APP_NAME}？</h2>
        <p>已保存的训练记录会保留。未提交的输入不会自动保存。</p>
        <div className="flex gap-3">
          <button className="mobile-secondary" onClick={() => setExitOpen(false)}>继续使用</button>
          <button className="mobile-primary" onClick={() => { cancelSpeech(); void NativeApp.exitApp() }}>退出应用</button>
        </div>
      </section>
    </div>}
  </div>
}
