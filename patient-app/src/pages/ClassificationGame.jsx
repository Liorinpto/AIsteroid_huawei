import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AIAvatar from '../components/AIAvatar.jsx'
import ProgressBar from '../components/ProgressBar.jsx'
import RewardPopup from '../components/RewardPopup.jsx'
import SpeechControls from '../components/SpeechControls.jsx'
import GameConversation from '../components/GameConversation.jsx'
import GameVoiceInput from '../components/GameVoiceInput.jsx'
import { GameDifficultyBadge, GameLoadState } from '../components/GameDifficulty.jsx'
import { useGameSpeech } from '../hooks/useGameSpeech.js'
import { useTrainingIdleTracker } from '../hooks/useTrainingIdleTracker.js'
import { finishTrainingSession, recordTrainingAttempt, startTrainingGame } from '../api/training.js'
import { apiGet } from '../api/client.js'

function currentTime() { return Date.now() }

export default function ClassificationGame() {
  const navigate = useNavigate()
  const [training, setTraining] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [completed, setCompleted] = useState({})
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [chatActive, setChatActive] = useState(false)
  const [voiceActive, setVoiceActive] = useState(false)
  const [feedback, setFeedback] = useState('选一个物品，再想一想它属于哪一类。')
  const [showReward, setShowReward] = useState(false)
  const [drag, setDrag] = useState(null)
  const [hoverBasket, setHoverBasket] = useState(null)
  const conversationRef = useRef(null)
  const startPromise = useRef(null)
  const alive = useRef(true)
  const lock = useRef(false)
  const completedRef = useRef({})
  const pointer = useRef(null)
  const suppressClick = useRef(false)
  const startedAt = useRef(new Map())
  const speak = useGameSpeech(conversationRef)
  const run = training?.gameRun
  const questions = run?.questions ?? []
  const categories = run?.config.categories ?? []
  const selected = questions.find((item) => item.id === selectedId)
  const completedCount = Object.keys(completed).length
  const allDone = questions.length > 0 && completedCount === questions.length
  const disabled = busy || leaving || chatActive || voiceActive

  useTrainingIdleTracker(run?.id, {
    conversationRef, questionId: selectedId || undefined,
    paused: disabled || Boolean(drag) || allDone,
  })

  useEffect(() => {
    alive.current = true
    let cancelled = false
    if (!startPromise.current) startPromise.current = startTrainingGame('object-classification')
    startPromise.current.then((value) => {
      if (cancelled) return
      if (!value?.gameRun.questions.length) throw new Error('请先登录患者账号，再开始物品分类训练。')
      startedAt.current = new Map(value.gameRun.questions.map((item) => [item.id, currentTime()]))
      setTraining(value)
    }).catch((failure) => {
      if (!cancelled) setLoadError(failure.message || '训练加载失败')
    })
    return () => { cancelled = true; alive.current = false }
  }, [])

  useEffect(() => {
    if (run?.id) speak('我们一起整理物品吧。把物品放进合适的篮子，也可以先点物品，再点篮子。')
  }, [run?.id, speak])

  useEffect(() => {
    if (!drag) return
    let frame
    const scroll = () => {
      const amount = drag.y > window.innerHeight - 80 ? 9 : drag.y < 80 ? -9 : 0
      if (amount) {
        window.scrollBy(0, amount)
        setHoverBasket(document.elementFromPoint(drag.x, drag.y)?.closest('[data-basket-id]')?.dataset.basketId ?? null)
      }
      frame = window.requestAnimationFrame(scroll)
    }
    frame = window.requestAnimationFrame(scroll)
    return () => window.cancelAnimationFrame(frame)
  }, [drag])

  const choose = (item) => {
    if (disabled || completedRef.current[item.id]) return
    setSelectedId(item.id)
    setError('')
    setFeedback(`已选中${item.label}，请选择一个篮子。`)
  }

  const acceptCorrect = (item, category) => {
    const next = { ...completedRef.current, [item.id]: category.id }
    completedRef.current = next
    setCompleted(next)
    setSelectedId(null)
    const finished = Object.keys(next).length === questions.length
    const text = finished ? '物品都整理好了，谢谢你的帮助！' : `${item.label}放对了，我们继续整理吧。`
    setFeedback(text)
    speak(text)
    if (finished) setShowReward(true)
  }

  const place = async (itemId, categoryId) => {
    if (lock.current || disabled || completedRef.current[itemId]) return
    const item = questions.find((question) => question.id === itemId)
    const category = categories.find((basket) => basket.id === categoryId)
    if (!item || !category) return
    lock.current = true
    setBusy(true)
    setError('')
    setSelectedId(item.id)
    conversationRef.current?.record('user', `把${item.label}放进${category.title}篮子`)
    try {
      const attempt = await recordTrainingAttempt({
        questionId: item.id, answer: category.id,
        responseTimeMs: Math.min(3600000, Math.max(0, currentTime() - startedAt.current.get(item.id))),
      })
      if (!attempt) throw new Error('登录状态已失效，请重新登录后开始训练。')
      if (!alive.current) return
      if (attempt.isCorrect) acceptCorrect(item, category)
      else {
        const text = '再看一看物品的特点，试试另一个篮子吧。'
        setFeedback(text)
        speak(text)
        startedAt.current.set(item.id, currentTime())
      }
    } catch (failure) {
      // A response may be lost after the server saved a successful placement.
      // Recover the snapshot before asking the user to repeat a completed item.
      let recovered = false
      try {
        const { session } = await apiGet(`/api/training/sessions/${training.sessionId}`)
        recovered = Boolean(session.gameRuns.find((game) => game.id === run.id)?.questions.find((question) => question.id === item.id)?.completedAt)
      } catch { /* Keep the item and allow retry when the connection returns. */ }
      if (!alive.current) return
      if (recovered) acceptCorrect(item, category)
      else setError(failure.message || '这次操作未能确认，物品已保留，请再试一次。')
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }

  const basketAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-basket-id]')?.dataset.basketId ?? null
  const startDrag = (event, item) => {
    if (disabled || completedRef.current[item.id] || (event.pointerType === 'mouse' && event.button !== 0)) return
    suppressClick.current = false
    pointer.current = { id: item.id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event) => {
    const active = pointer.current
    if (!active || active.pointerId !== event.pointerId) return
    if (!active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 8) return
    active.moved = true
    setSelectedId(active.id)
    setDrag({ id: active.id, x: event.clientX, y: event.clientY })
    setHoverBasket(basketAt(event.clientX, event.clientY))
  }
  const endDrag = (event, cancelled = false) => {
    const active = pointer.current
    if (!active || active.pointerId !== event.pointerId) return
    pointer.current = null
    setDrag(null)
    setHoverBasket(null)
    if (active.moved) {
      suppressClick.current = true
      const basketId = !cancelled && basketAt(event.clientX, event.clientY)
      if (basketId) void place(active.id, basketId)
    } else if (!cancelled) {
      const item = questions.find((question) => question.id === active.id)
      if (item) choose(item)
    }
  }

  const leave = async () => {
    if (lock.current || disabled) return
    setLeaving(true)
    setError('')
    try {
      await finishTrainingSession({ reason: allDone ? 'GAME_COMPLETE' : 'LEAVE_OBJECT_CLASSIFICATION', gameRunId: run.id })
      navigate('/patient/games')
    } catch (failure) {
      if (alive.current) { setError(failure.message || '训练记录暂未完成保存，请重试'); setLeaving(false) }
    }
  }

  if (loadError || !run) return <GameLoadState error={loadError} />
  const draggedItem = questions.find((item) => item.id === drag?.id)

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#EAF4FF] via-white to-[#EAF4FF]/60">
      <section className="game-stage game-classification" aria-label="训练操作区">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <button type="button" onClick={leave} disabled={disabled} className="rounded-full px-2 py-2 text-sm text-gray-400 transition-colors hover:text-[#3B82F6] disabled:opacity-40">‹ 返回</button>
        <h1 className="text-xl font-bold text-[#3B82F6] sm:text-2xl">物品分类游戏</h1>
        <span className="rounded-full bg-white/80 px-3 py-2 text-sm font-semibold text-amber-500">⭐ {completedCount}</span>
      </header>
      <GameDifficultyBadge config={run.config} />
      <SpeechControls />
      <main className="mx-auto flex w-full max-w-5xl flex-col items-center px-4 pb-10 sm:px-6">
        <div className="mb-6 mt-2 w-full"><ProgressBar label="本次整理" current={completedCount} total={questions.length} /></div>
        {error && <p role="alert" className="mb-4 w-full rounded-2xl bg-orange-50 px-5 py-3 text-sm text-orange-700">{error}</p>}
        <div className="mb-5 w-full rounded-3xl border border-white/60 bg-white/80 px-5 py-5 text-center shadow-sm">
          <p className="text-lg font-bold text-[#1E3A5F]">{allDone ? '小篮子整理好啦！' : '把物品送到合适的小篮子'}</p>
          <p role="status" aria-live="polite" className="mt-2 text-sm text-[#6B8BAE]">{busy ? '正在记录这次分类…' : feedback}</p>
        </div>

        {!allDone && <section aria-label="待分类物品" className="w-full rounded-3xl border border-white/70 bg-white/70 p-4 shadow-lg shadow-blue-100/30 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1E3A5F]">待整理的物品</h2>
            <span className="text-xs text-gray-400">拖动到篮子，或点选物品后再点篮子</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {questions.filter((item) => !completed[item.id]).map((item) => (
              <button key={item.id} type="button" data-question-id={item.id} disabled={disabled} aria-label={`选择${item.label}`} aria-pressed={selectedId === item.id}
                onClick={() => { if (suppressClick.current) { suppressClick.current = false; return } choose(item) }}
                onPointerDown={(event) => startDrag(event, item)} onPointerMove={moveDrag}
                onPointerUp={endDrag} onPointerCancel={(event) => endDrag(event, true)} onLostPointerCapture={(event) => endDrag(event, true)}
                className={`relative flex touch-none select-none flex-col items-center gap-2 rounded-2xl border-2 px-4 py-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400 disabled:cursor-wait disabled:opacity-60 ${selectedId === item.id ? 'border-[#5EA2FF] bg-[#EAF4FF] shadow-sm' : 'border-transparent bg-[#F7FAFF] hover:border-blue-100 hover:bg-white'} ${drag?.id === item.id ? 'opacity-40' : 'cursor-grab active:cursor-grabbing'}`}>
                <img src={item.assetValue} alt="" draggable={false} className="pointer-events-none h-16 w-16 sm:h-20 sm:w-20" />
                <span className="text-sm font-medium text-[#1E3A5F]">{item.label}</span>
                {selectedId === item.id && <span aria-hidden="true" className="absolute right-2 top-2 text-blue-500">✓</span>}
              </button>
            ))}
          </div>
        </section>}

        <section aria-label="分类篮子" className={`mt-6 grid w-full grid-cols-2 gap-3 sm:gap-4 ${categories.length === 3 ? 'md:grid-cols-3' : categories.length === 4 ? 'md:grid-cols-4' : ''}`}>
          {categories.map((category) => {
            const items = questions.filter((item) => completed[item.id] === category.id)
            return <button key={category.id} type="button" data-basket-id={category.id} aria-label={`${category.title}篮子`} disabled={disabled || allDone}
              onClick={() => selected ? void place(selected.id, category.id) : setFeedback('先选一个物品，再选择它的小篮子。')}
              className={`flex min-h-44 flex-col items-center rounded-3xl border-2 bg-white/90 p-4 shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-400 disabled:cursor-default ${hoverBasket === category.id ? 'ring-4 ring-blue-100' : ''}`}
              style={{ borderColor: hoverBasket === category.id ? category.color : `${category.color}40`, backgroundColor: hoverBasket === category.id ? `${category.color}12` : 'rgba(255,255,255,.9)' }}>
              <svg aria-hidden="true" viewBox="0 0 64 48" className="h-10 w-14" fill="none" stroke={category.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M8 17h48l-6 25H14L8 17Z" fill={`${category.color}15`} /><path d="m20 17 9-12m15 12L35 5M23 25l2 10m7-10v10m9-10-2 10" /></svg>
              <span className="mt-2 text-base font-bold text-[#1E3A5F]">{category.title}</span>
              {run.config.showExamples && <span className="mt-2 flex items-center gap-1 text-xs text-gray-400">例如 <img src={category.exampleAsset} alt={category.exampleLabel} className="h-6 w-6" /></span>}
              <span className="mt-3 flex min-h-8 flex-wrap justify-center gap-2">
                {items.length ? items.map((item) => <img key={item.id} src={item.assetValue} alt={item.label} title={item.label} className="h-8 w-8" />) : <span className="text-xs text-gray-400">{selected ? '放进这个篮子' : '等待物品加入'}</span>}
              </span>
              <span className="mt-2 text-xs text-gray-400">已放入 {items.length} 件</span>
            </button>
          })}
        </section>
        <div className="game-mascot"><AIAvatar message={feedback} /></div>
        {allDone ? <div className="mt-8 text-center">
          <p className="text-base text-[#6B8BAE]">这次整理了 {questions.length} 个物品，可以休息一下啦。</p>
          <button type="button" disabled={disabled} onClick={leave} className="mt-5 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#5EA2FF] px-8 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-200/40 disabled:opacity-50">{leaving ? '保存训练中…' : '完成训练并返回'}</button>
        </div> : <GameVoiceInput disabled={chatActive || busy || leaving || Boolean(drag)} onActivity={setVoiceActive} onSend={(text, method = 'ASR') => conversationRef.current?.ask(text, method)} />}
        <p className="text-center text-[11px] text-gray-400">图片：<a className="underline" href="https://github.com/twitter/twemoji" target="_blank" rel="noreferrer">Twemoji · Twitter 及贡献者</a> · <a className="underline" href="/twemoji/ATTRIBUTION.txt" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
      </main>
      {draggedItem && <div aria-hidden="true" className="pointer-events-none fixed z-50 flex h-20 w-20 items-center justify-center rounded-2xl border border-blue-200 bg-white/95 shadow-xl" style={{ left: drag.x - 40, top: drag.y - 40 }}><img src={draggedItem.assetValue} alt="" className="h-14 w-14" /></div>}
      <a className="game-history-link" href="#game-history">查看本次对话记录 ↓</a>
      </section>
      <section id="game-history" className="game-history" aria-label="本次对话记录">
        <a className="text-sm text-blue-500" href="#" onClick={(event) => { event.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>↑ 返回训练</a>
        <GameConversation ref={conversationRef} onActivity={setChatActive} gameRunId={run.id} questionId={selectedId || undefined} context="OBJECT_CLASSIFICATION" />
      </section>
      <RewardPopup show={showReward} onComplete={() => setShowReward(false)} />
    </div>
  )
}
