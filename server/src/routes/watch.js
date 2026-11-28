import { Router } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import prisma from '../db/prisma.js'
import { loadAuthentication, requireRole } from '../middleware/auth.js'
import { createOriginGuard } from '../middleware/originGuard.js'
import { createSessionInteraction, cancelSessionInteraction } from '../services/aiInteractionService.js'
import { metricSampleSchema, metricCatalog, recordWatchMetrics, getWatchObservations } from '../services/watchMetricsService.js'
import { continuationMemory, getCompanionPreferences } from '../services/companionService.js'
import { finalizeTrainingSession, getTrainingSession } from '../services/trainingService.js'

const hash = (value) => createHash('sha256').update(value).digest('hex')
const id = z.string().min(1).max(96).regex(/^[a-zA-Z0-9._:-]+$/)
export const sampleSchema = z.object({
  clientSampleId: id,
  measuredAt: z.iso.datetime(),
  status: z.enum(['VALID', 'NOT_WORN', 'NO_READING', 'PERMISSION_DENIED', 'UNSUPPORTED']),
  bpm: z.number().int().min(1).max(300).nullable(),
  wearState: z.enum(['WORN', 'NOT_WORN', 'UNKNOWN']),
  activity: z.enum(['UNKNOWN', 'RESTING', 'ACTIVE']).default('UNKNOWN'),
}).strict().refine(s => (s.status === 'VALID') === (s.bpm !== null), '仅有效读数可含心率')
  .refine(s => s.status !== 'VALID' || s.wearState !== 'NOT_WORN', '未佩戴时不能提交有效心率')
  .refine(s => (s.status === 'NOT_WORN') === (s.wearState === 'NOT_WORN'), '佩戴状态不一致')

function fail(status, message) { throw Object.assign(new Error(message), { status, code: 'WATCH_ERROR' }) }
function parse(schema, body) {
  const result = schema.safeParse(body)
  if (!result.success) fail(400, '请求参数无效')
  return result.data
}
const wrap = fn => async (req, res, next) => { try { await fn(req, res) } catch (e) { next(e) } }
async function finishWatchSession(user, sessionId) {
  await finalizeTrainingSession(user, sessionId)
  const memory = await prisma.sessionConversationMemory.findUnique({ where: { sessionId } })
  const session = await prisma.trainingSession.findUnique({ where: { id: sessionId } })
  if (session.rememberConversation && memory?.status !== 'READY') fail(502, '对话已保存，但记忆生成失败，请重试结束会话')
}

