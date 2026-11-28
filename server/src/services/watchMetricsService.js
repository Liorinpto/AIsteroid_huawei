import { z } from 'zod'
import prisma from '../db/prisma.js'

// Only implemented collectors may upload. Catalog entries are not compatibility claims.
export const metricCatalog = [
  { metric: 'HEART_RATE', label: '心率', unit: 'bpm', route: 'SENSOR_SERVICE', enabled: true },
  { metric: 'WEAR_STATE', label: '佩戴状态', unit: 'state', route: 'SENSOR_SERVICE', enabled: true },
  { metric: 'STEPS', label: '本段采集步数', unit: 'count', route: 'SENSOR_SERVICE', enabled: true },
  { metric: 'STEP_DETECTION', label: '迈步事件', unit: 'event', route: 'SENSOR_SERVICE', enabled: false, reason: '接口存在，当前未接入独立事件采集' },
  ...[
    ['SPO2', '血氧', '%'], ['SKIN_TEMPERATURE', '皮肤温度', '°C'],
    ['BODY_TEMPERATURE', '体温', '°C'], ['RESTING_HEART_RATE', '静息心率', 'bpm'],
    ['STRESS', '压力', 'score'], ['HRV', '心率变异性', 'ms'],
    ['RESPIRATORY_RATE', '呼吸率', 'breaths/min'], ['SLEEP', '睡眠记录', 'record'], ['ECG', '心电记录', 'record'],
  ].map(([metric, label, unit]) => ({ metric, label, unit, route: 'HEALTH_SERVICE_KIT', enabled: false,
    reason: '需开通服务、申请对应数据权限并验证设备；当前尚未接入，不代表实时采样能力' })),
]
export const metricSampleSchema = z.object({
  clientSampleId: z.string().min(1).max(96).regex(/^[a-zA-Z0-9._:-]+$/),
  metric: z.enum(['WEAR_STATE', 'STEPS']),
  measuredAt: z.iso.datetime(),
  value: z.number().finite().nullable(),
  unit: z.enum(['state', 'count', 'event']),
  status: z.enum(['VALID', 'NO_READING', 'PERMISSION_DENIED', 'UNSUPPORTED', 'ERROR']),
  source: z.literal('SENSOR_SERVICE'),
  segmentId: z.string().min(1).max(96).optional(),
}).strict().superRefine((s, ctx) => {
  const expected = { WEAR_STATE: 'state', STEPS: 'count', STEP_DETECTION: 'event' }[s.metric]
  if (s.unit !== expected || (s.status === 'VALID') !== (s.value !== null)) ctx.addIssue({ code: 'custom', message: '单位或有效性不一致' })
  if (s.metric === 'STEPS' && (!s.segmentId || (s.value !== null && (!Number.isInteger(s.value) || s.value < 0 || s.value > 1000000)))) ctx.addIssue({ code: 'custom', message: '步数须为非负整数并注明采集段' })
  if (s.metric !== 'STEPS' && s.value !== null && ![0, 1].includes(s.value)) ctx.addIssue({ code: 'custom', message: '状态值只能为 0 或 1' })
})
export async function recordWatchMetrics(sessionId, samples) {
  return prisma.$transaction(async tx => {
    const session = await tx.trainingSession.findUniqueOrThrow({ where: { id: sessionId } })
    for (const sample of samples) {
      const time = new Date(sample.measuredAt)
      if (time < session.startedAt || time > new Date(Date.now() + 30000) || (session.endedAt && time > session.endedAt)) {
        throw Object.assign(new Error('采集时间不在会话期间'), { status: 400, code: 'INVALID_SAMPLE_TIME' })
      }
      await tx.watchMetricSample.upsert({ where: { sessionId_clientSampleId: { sessionId, clientSampleId: sample.clientSampleId } },
        update: {}, create: { ...sample, measuredAt: time, sessionId } })
    }
  })
}
export async function getWatchObservations(sessionId) {
  const [heart, metrics] = await Promise.all([
    prisma.watchHeartSample.findMany({ where: { sessionId }, orderBy: { measuredAt: 'asc' } }),
    prisma.watchMetricSample.findMany({ where: { sessionId }, orderBy: { measuredAt: 'asc' } }),
  ])
  return [...heart.map(s => ({ ...s, metric: 'HEART_RATE', value: s.bpm, unit: 'bpm', source: 'SENSOR_SERVICE' })), ...metrics]
    .sort((a, b) => a.measuredAt - b.measuredAt)
}
