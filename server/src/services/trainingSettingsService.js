import prisma from '../db/prisma.js'
import { DEFAULT_TRAINING_SETTINGS } from '../../../shared/trainingDifficulty.js'

export async function getPatientTrainingSettings(userId) {
  const saved = await prisma.patientTrainingSettings.findUnique({ where: { userId } })
  return saved ? {
    objectNamingLevel: saved.objectNamingLevel,
    emojiMatchLevel: saved.emojiMatchLevel,
    colorLineLevel: saved.colorLineLevel,
    objectClassificationLevel: saved.objectClassificationLevel,
    updatedAt: saved.updatedAt,
  } : { ...DEFAULT_TRAINING_SETTINGS, updatedAt: null }
}

export async function savePatientTrainingSettings(userId, settings) {
  await prisma.patientTrainingSettings.upsert({
    where: { userId },
    create: { userId, ...settings },
    update: settings,
  })
  return getPatientTrainingSettings(userId)
}
