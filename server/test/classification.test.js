import assert from 'node:assert/strict'
import { after, beforeEach, describe, it } from 'node:test'
import request from 'supertest'
import { createApp } from '../src/app.js'
import prisma from '../src/db/prisma.js'
import { createUser } from '../src/services/authService.js'
import { buildGameConversationContext } from '../src/services/gameConversationContext.js'

const app = createApp()
const password = 'classification-test-password'
async function account(username, role = 'PATIENT') {
  const user = await createUser({ username, password, displayName: username, role })
  const response = await request(app).post('/api/auth/login').send({ username, password })
  assert.equal(response.status, 200)
  return { ...user, cookie: response.headers['set-cookie'][0].split(';')[0] }
}
async function setup() {
  const patient = await account('classification.patient')
  const doctor = await account('classification.doctor', 'DOCTOR')
  await prisma.careAssignment.create({ data: { clinicianId: doctor.id, patientId: patient.id } })
  const { body } = await request(app).post('/api/training/sessions').set('Cookie', patient.cookie).send({})
  return { patient, doctor, sessionId: body.session.id, settingsUrl: `/api/doctor/patients/${patient.id}/training-settings` }
}
async function start(patient, sessionId) {
  const response = await request(app).post(`/api/training/sessions/${sessionId}/game-runs`).set('Cookie', patient.cookie).send({ gameCode: 'object-classification' })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body.gameRun
}
const previousSettings = { objectNamingLevel: 2, emojiMatchLevel: 3, colorLineLevel: 2 }
beforeEach(async () => { await prisma.user.deleteMany() })
after(async () => { await prisma.$disconnect() })

