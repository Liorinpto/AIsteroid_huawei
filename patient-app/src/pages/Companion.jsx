import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiGet, apiPatch, apiPost } from '../api/client.js'
import { continueTrainingTopic } from '../api/training.js'
import ObservationPanel from '../components/ObservationPanel.jsx'

export default function Companion() {
  const [sessions, setSessions] = useState([])
  const [preferences, setPreferences] = useState(null)
  const [detail, setDetail] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const selection = useRef(0)
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    const counter = selection
    Promise.all([apiGet('/api/companion/timeline'), apiGet('/api/companion/preferences')]).then(([a, b]) => {
      if (active) { setSessions(a.sessions); setPreferences(b.preferences) }
    }).catch(e => { if (active) setMessage(e.message) })
    return () => { active = false; counter.current++ }
  }, [])
  async function action(fn) {
    setBusy(true); setMessage('')
    try { await fn() } catch (e) { setMessage(e.message) } finally { setBusy(false) }
  }
  async function open(id) {
    const current = ++selection.current
    setDetail(null)
    try { const data = await apiGet(`/api/companion/sessions/${id}`); if (selection.current === current) setDetail(data) }
    catch (e) { if (selection.current === current) setMessage(e.message) }
  }
  return <main className="mx-auto min-h-screen max-w-2xl space-y-5 bg-slate-50 p-6 text-slate-800">
    <Link to="/patient" className="text-blue-600">返回患者首页</Link>
    <h1 className="text-2xl font-bold">陪伴记录与记忆</h1>
    {message && <p role="status">{message}</p>}
    {preferences && <form className="space-y-4 rounded-2xl bg-white p-5" onSubmit={e => { e.preventDefault(); void action(async () => {
      await apiPatch('/api/companion/preferences', { memoryEnabled: preferences.memoryEnabled, preferredName: preferences.preferredName, communicationNotes: preferences.communicationNotes }); setMessage('偏好已保存，手机与手表共用。')
    }) }}>
      <h2 className="text-xl font-semibold">交流偏好</h2>
      <label className="block"><input type="checkbox" checked={preferences.memoryEnabled} onChange={e => setPreferences({ ...preferences, memoryEnabled: e.target.checked })} /> 允许跨会话记忆</label>
      <p className="text-sm text-slate-500">关闭后不再使用历史记忆，当前会话也不生成记忆。重新开启对新会话生效；原始对话记录仍保留。</p>
      <label className="block">希望怎样称呼你<input className="block w-full rounded-xl border p-3" maxLength={40} value={preferences.preferredName} onChange={e => setPreferences({ ...preferences, preferredName: e.target.value })} /></label>
      <label className="block">交流偏好<textarea className="block w-full rounded-xl border p-3" placeholder="例如：一次问一个问题，回答简短一点" maxLength={400} value={preferences.communicationNotes} onChange={e => setPreferences({ ...preferences, communicationNotes: e.target.value })} /></label>
      <button disabled={busy} className="rounded-xl bg-blue-600 p-3 text-white">保存偏好</button>
      <button type="button" disabled={busy} className="ml-3 rounded-xl border p-3" onClick={() => {
        if (window.confirm('清除所有跨会话记忆和称呼偏好？原始对话及医生记录仍保留，新会话是否生成记忆由开关决定。')) void action(async () => {
          await apiPost('/api/companion/forget', {}); const p = await apiGet('/api/companion/preferences'); setPreferences(p.preferences)
          const t = await apiGet('/api/companion/timeline'); setSessions(t.sessions); setMessage('历史记忆已清除，原始记录仍保留。')
        })
      }}>清除历史记忆</button>
    </form>}
    <h2 className="text-xl font-semibold">手机与手表 · 最近 50 次</h2>
    {!sessions.length && <p>开始交流后，记录会出现在这里。</p>}
    {sessions.map(s => <article key={s.id} className="space-y-2 rounded-2xl bg-white p-4">
      <p>{s.source === 'WATCH' ? '手表' : '手机'} · {new Date(s.startedAt).toLocaleString('zh-CN')} · {s.status === 'COMPLETED' ? '已结束' : '进行中'}</p>
      <p>{s.topic}</p><p className="text-sm">{s.counts.conversationTurns} 条发言 · {s.counts.gameRuns} 次游戏</p>
      <button className="rounded-xl border p-3" onClick={() => open(s.id)}>查看记录</button>
      {preferences?.memoryEnabled && s.rememberConversation && <button disabled={busy} className="ml-2 rounded-xl border p-3" onClick={() => action(async () => { await continueTrainingTopic(s.id); navigate('/patient/ai-chat') })}>新会话接着聊</button>}
    </article>)}
    {detail && <section className="space-y-4 rounded-2xl bg-white p-5"><h2 className="text-xl font-semibold">对话详情</h2>
      {detail.session.conversationTurns.map(t => <p key={t.id}><strong>{t.role === 'USER' ? '我' : '小星'}：</strong>{t.content}</p>)}
      <ObservationPanel observations={detail.observations} catalog={detail.catalog} />
    </section>}
  </main>
}
