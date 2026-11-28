import prisma from '../db/prisma.js'
import { randomInt } from 'node:crypto'
import { classificationCategories } from '../../prisma/data/classificationItems.js'

function shuffle(items) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export async function createClassificationRound(config) {
  const source = await prisma.classificationItem.findMany({ where: { isActive: true } })
  const perCategory = config.itemCount / config.categoryCount
  const available = classificationCategories.filter((category) => source.filter((item) => item.categoryKey === category.id).length >= perCategory)
  if (available.length < config.categoryCount) {
    throw Object.assign(new Error('当前难度的分类题库不足，请联系医生或稍后重试'), { status: 409, code: 'CLASSIFICATION_BANK_INCOMPLETE' })
  }
  const categories = shuffle(available).slice(0, config.categoryCount)
  const items = shuffle(categories.flatMap((category) => shuffle(source.filter((item) => item.categoryKey === category.id)).slice(0, perCategory)))
  return {
    config: {
      ...config,
      categories: categories.map(({ id, title, color, exampleAsset, exampleLabel }) => ({
        id, title, color, ...(config.showExamples ? { exampleAsset, exampleLabel } : {}),
      })),
    },
    items,
  }
}