describe('object classification', () => {
  it('uses four balanced difficulty levels, with private answers and stable snapshots', async () => {
    const { patient, doctor, sessionId, settingsUrl } = await setup()
    const snapshots = []
    for (let level = 1; level <= 4; level++) {
      const saved = await request(app).patch(settingsUrl).set('Cookie', doctor.cookie).send({ ...previousSettings, objectClassificationLevel: level })
      assert.equal(saved.status, 200)
      const run = await start(patient, sessionId)
      snapshots.push(run)
      assert.equal(run.config.difficultyLevel, level)
      assert.equal(run.config.categories.length, [2, 2, 3, 4][level - 1])
      assert.equal(run.questions.length, [4, 6, 6, 8][level - 1])
      assert.equal(new Set(run.questions.map((q) => q.assetValue)).size, run.questions.length)
      assert.equal(run.config.showExamples, level === 1)
      assert.ok(run.config.categories.every((category) => Boolean(category.exampleAsset) === (level === 1)))
      assert.ok(run.questions.every((q) => !('categoryKey' in q) && !('answer' in q) && !('correctOptionId' in q)))
      const stored = await prisma.gameRunQuestion.findMany({ where: { gameRunId: run.id } })
      for (const category of run.config.categories) {
        assert.equal(stored.filter((q) => JSON.parse(q.answerJson).correctOptionId === category.id).length, run.questions.length / run.config.categories.length)
      }
    }
    const history = await request(app).get(`/api/training/sessions/${sessionId}`).set('Cookie', patient.cookie)
    for (const original of snapshots) {
      const record = history.body.session.gameRuns.find((run) => run.id === original.id)
      assert.deepEqual(record.config, original.config)
      assert.deepEqual(record.questions, original.questions)
    }
    // Clients using the original three fields must not reset this game's difficulty.
    assert.equal((await request(app).patch(settingsUrl).set('Cookie', doctor.cookie).send(previousSettings)).status, 200)
    assert.equal((await request(app).get(settingsUrl).set('Cookie', doctor.cookie)).body.settings.objectClassificationLevel, 4)
  })

  it('scores retries on the server, prevents double completion and appears in doctor records and summaries', async () => {
    const { patient, doctor, sessionId } = await setup()
    const run = await start(patient, sessionId)
    const stored = await prisma.gameRunQuestion.findMany({ where: { gameRunId: run.id }, orderBy: { position: 'asc' } })
    const first = stored[0]
    const answer = JSON.parse(first.answerJson).correctOptionId
    const wrong = run.config.categories.find((category) => category.id !== answer).id
    const submit = (id, value) => request(app).post(`/api/training/sessions/${sessionId}/questions/${id}/attempts`).set('Cookie', patient.cookie).send({ answer: value, responseTimeMs: 1500 })
    assert.equal((await submit(first.id, wrong)).body.attempt.isCorrect, false)
    assert.equal((await prisma.gameRunQuestion.findUnique({ where: { id: first.id } })).completedAt, null)
    const stranger = await account('classification.stranger')
    assert.equal((await request(app).post(`/api/training/sessions/${sessionId}/questions/${first.id}/attempts`).set('Cookie', stranger.cookie).send({ answer })).status, 404)
    for (const question of stored) {
      const response = await submit(question.id, JSON.parse(question.answerJson).correctOptionId)
      assert.equal(response.status, 201)
      assert.equal(response.body.attempt.isCorrect, true)
    }
    assert.equal((await submit(first.id, answer)).status, 409)
    assert.equal((await prisma.gameRun.findUnique({ where: { id: run.id } })).status, 'COMPLETED')
    const finalized = await request(app).post(`/api/training/sessions/${sessionId}/finalize`).set('Cookie', patient.cookie).send({})
    assert.equal(finalized.status, 200)
    const metrics = finalized.body.session.metrics.games.find((game) => game.gameCode === 'object-classification')
    assert.equal(metrics.correctCount, 4)
    assert.equal(metrics.wrongCount, 1)
    const records = await request(app).get('/api/doctor/training-records?gameCode=object-classification').set('Cookie', doctor.cookie)
    assert.equal(records.status, 200)
    assert.match(JSON.stringify(records.body), /物品分类游戏/)
    assert.match(JSON.stringify(records.body), /80/)
  })

  it('supports game conversation without exposing the expected category or counting it as an attempt', async () => {
    const { patient, sessionId } = await setup()
    const run = await start(patient, sessionId)
    const question = await prisma.gameRunQuestion.findUnique({ where: { id: run.questions[0].id } })
    const context = buildGameConversationContext(run, question, 'OBJECT_CLASSIFICATION')
    assert.equal(context.itemLabel, run.questions[0].label)
    assert.equal(context.correctOptionId, undefined)
    assert.equal(context.categoryKey, undefined)
    const response = await request(app).post(`/api/ai/sessions/${sessionId}/interactions`).set('Cookie', patient.cookie).send({
      clientRequestId: 'classification-help', context: 'OBJECT_CLASSIFICATION', trigger: 'USER_MESSAGE',
      gameRunId: run.id, questionId: question.id, userText: '可以给我一点提示吗',
    })
    assert.equal(response.status, 201, JSON.stringify(response.body))
    assert.equal(await prisma.gameAttempt.count(), 0)
    const turns = await prisma.conversationTurn.findMany({ where: { sessionId } })
    assert.ok(turns.every((turn) => turn.context === 'OBJECT_CLASSIFICATION'))
  })

  it('validates classification difficulty and preserves other game settings', async () => {
    const { doctor, settingsUrl } = await setup()
    for (const value of [0, 5, 2.5, '3', null]) {
      assert.equal((await request(app).patch(settingsUrl).set('Cookie', doctor.cookie).send({ ...previousSettings, objectClassificationLevel: value })).status, 400)
    }
    const saved = await request(app).patch(settingsUrl).set('Cookie', doctor.cookie).send({ ...previousSettings, objectClassificationLevel: 3 })
    for (const [key, value] of Object.entries(previousSettings)) assert.equal(saved.body.settings[key], value)
  })
})
