import { useEffect, useRef, useState } from 'react'
import DoctorHeader from '../components/DoctorHeader.jsx'
import { fetchDoctorPatients, fetchDoctorTrainingSettings, updateDoctorTrainingSettings } from '../api/doctor.js'
import { DIFFICULTY_LEVELS, TRAINING_DIFFICULTIES } from '../../shared/trainingDifficulty.js'

function DifficultyEditor({ patient, onDirtyChange, onSavingChange }) {
  const [settings, setSettings] = useState(null)
  const [saved, setSaved] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)
  const alive = useRef(true)
  const dirty = settings && saved && TRAINING_DIFFICULTIES.some(({ field }) => settings[field] !== saved[field])

  useEffect(() => {
    alive.current = true
    let cancelled = false
    fetchDoctorTrainingSettings(patient.id).then(({ settings: value }) => {
      if (cancelled) return
      setSettings(value)
      setSaved(value)
      setError('')
    }).catch((failure) => {
      if (!cancelled) setError(failure.message || '难度设置读取失败，请重试')
    })
    return () => { cancelled = true; alive.current = false }
  }, [patient.id, retry])

  useEffect(() => {
    onDirtyChange(Boolean(dirty))
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])

  const save = async () => {
    if (!dirty || saving) return
    setSaving(true)
    onSavingChange(true)
    setError('')
    setMessage('')
    try {
      const payload = Object.fromEntries(TRAINING_DIFFICULTIES.map(({ field }) => [field, settings[field]]))
      const { settings: value } = await updateDoctorTrainingSettings(patient.id, payload)
      if (!alive.current) return
      setSettings(value)
      setSaved(value)
      setMessage('已保存，患者下次进入游戏时将使用新的难度。')
    } catch (failure) {
      if (alive.current) setError(failure.message || '保存失败，调整已保留，请重试')
    } finally {
      if (alive.current) setSaving(false)
      onSavingChange(false)
    }
  }

  return (
    <section className="w-full min-w-0 flex-1 rounded-3xl border border-white/60 bg-white/80 p-5 shadow-lg shadow-blue-100/40 sm:p-8" aria-label={`${patient.displayName}的训练难度`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-50 pb-5">
        <div>
          <p className="text-xs font-medium tracking-widest text-gray-400">当前患者</p>
          <h2 className="mt-1 text-xl font-bold text-[#1E3A5F]">{patient.displayName}</h2>
          <p className="mt-1 text-xs text-gray-400">{patient.username}</p>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-xs ${dirty ? 'bg-amber-50 text-amber-700' : 'bg-[#EAF4FF] text-[#3B82F6]'}`}>
          {dirty ? '有未保存的调整' : saved?.updatedAt ? '已同步设置' : '默认入门难度'}
        </span>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</p>}
      {!settings ? (
        <div className="py-16 text-center text-sm text-gray-400">
          {error ? <button type="button" onClick={() => { setError(''); setRetry((value) => value + 1) }} className="rounded-full bg-blue-50 px-5 py-2 text-blue-600">重新读取</button> : '正在读取训练设置…'}
        </div>
      ) : (
        <>
          <div className="mt-6 space-y-5">
            {TRAINING_DIFFICULTIES.map((game) => {
              const level = settings[game.field]
              return (
                <div key={game.code} className="rounded-2xl border border-gray-100 bg-[#F7FAFF]/70 p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor={game.field} className="flex items-center gap-3 font-semibold text-[#1E3A5F]">
                      <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-xl text-xl" style={{ backgroundColor: `${game.color}12` }}>{game.emoji}</span>
                      {game.title}
                    </label>
                    <span className="whitespace-nowrap rounded-full bg-white px-3 py-1 text-xs font-medium shadow-sm" style={{ color: game.color }}>{level} 级 · {DIFFICULTY_LEVELS[level - 1]}</span>
                  </div>
                  <div className="mt-5 px-1">
                    <input
                      id={game.field} type="range" min="1" max="4" step="1" value={level} disabled={saving}
                      aria-valuetext={`${level}级，${DIFFICULTY_LEVELS[level - 1]}`} aria-describedby={`${game.field}-description`}
                      onChange={(event) => { setSettings({ ...settings, [game.field]: Number(event.target.value) }); setMessage('') }}
                      className="difficulty-slider w-full disabled:cursor-wait disabled:opacity-60"
                      style={{ '--slider-color': game.color, '--slider-progress': `${(level - 1) / 3 * 100}%` }}
                    />
                    <div className="mt-2 flex justify-between text-xs" aria-hidden="true">
                      {DIFFICULTY_LEVELS.map((label, index) => <span key={label} className={level === index + 1 ? 'font-semibold text-[#1E3A5F]' : 'text-gray-400'}>{label}</span>)}
                    </div>
                  </div>
                  <p id={`${game.field}-description`} className="mt-4 text-sm text-gray-500">{game.descriptions[level - 1]}</p>
                </div>
              )
            })}
          </div>
          <div className="mt-6 rounded-2xl bg-[#EAF4FF]/60 px-4 py-3 text-xs leading-6 text-[#6B8BAE]">
            每个游戏可独立调整。保存后，下次进入游戏时生效；正在进行的训练保持当前难度。
          </div>
          {message && <p role="status" className="mt-4 text-sm text-emerald-600">{message}</p>}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-gray-400">{saved.updatedAt ? `上次保存：${new Date(saved.updatedAt).toLocaleString('zh-CN')}` : '尚未调整，四个游戏均使用 1 级'}</p>
            <div className="flex gap-3">
              <button type="button" disabled={!dirty || saving} onClick={() => { setSettings(saved); setMessage(''); setError('') }} className="rounded-full border border-gray-200 bg-white px-5 py-2.5 text-sm text-gray-500 disabled:opacity-40">撤销调整</button>
              <button type="button" disabled={!dirty || saving} onClick={save} className="rounded-full bg-gradient-to-r from-[#3B82F6] to-[#5EA2FF] px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#3B82F6]/20 disabled:cursor-not-allowed disabled:opacity-40">{saving ? '保存中…' : '保存设置'}</button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

export default function DoctorDifficulty() {
  const [keyword, setKeyword] = useState('')
  const [patients, setPatients] = useState([])
  const [page, setPage] = useState({ total: 0, nextCursor: null })
  const [selected, setSelected] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)
  const requestId = useRef(0)

  useEffect(() => {
    const id = ++requestId.current
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const data = await fetchDoctorPatients({ q: keyword.trim() || undefined, limit: 50 })
        if (id !== requestId.current) return
        setPatients(data.patients)
        setPage(data.page)
        setSelected((current) => current ?? data.patients[0] ?? null)
      } catch (failure) {
        if (id === requestId.current) setError(failure.message || '患者列表读取失败')
      } finally {
        if (id === requestId.current) setLoading(false)
      }
    }, 250)
    return () => { window.clearTimeout(timer); requestId.current = id + 1 }
  }, [keyword, retry])

  const loadMore = async () => {
    const id = requestId.current
    setLoadingMore(true)
    try {
      const data = await fetchDoctorPatients({ q: keyword.trim() || undefined, cursor: page.nextCursor, limit: 50 })
      if (id !== requestId.current) return
      setPatients((current) => [...current, ...data.patients])
      setPage(data.page)
    } catch (failure) {
      if (id === requestId.current) setError(failure.message || '更多患者读取失败')
    } finally { setLoadingMore(false) }
  }

  const selectPatient = (patient) => {
    if (saving || selected?.id === patient.id) return
    if (dirty && !window.confirm('当前调整尚未保存，切换患者会放弃这些调整。是否继续？')) return
    setSelected(patient)
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-br from-[#EAF4FF] via-white to-[#EAF4FF]/60">
      <DoctorHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6">
        <h1 className="text-2xl font-bold text-[#1E3A5F]">训练难度设置</h1>
        <p className="mt-2 text-sm text-gray-400">为每位患者安排合适的训练，从熟悉的开始，按自己的节奏前进</p>
        <div className="mt-7 flex flex-col items-start gap-6 lg:flex-row">
          <aside className="w-full shrink-0 rounded-3xl border border-white/60 bg-white/80 p-5 shadow-sm lg:w-64" aria-label="选择患者">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-[#1E3A5F]">选择患者</h2>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-500">{page.total} 人</span>
            </div>
            <input aria-label="搜索患者" value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索姓名或用户名…" className="mt-4 w-full rounded-xl border border-gray-100 bg-[#F7FAFF] px-3 py-2.5 text-sm text-[#1E3A5F] outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100" />
            {error && <div role="alert" className="mt-3 text-xs text-red-500">{error}<button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 underline">重试</button></div>}
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto lg:max-h-[520px]">
              {loading ? <p className="py-8 text-center text-sm text-gray-400">正在读取…</p> : patients.map((patient) => (
                <button key={patient.id} type="button" disabled={saving} aria-pressed={selected?.id === patient.id} onClick={() => selectPatient(patient)} className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors disabled:opacity-60 ${selected?.id === patient.id ? 'border-blue-200 bg-[#EAF4FF]' : 'border-transparent hover:bg-[#F7FAFF]'}`}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold text-[#3B82F6] shadow-sm">{patient.displayName.slice(0, 1)}</span>
                  <span className="min-w-0"><span className="block truncate text-sm font-medium text-[#1E3A5F]">{patient.displayName}</span><span className="block truncate text-xs text-gray-400">{patient.username}</span></span>
                  {selected?.id === patient.id && <span aria-hidden="true" className="ml-auto text-blue-500">✓</span>}
                </button>
              ))}
              {!loading && !patients.length && <p className="py-8 text-center text-sm text-gray-400">{keyword ? '没有找到匹配的患者' : '暂无已关联患者'}</p>}
            </div>
            {page.nextCursor && !loading && <button type="button" onClick={loadMore} disabled={loadingMore} className="mt-3 w-full rounded-full bg-blue-50 py-2 text-xs text-blue-600">{loadingMore ? '读取中…' : '加载更多'}</button>}
          </aside>
          {selected ? <DifficultyEditor key={selected.id} patient={selected} onDirtyChange={setDirty} onSavingChange={setSaving} /> : <div className="w-full rounded-3xl border border-white/60 bg-white/70 px-6 py-24 text-center text-sm text-gray-400">{loading ? '正在准备训练设置…' : '请先在患者病历管理中关联患者，再设置训练难度。'}</div>}
        </div>
      </main>
    </div>
  )
}