export function createWatchRouter({ allowedOrigins }) {
  const router = Router()
  router.use(createOriginGuard(allowedOrigins))
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  const publicLimit = rateLimit({ windowMs: 600_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false })
  router.post('/pairings', publicLimit, wrap(async (req, res) => {
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(40) }).strict(), req.body)
    const secret = randomBytes(32).toString('hex')
    const pairing = await prisma.watchPairing.create({ data: {
      code: randomBytes(4).toString('hex').toUpperCase(), secretHash: hash(secret), name,
      expiresAt: new Date(Date.now() + 600_000),
    } })
    res.status(201).json({ code: pairing.code, secret, expiresAt: pairing.expiresAt })
  }))
  router.post('/pairings/poll', publicLimit, wrap(async (req, res) => {
    const { secret } = parse(z.object({ secret: z.string().regex(/^[a-f0-9]{64}$/) }).strict(), req.body)
    const result = await prisma.$transaction(async tx => {
      const pairing = await tx.watchPairing.findUnique({ where: { secretHash: hash(secret) } })
      if (!pairing || pairing.expiresAt <= new Date()) fail(410, '绑定码已过期，请重新生成')
      if (!pairing.userId) return { status: 'PENDING' }
      // Derive a separate device token; polling can recover a lost response without rotating it.
      const token = hash(`watch-device:${secret}`)
      if (!pairing.deviceId) {
        const device = await tx.watchDevice.create({ data: { userId: pairing.userId, name: pairing.name,
          tokenHash: hash(token), expiresAt: new Date(Date.now() + 90 * 86400_000) } })
        await tx.watchPairing.update({ where: { id: pairing.id }, data: { deviceId: device.id } })
      }
      return { status: 'BOUND', token }
    })
    res.json(result)
  }))

  // Phone endpoints accept only the existing patient login cookie.
  router.use('/phone', loadAuthentication, requireRole('PATIENT'))
  router.post('/phone/confirm', publicLimit, wrap(async (req, res) => {
    const { code } = parse(z.object({ code: z.string().regex(/^[A-F0-9]{8}$/) }).strict(), req.body)
    const updated = await prisma.watchPairing.updateMany({ where: { code, userId: null, expiresAt: { gt: new Date() } }, data: { userId: req.auth.user.id } })
    if (!updated.count) fail(409, '绑定码无效、已确认或已过期')
    res.json({ confirmed: true })
  }))
  router.get('/phone/devices', wrap(async (req, res) => {
    const devices = await prisma.watchDevice.findMany({ where: { userId: req.auth.user.id, revokedAt: null },
      select: { id: true, name: true, lastSeenAt: true, expiresAt: true }, orderBy: { createdAt: 'desc' } })
    res.json({ devices })
  }))
  router.post('/phone/devices/:id/revoke', wrap(async (req, res) => {
    await prisma.watchDevice.updateMany({ where: { id: req.params.id, userId: req.auth.user.id }, data: { revokedAt: new Date() } })
    res.status(204).end()
  }))
  router.get('/phone/sessions', wrap(async (req, res) => {
    const records = await prisma.watchSession.findMany({ where: { session: { userId: req.auth.user.id } },
      include: { session: true }, orderBy: { session: { startedAt: 'desc' } }, take: 30 })
    res.json({ sessions: records.map(r => ({ id: r.sessionId, startedAt: r.session.startedAt, endedAt: r.session.endedAt, status: r.session.status })) })
  }))
  router.get('/phone/sessions/:id', wrap(async (req, res) => {
    const record = await prisma.watchSession.findFirst({ where: { sessionId: req.params.id, session: { userId: req.auth.user.id } } })
    if (!record) fail(404, '会话不存在')
    const session = await getTrainingSession(req.auth.user, record.sessionId)
    const samples = await prisma.watchHeartSample.findMany({ where: { sessionId: record.sessionId }, orderBy: { measuredAt: 'asc' } })
    res.json({ session, samples, observations: await getWatchObservations(record.sessionId), catalog: metricCatalog })
  }))
  router.post('/phone/sessions/:id/finish', wrap(async (req, res) => {
    const record = await prisma.watchSession.findFirst({ where: { sessionId: req.params.id, session: { userId: req.auth.user.id } } })
    if (!record) fail(404, '会话不存在')
    await finishWatchSession(req.auth.user, record.sessionId)
    res.json({ finished: true })
  }))

  // A device credential grants access to this device's conversations only.
  router.use(async (req, _res, next) => {
    try {
      const token = req.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
      if (!token) fail(401, '请在手机上绑定手表')
      const device = await prisma.watchDevice.findUnique({ where: { tokenHash: hash(token) }, include: { user: true } })
      if (!device || device.revokedAt || device.expiresAt <= new Date() || device.user.status !== 'ACTIVE' || device.user.role !== 'PATIENT') fail(401, '绑定已失效，请重新绑定')
      req.watch = device
      await prisma.watchDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
      next()
    } catch (error) { next(error) }
  })
  router.use(rateLimit({ windowMs: 60_000, limit: 60, keyGenerator: req => req.watch.id, standardHeaders: 'draft-7', legacyHeaders: false }))
  router.post('/recent', wrap(async (req, res) => {
    const preferences = await getCompanionPreferences(req.watch.userId)
    const sessions = preferences.memoryEnabled ? await prisma.trainingSession.findMany({ where: { userId: req.watch.userId, rememberConversation: true, conversationTurns: { some: {} } },
      orderBy: { updatedAt: 'desc' }, take: 3, select: { id: true, conversationTurns: { where: { role: 'USER' }, orderBy: { sequence: 'desc' }, take: 1, select: { content: true } } } }) : []
    res.json({ sessions: sessions.map(s => ({ id: s.id, topic: s.conversationTurns[0]?.content.slice(0, 40) || '上次对话' })) })
  }))
  router.post('/sessions', wrap(async (req, res) => {
    const { clientRequestId, continueFrom } = parse(z.object({ clientRequestId: id, continueFrom: z.string().cuid().optional() }).strict(), req.body)
    const preferences = await getCompanionPreferences(req.watch.userId)
    const continuedMemory = continueFrom ? await continuationMemory(req.watch.userId, continueFrom) : null
    const record = await prisma.$transaction(async tx => {
      const existing = await tx.watchSession.findUnique({ where: { deviceId_clientRequestId: { deviceId: req.watch.id, clientRequestId } }, include: { session: true } })
      if (existing) return existing
      const memory = preferences.memoryEnabled ? await tx.sessionConversationMemory.findFirst({ where: { status: 'READY', resultJson: { not: null }, session: { userId: req.watch.userId, status: 'COMPLETED', rememberConversation: true } }, orderBy: { generatedAt: 'desc' } }) : null
      return tx.watchSession.create({ data: { device: { connect: { id: req.watch.id } }, clientRequestId,
        session: { create: { userId: req.watch.userId, previousConversationMemoryJson: continuedMemory ?? memory?.resultJson, rememberConversation: preferences.memoryEnabled,
          metadataJson: JSON.stringify({ source: 'WATCH', deviceId: req.watch.id, continuedFrom: continueFrom }) } } }, include: { session: true } })
    })
    res.status(201).json({ session: { id: record.sessionId, status: record.session.status } })
  }))
  router.use('/sessions/:id', (req, res, next) => {
    prisma.watchSession.findFirst({ where: { sessionId: req.params.id, deviceId: req.watch.id }, include: { session: true } })
      .then(record => { if (!record) fail(404, '会话不存在'); req.watchSession = record.session; next() }).catch(next)
  })
  router.post('/sessions/:id/interactions', wrap(async (req, res) => {
    const input = parse(z.object({ clientRequestId: id, userText: z.string().trim().min(1).max(2000) }).strict(), req.body)
    const latest = await prisma.watchHeartSample.findFirst({ where: { sessionId: req.params.id, measuredAt: { gte: new Date(Date.now() - 30_000), lte: new Date() } }, orderBy: { measuredAt: 'desc' } })
    const physiologicalContext = latest ? { status: latest.status, bpm: latest.bpm, measuredAt: latest.measuredAt.toISOString(), wearState: latest.wearState, activity: latest.activity } : null
    const activity = await prisma.watchMetricSample.findMany({ where: { sessionId: req.params.id, measuredAt: { gte: new Date(Date.now() - 30000), lte: new Date() } }, orderBy: { measuredAt: 'desc' }, take: 6 })
    const context = !physiologicalContext && !activity.length ? null : { ...physiologicalContext, activity: activity.map(s => ({ metric: s.metric, value: s.value, status: s.status, measuredAt: s.measuredAt, segmentId: s.segmentId })), interpretation: '采集段步数不是今日步数，缺少步数不能推断静息' }
    const interaction = await createSessionInteraction(req.watch.user, req.params.id, { ...input, context: 'CHAT', trigger: 'USER_MESSAGE', inputMethod: 'ASR', physiologicalContext: context, retryFailed: true, device: 'WATCH' })
    res.status(201).json({ interaction })
  }))
  router.post('/sessions/:id/cancel', wrap(async (req, res) => {
    const { clientRequestId } = parse(z.object({ clientRequestId: id }).strict(), req.body)
    await cancelSessionInteraction(req.watch.user, req.params.id, clientRequestId)
    res.json({ cancelled: true })
  }))
  router.post('/sessions/:id/metrics', wrap(async (req, res) => {
    const { samples } = parse(z.object({ samples: z.array(metricSampleSchema).min(1).max(50) }).strict(), req.body)
    await recordWatchMetrics(req.params.id, samples)
    res.json({ accepted: samples.map(s => s.clientSampleId) })
  }))
  router.post('/sessions/:id/samples', wrap(async (req, res) => {
    const { samples } = parse(z.object({ samples: z.array(sampleSchema).min(1).max(50) }).strict(), req.body)
    await prisma.$transaction(async tx => {
      const session = await tx.trainingSession.findUniqueOrThrow({ where: { id: req.watchSession.id } })
      for (const s of samples) {
        const time = new Date(s.measuredAt).getTime()
        if (time < session.startedAt.getTime() || time > Date.now() + 30_000 || (session.endedAt && time > session.endedAt.getTime())) fail(400, '采样时间不在会话期间，请检查手表时间')
        await tx.watchHeartSample.upsert({ where: { sessionId_clientSampleId: { sessionId: session.id, clientSampleId: s.clientSampleId } }, update: {}, create: { ...s, measuredAt: new Date(s.measuredAt), sessionId: session.id } })
      }
    })
    res.json({ accepted: samples.map(s => s.clientSampleId) })
  }))
  router.post('/sessions/:id/finish', wrap(async (req, res) => {
    await finishWatchSession(req.watch.user, req.params.id)
    res.json({ finished: true })
  }))
  return router
}
