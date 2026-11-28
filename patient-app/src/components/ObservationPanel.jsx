const states = { VALID: '有效', NOT_WORN: '未佩戴', NO_READING: '暂无读数', UNSUPPORTED: '设备未开放', PERMISSION_DENIED: '未授权', ERROR: '采集失败' }
export default function ObservationPanel({ observations = [], catalog = [] }) {
  const names = Object.fromEntries(catalog.map(m => [m.metric, m.label]))
  const segments = [...new Set(observations.filter(s => s.metric === 'STEPS').map(s => s.segmentId))]
  const hearts = observations.filter(s => s.metric === 'HEART_RATE')
  const valid = hearts.filter(s => s.status === 'VALID' && s.value != null)
  return <section className="space-y-3">
    <h3 className="font-semibold">体征与活动记录</h3>
    <p className="text-sm text-slate-500">数据仅作交流背景。缺少读数不代表异常；步数按采集段累计，不是今日步数，不能据此判断焦虑或静息状态。</p>
    {valid.length > 0 && <p>有效心率 {valid.length} 条 · {Math.min(...valid.map(s => s.value))}–{Math.max(...valid.map(s => s.value))} 次/分</p>}
    {!observations.length && <p>本次暂无上传的体征记录，仍可正常聊天。</p>}
    <ul className="max-h-80 space-y-2 overflow-auto">{observations.map(s => <li key={`${s.metric}-${s.id}`} className="rounded-xl border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><strong>{names[s.metric] || s.metric}{s.metric === 'STEPS' && ` · 第 ${segments.indexOf(s.segmentId) + 1} 段`}</strong><time className="text-xs text-slate-500">{new Date(s.measuredAt).toLocaleTimeString('zh-CN')}</time></div>
      <div className="mt-1 flex justify-between gap-3"><span>{s.status !== 'VALID' ? '—' : s.metric === 'WEAR_STATE' ? s.value === 1 ? '已佩戴' : '未佩戴' : `${s.value} ${s.unit === 'count' ? '步' : s.unit === 'bpm' ? '次/分' : s.unit}`}</span><span className="text-sm text-slate-500">{states[s.status] || s.status}</span></div>
    </li>)}</ul>
    <details><summary>更多指标的接入条件</summary><p className="text-sm">已实现采集仍需在具体型号上验证。以下指标当前未采集：</p>{catalog.filter(m => !m.enabled).map(m => <p className="text-sm" key={m.metric}>{m.label}：{m.reason}</p>)}</details>
  </section>
}
