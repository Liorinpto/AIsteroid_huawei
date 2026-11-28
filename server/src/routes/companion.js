import { Router } from 'express'
import { z } from 'zod'
import prisma from '../db/prisma.js'
import { loadAuthentication, requireRole } from '../middleware/auth.js'
import { createOriginGuard } from '../middleware/originGuard.js'
import { getCompanionPreferences, forgetMemories } from '../services/companionService.js'
import { getWatchObservations, metricCatalog } from '../services/watchMetricsService.js'
import { getTrainingSession, createTrainingSession } from '../services/trainingService.js'

const wrap = fn => async (req, res, next) => { try { await fn(req, res) } catch (e) { next(e) } }
export function createCompanionRouter({ allowedOrigins }) {
  const router = Router()
  router.use(createOriginGuard(allowedOrigins), loadAuthentication, requireRole('PATIENT'))
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.get('/preferences', wrap(async (req, res) => res.json({ preferences: await getCompanionPreferences(req.auth.user.id) })))
  router.patch('/preferences', wrap(async (req, res) => {
    const parsed = z.object({ memoryEnabled: z.boolean(), preferredName: z.string().trim().max(40), communicationNotes: z.string().trim().max(400) }).strict().safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: { message: '设置内容无效' } })
    const preferences = await prisma.$transaction(async tx => {
      const value = await tx.companionPreferences.upsert({ where: { userId: req.auth.user.id }, create: { userId: req.auth.user.id, ...parsed.data }, update: parsed.data })
      if (!parsed.data.memoryEnabled) {
        await tx.trainingSession.updateMany({ where: { userId: req.auth.user.id, status: { in: ['ACTIVE', 'FINALIZING'] } }, data: { rememberConversation: false, previousConversationMemoryJson: null } })
        await tx.sessionConversationMemory.deleteMany({ where: { session: { userId: req.auth.user.id, rememberConversation: false } } })
      }
      return value
    })
    res.json({ preferences })
  }))
  router.post('/forget', wrap(async (req, res) => { await forgetMemories(req.auth.user.id); res.json({ forgotten: true }) }))
  router.get('/timeline', wrap(async (req, res) => {
    const sessions = await prisma.trainingSession.findMany({ where: { userId: req.auth.user.id }, orderBy: { startedAt: 'desc' }, take: 50,
      select: { id: true, status: true, startedAt: true, endedAt: true, metadataJson: true, rememberConversation: true,
        conversationTurns: { where: { role: 'USER' }, orderBy: { sequence: 'desc' }, take: 1, select: { content: true } },
        _count: { select: { conversationTurns: true, gameRuns: true } } } })
    res.json({ sessions: sessions.map(s => ({ id: s.id, status: s.status, startedAt: s.startedAt, endedAt: s.endedAt,
      source: JSON.parse(s.metadataJson || '{}')?.source === 'WATCH' ? 'WATCH' : 'PHONE', rememberConversation: s.rememberConversation,
      topic: s.conversationTurns[0]?.content.slice(0, 60) || '训练与交流', counts: s._count })) })
  }))
  router.get('/sessions/:id', wrap(async (req, res) => {
    const session = await getTrainingSession(req.auth.user, req.params.id)
    res.json({ session, observations: await getWatchObservations(session.id), catalog: metricCatalog })
  }))
  router.post('/continue/:id', wrap(async (req, res) => {
    const session = await createTrainingSession(req.auth.user, { metadata: { source: 'PHONE', continuedFrom: req.params.id }, continueFrom: req.params.id })
    res.status(201).json({ session })
  }))
  return router
}
