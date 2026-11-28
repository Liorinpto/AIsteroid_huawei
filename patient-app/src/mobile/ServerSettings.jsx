import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { NativeCookies } from './harmony.js'
import { allowLocalHttp, getServerUrl, normalizeServerUrl, saveServerUrl } from './serverConfig.js'
import { apiFetch, isHarmony } from './transport.js'
import { clearActiveTrainingSession } from '../api/training.js'

export default function ServerSettings({ firstRun = false }) {
  const navigate = useNavigate()
  const [address, setAddress] = useState(getServerUrl)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [tested, setTested] = useState('')
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function testConnection(event) {
    event.preventDefault()
    setMessage('')
    setTested('')
    let base
    try { base = normalizeServerUrl(address, allowLocalHttp) } catch (error) { setMessage(error.message); return }
    setBusy(true)
    controller.current?.abort()
    controller.current = new AbortController()
    try {
      const response = await apiFetch('/api/health', { timeout: 10000, signal: controller.current.signal }, base)
      const data = await response.json()
      if (!response.ok || data.status !== 'ok' || data.service !== 'aisteriod-server') throw new Error('该地址不是可用的 AIsteriod 服务器。')
      setTested(base)
      setMessage('连接成功，可以保存并开始使用。')
    } catch (error) {
      if (error.name !== 'AbortError') setMessage(error.message || '连接失败，请检查服务器地址。')
    } finally { setBusy(false) }
  }

  async function save() {
    if (!tested || busy) return
    setBusy(true)
    try {
      const previous = getServerUrl()
      if (previous !== tested) {
        // Switching environments must not reuse a session or training ID.
        if (isHarmony) await NativeCookies.clearAllCookies()
        clearActiveTrainingSession()
      }
      saveServerUrl(tested)
      window.history.replaceState(null, '', window.location.pathname + '#/')
      window.location.reload()
    } catch (error) { setMessage(error.message || '保存失败，请重试。'); setBusy(false) }
  }

  return <main className="connection-page">
    {!firstRun && <button className="text-blue-600" onClick={() => navigate('/')}>‹ 返回首页</button>}
    <div className="connection-mark" aria-hidden="true">✦</div>
    <p className="eyebrow">星语相伴·患者端</p>
    <h1>{firstRun ? '连接你的训练空间' : '连接设置'}</h1>
    <p className="connection-intro">连接后即可登录账号，同步训练记录与医生设置。</p>
    <form onSubmit={testConnection} className="connection-card">
      <label htmlFor="server-address">服务器地址</label>
      <input id="server-address" type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck="false" placeholder="https://api.example.com" value={address} disabled={busy} onChange={(event) => { setAddress(event.target.value); setTested(''); setMessage('') }} />
      <p className="text-sm text-slate-500">请填写管理员提供的地址。</p>
      <button className="mobile-primary" disabled={busy || !address.trim()}>{busy ? '正在连接…' : '测试连接'}</button>
      {message && <p role="status" className={tested ? 'text-sm text-emerald-700' : 'text-sm text-amber-800'}>{message}</p>}
      {tested && <button type="button" className="mobile-primary" disabled={busy} onClick={save}>保存并进入</button>}
    </form>
    {allowLocalHttp && <aside className="connection-help">
      <h2>连接测试电脑</h2>
      <p>手机与电脑连接同一 Wi-Fi，填写电脑的局域网地址和端口，例如 http://192.168.1.10:3001。</p>
      <p>鸿蒙真机或模拟器请使用能够访问的电脑局域网 IP。手机上的 localhost 指向手机自身。</p>
    </aside>}
    {!firstRun && getServerUrl() && <p className="mt-6 break-all text-sm text-slate-500">当前服务器：{getServerUrl()}</p>}
  </main>
}
