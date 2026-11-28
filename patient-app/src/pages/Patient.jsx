import { useEffect, useState } from 'react'
import { fetchTrainingSettings } from '../api/training.js'
import { DIFFICULTY_LEVELS, TRAINING_DIFFICULTIES } from '../../shared/trainingDifficulty.js'
import { useNavigate } from 'react-router-dom'

const games = [
  {
    path: '/classification-game', field: 'objectClassificationLevel', emoji: '🧺',
    title: '物品分类游戏', desc: '把物品放进合适的篮子，发现它们的共同特点', color: '#14B8A6',
  },
  {
    path: '/object-game',
    field: 'objectNamingLevel',
    emoji: '🍎',
    title: '物品命名游戏',
    desc: '看图片说出物品名称，锻炼认知与语言能力',
    color: '#3B82F6',
  },
  {
    path: '/color-game',
    field: 'colorLineLevel',
    emoji: '🎨',
    title: '颜色连线游戏',
    desc: '拖拽彩色物品到同色目标上，训练颜色辨识',
    color: '#8B5CF6',
  },
  {
    path: '/emoji-game',
    field: 'emojiMatchLevel',
    emoji: '😊',
    title: '表情匹配游戏',
    desc: '选出与情绪词匹配的表情，提升情绪识别能力',
    color: '#EC4899',
  },
]

function Patient() {
  const navigate = useNavigate()
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    let sequence = 0
    const refresh = async () => {
      const id = ++sequence
      try {
        const data = await fetchTrainingSettings()
        if (!cancelled && id === sequence) { setSettings(data.settings); setError('') }
      } catch {
        if (!cancelled && id === sequence) { setSettings(null); setError('暂时无法读取训练设置，请确认已登录或稍后重试。') }
      }
    }
    refresh()
    const timer = window.setInterval(refresh, 15000)
    window.addEventListener('focus', refresh)
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])

  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-br from-[#EAF4FF] via-white to-[#EAF4FF]/60">
      {/* Top Bar */}
      <div className="flex items-center gap-4 px-6 py-5">
        <button
          onClick={() => navigate('/patient')}
          className="flex items-center gap-1 text-sm text-gray-400 transition-colors hover:text-[#3B82F6]"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          返回
        </button>
        <h1 className="flex-1 text-center text-2xl font-bold text-[#3B82F6]">训练游戏</h1>
        <div className="w-[88px]" />
      </div>

      {/* Cards */}
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-6 px-4 pb-16">
        {error && <p role="status" className="text-center text-xs text-orange-700">{error}</p>}
        {settings && <p className="text-center text-xs text-[#6B8BAE]">训练难度已同步，开始游戏时使用最新设置</p>}
        {games.map((g) => (
          <button
            key={g.path}
            onClick={() => navigate(g.path)}
            className="group w-full rounded-3xl border border-white/40 bg-white/70 p-7 shadow-lg backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl"
          >
            <div className="flex items-center gap-5">
              {/* Emoji icon */}
              <div
                className="flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-2xl text-4xl shadow-md"
                style={{ backgroundColor: `${g.color}15` }}
              >
                {g.emoji}
              </div>

              {/* Text */}
              <div className="flex-1 text-left">
                <h2 className="text-2xl font-bold text-[#1E3A5F]">{g.title}</h2>
                <p className="mt-1 text-base text-gray-500">{g.desc}</p>
                {settings && <>
                  <span className="mt-3 inline-flex rounded-full bg-white px-3 py-1 text-xs font-medium shadow-sm" style={{ color: g.color }}>{settings[g.field]} 级 · {DIFFICULTY_LEVELS[settings[g.field] - 1]}</span>
                  <p className="mt-2 text-xs text-gray-400">{TRAINING_DIFFICULTIES.find((game) => game.field === g.field).descriptions[settings[g.field] - 1]}</p>
                </>}
              </div>

              {/* Arrow */}
              <svg
                className="h-6 w-6 flex-shrink-0 text-gray-300 transition-all group-hover:translate-x-1 group-hover:text-[#3B82F6]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </div>
          </button>
        ))}
      </main>
    </div>
  )
}

export default Patient
