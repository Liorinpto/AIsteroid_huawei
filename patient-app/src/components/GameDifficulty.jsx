export function GameDifficultyBadge({ config }) {
  if (!config?.difficultyLevel) return null
  return <p className="mb-2 text-center text-xs text-[#6B8BAE]">当前训练：{config.difficultyLabel} · {config.difficultyLevel} 级</p>
}

export function GameLoadState({ error }) {
  return <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#EAF4FF] via-white to-[#EAF4FF]/60 px-6">
    <div className="w-full max-w-md rounded-3xl bg-white/80 p-8 text-center shadow-lg">
      <p role={error ? 'alert' : 'status'} className="text-sm leading-6 text-[#1E3A5F]">{error || '正在准备你的训练…'}</p>
      {error && <p className="mt-2 text-xs leading-6 text-gray-400">暂时无法准备当前难度的训练，请重试。</p>}
      <div className="mt-5 flex justify-center gap-4">
        <a href="/patient/games" className="rounded-full bg-blue-50 px-5 py-2 text-sm text-blue-600">返回训练列表</a>
        {error && <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-[#3B82F6] px-5 py-2 text-sm text-white">重新加载</button>}
      </div>
    </div>
  </div>
}
