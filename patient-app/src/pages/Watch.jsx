import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost } from '../api/client.js'

import ObservationPanel from '../components/ObservationPanel.jsx'

const time = value => new Date(value).toLocaleString('zh-CN')
export default function Watch() {
  const [code, setCode] = useState('')
  const [devices, setDevices] = useState([])
  const [sessions, setSessions] = useState([])
  const [detail, setDetail] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const selection = useRef(0)
  async function refresh() {
    const [d, s] = await Promise.all([apiGet('/api/watch/phone/devices'), apiGet('/api/watch/phone/sessions')])
    setDevices(d.devices); setSessions(s.sessions)
  }
  useEffect(() => {
    let active = true
    const counter = selection
    Promise.all([apiGet('/api/watch/phone/devices'), apiGet('/api/watch/phone/sessions')]).then(([d, s]) => {
      if (active) { setDevices(d.devices); setSessions(s.sessions) }
    }).catch(e => { if (active) setMessage(e.message) })
    return () => { active = false; counter.current++ }
  }, [])
  async function action(fn) {
    setBusy(true); setMessage('')
    try { await fn() } catch (e) { setMessage(e.message) } finally { setBusy(false) }
  }
  async function open(id) {
    const generation = ++selection.current
    setDetail(null)
    try {
      const data = await apiGet(`/api/watch/phone/sessions/${id}`)
      if (generation === selection.current) setDetail(data)
    } catch (e) { if (generation === selection.current) setMessage(e.message) }
  }
  return <main className="mx-auto min-h-screen max-w-2xl space-y-6 bg-slate-50 p-6 text-slate-800">
    <Link to="/patient" className="text-blue-600">返回患者首页</Link>
    <h1 className="text-2xl font-bold">我的手表</h1>
    <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-xl font-semibold">绑定 AIsteroid 手表</h2>
      <p>在手表打开 App，输入屏幕上的 8 位绑定码，将其关联到当前患者账号。</p>
      <form onSubmit={e => { e.preventDefault(); void action(async () => {
        await apiPost('/api/watch/phone/confirm', { code: code.trim().toUpperCase() })
        setCode(''); setMessage('已确认，请在手表上检查绑定；成功后刷新设备列表。'); await refresh()
      }) }} className="flex flex-wrap gap-3">
        <input aria-label="手表绑定码" value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={8} pattern="[A-Fa-f0-9]{8}" required className="min-w-0 rounded-xl border p-3" placeholder="8 位绑定码" />
        <button disabled={busy} className="rounded-xl bg-blue-600 p-3 text-white">确认绑定</button>
      </form>
    </section>
    {message && <p role="status">{message}</p>}
    <button disabled={busy} onClick={() => action(refresh)} className="rounded-xl border bg-white p-3">刷新设备与记录</button>
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">已绑定设备</h2>
      {!devices.length && <p>暂无已绑定设备</p>}
      {devices.map(d => <div key={d.id} className="rounded-2xl bg-white p-4">
        <strong>{d.name}</strong><p>最近联网：{time(d.lastSeenAt)}</p>
        <p>凭证有效至：{time(d.expiresAt)}</p>
        <button disabled={busy} onClick={() => action(async () => { await apiPost(`/api/watch/phone/devices/${d.id}/revoke`, {}); await refresh() })} className="mt-2 rounded-xl border p-3">解除绑定</button>
      </div>)}
    </section>
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">手表对话 · 最近 30 次</h2>
      {!sessions.length && <p>完成手表对话后，在这里查看记录。</p>}
      {sessions.map(s => <button key={s.id} onClick={() => open(s.id)} className="block w-full rounded-2xl bg-white p-4 text-left">
        {time(s.startedAt)} · {s.status === 'COMPLETED' ? '已结束' : '进行中 / 待结束'}
      </button>)}
    </section>
    {detail && <section className="space-y-4 rounded-2xl bg-white p-5">
      <h2 className="text-xl font-semibold">对话与体征</h2>
      {detail.session.status !== 'COMPLETED' && <button disabled={busy} className="rounded-xl border p-3" onClick={() => action(async () => {
        const id = detail.session.id
        await apiPost(`/api/watch/phone/sessions/${id}/finish`, {})
        await refresh(); await open(id)
      })}>结束这次手表会话</button>}
      {detail.session.conversationTurns.map(t => <p key={t.id}><span className="text-sm text-slate-500">{time(t.createdAt)}</span><br /><strong>{t.role === 'USER' ? '我' : '小星'}：</strong>{t.content}</p>)}
      <ObservationPanel observations={detail.observations} catalog={detail.catalog} />
    </section>}
  </main>
}
