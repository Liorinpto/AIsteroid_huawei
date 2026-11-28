import assert from 'node:assert/strict'
import { after, beforeEach, describe, it } from 'node:test'
import request from 'supertest'
import { createApp } from '../src/app.js'
import prisma from '../src/db/prisma.js'
import { createUser } from '../src/services/authService.js'

const app = createApp()
const password = 'difficulty-test-password'
const defaults = { objectNamingLevel: 1, emojiMatchLevel: 1, colorLineLevel: 1, objectClassificationLevel: 1 }

async function account(username, role = 'PATIENT') {
  const user = await createUser({ username, password, displayName: username, role })
  const response = await request(app).post('/api/auth/login').send({ username, password })
  assert.equal(response.status, 200)
  return { ...user, cookie: response.headers['set-cookie'][0].split(';')[0] }
}

async function setup() {
  const doctor = await account('difficulty.doctor', 'DOCTOR')
  const patient = await account('difficulty.patient')
  await prisma.careAssignment.create({ data: { clinicianId: doctor.id, patientId: patient.id } })
  return { doctor, patient, url: `/api/doctor/patients/${patient.id}/training-settings` }
}

beforeEach(async () => { await prisma.user.deleteMany() })
after(async () => { await prisma.$disconnect() })

describe('patient-specific training difficulty', () => {
  it('persists independent settings and restricts reads and writes to the assigned doctor', async () => {
    const { doctor, patient, url } = await setup()
    const otherPatient = await account('difficulty.other-patient')
    const otherDoctor = await account('difficulty.other-doctor', 'DOCTOR')
    const initial = await request(app).get(url).set('Cookie', doctor.cookie)
    assert.deepEqual(initial.body.settings, { ...defaults, updatedAt: null })
    const settings = { objectNamingLevel: 2, emojiMatchLevel: 4, colorLineLevel: 3 }
    const saved = await request(app).patch(url).set('Cookie', doctor.cookie).send(settings)
    assert.equal(saved.status, 200)
    assert.ok(saved.body.settings.updatedAt)
    const own = await request(app).get('/api/training/settings').set('Cookie', patient.cookie)
    assert.deepEqual(own.body.settings, saved.body.settings)
    const reread = await request(app).get(url).set('Cookie', doctor.cookie)
    assert.deepEqual(reread.body.settings, saved.body.settings)
    const other = await request(app).get('/api/training/settings').set('Cookie', otherPatient.cookie)
    assert.deepEqual(other.body.settings, { ...defaults, updatedAt: null })
    assert.equal((await request(app).get(url)).status, 401)
    assert.equal((await request(app).get(url).set('Cookie', otherDoctor.cookie)).status, 403)
    assert.equal((await request(app).patch(url).set('Cookie', otherDoctor.cookie).send(defaults)).status, 403)
    assert.equal((await request(app).patch(url).set('Cookie', patient.cookie).send(defaults)).status, 403)
    assert.equal((await request(app).get('/api/training/settings').set('Cookie', doctor.cookie)).status, 403)
    await prisma.careAssignment.updateMany({ data: { status: 'INACTIVE' } })
    assert.equal((await request(app).get(url).set('Cookie', doctor.cookie)).status, 403)
    assert.equal((await request(app).patch(url).set('Cookie', doctor.cookie).send(defaults)).status, 403)
  })

  it('rejects invalid levels, incomplete updates and disallowed origins without altering saved values', async () => {
    const { doctor, url } = await setup()
    for (const value of [0, 5, 1.5, '2', null]) {
      const response = await request(app).patch(url).set('Cookie', doctor.cookie).send({ ...defaults, emojiMatchLevel: value })
      assert.equal(response.status, 400)
    }
    for (const payload of [{}, { objectNamingLevel: 2 }, { ...defaults, patientId: 999 }]) {
      assert.equal((await request(app).patch(url).set('Cookie', doctor.cookie).send(payload)).status, 400)
    }
    const blocked = await request(app).patch(url).set('Cookie', doctor.cookie).set('Origin', 'https://untrusted.example').send(defaults)
    assert.equal(blocked.status, 403)
    const response = await request(app).get(url).set('Cookie', doctor.cookie)
    assert.deepEqual(response.body.settings, { ...defaults, updatedAt: null })
  })

  it('applies all four levels to new runs and keeps existing question and configuration snapshots immutable', async () => {
    const { doctor, patient, url } = await setup()
    const sessionResponse = await request(app).post('/api/training/sessions').set('Cookie', patient.cookie).send({})
    const sessionId = sessionResponse.body.session.id
    const runs = []
    for (let level = 1; level <= 4; level++) {
      const saved = await request(app).patch(url).set('Cookie', doctor.cookie).send({ objectNamingLevel: level, emojiMatchLevel: level, colorLineLevel: level })
      assert.equal(saved.status, 200)
      for (const gameCode of ['object-naming', 'emoji-match', 'color-line']) {
        const response = await request(app).post(`/api/training/sessions/${sessionId}/game-runs`).set('Cookie', patient.cookie).send({ gameCode })
        assert.equal(response.status, 201, JSON.stringify(response.body))
        const run = response.body.gameRun
        runs.push(run)
        assert.equal(run.config.difficultyLevel, level)
        assert.equal(run.config.questionCount, run.questions.length)
        if (gameCode === 'object-naming') {
          assert.equal(run.questions.length, 10)
          assert.equal(run.config.showHintInitially, level <= 2)
          assert.ok(run.questions.every((question) => question.difficulty === level && !('answer' in question)))
        } else if (gameCode === 'emoji-match') {
          assert.equal(run.questions.length, 8)
          for (const question of run.questions) {
            assert.equal(question.options.length, [2, 3, 4, 6][level - 1])
            assert.equal(new Set(question.options.map((option) => option.label)).size, question.options.length)
            assert.ok(question.options.every((option) => !('isCorrect' in option)))
            const stored = await prisma.gameRunQuestion.findUnique({ where: { id: question.id } })
            assert.ok(question.options.some((option) => option.id === JSON.parse(stored.answerJson).correctOptionId))
          }
        } else {
          assert.equal(run.questions.length, level + 1)
          assert.equal(run.config.totalPairs, level + 1)
          assert.equal(run.config.rightOptions.length, level + 1)
        }
      }
    }
    const history = await request(app).get(`/api/training/sessions/${sessionId}`).set('Cookie', patient.cookie)
    for (const original of runs) {
      const historical = history.body.session.gameRuns.find((run) => run.id === original.id)
      assert.deepEqual(historical.config, original.config)
      assert.deepEqual(historical.questions, original.questions)
    }
    const override = await request(app).post(`/api/training/sessions/${sessionId}/game-runs`).set('Cookie', patient.cookie).send({ gameCode: 'emoji-match', difficultyLevel: 1 })
    assert.equal(override.status, 400)
  })
})
