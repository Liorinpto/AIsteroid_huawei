export const DIFFICULTY_LEVELS = ['入门', '基础', '进阶', '挑战']

export const DEFAULT_TRAINING_SETTINGS = {
  objectNamingLevel: 1,
  emojiMatchLevel: 1,
  colorLineLevel: 1,
  objectClassificationLevel: 1,
}

export const TRAINING_DIFFICULTIES = [
  {
    code: 'object-naming', field: 'objectNamingLevel', title: '物品命名', emoji: '🍎', color: '#3B82F6',
    descriptions: ['常见水果、动物与生活物品，直接显示提示', '自然景物与日常用品，直接显示提示', '更多物品名称，按需查看提示', '交通工具与设备名称，按需查看提示'],
  },
  {
    code: 'emoji-match', field: 'emojiMatchLevel', title: '表情匹配', emoji: '😊', color: '#EC4899',
    descriptions: ['从 2 个表情中选择', '从 3 个表情中选择', '从 4 个表情中选择', '从 6 个表情中选择'],
  },
  {
    code: 'color-line', field: 'colorLineLevel', title: '颜色连线', emoji: '🎨', color: '#8B5CF6',
    descriptions: ['连接 2 对颜色，共 4 个图形', '连接 3 对颜色，共 6 个图形', '连接 4 对颜色，共 8 个图形', '连接 5 对颜色，共 10 个图形'],
  },
  {
    code: 'object-classification', field: 'objectClassificationLevel', title: '物品分类', emoji: '🧺', color: '#14B8A6',
    descriptions: ['2 类、4 个物品，显示分类示例', '2 类、6 个物品', '3 类、6 个物品', '4 类、8 个物品'],
  },
]

export function difficultyConfig(gameCode, level) {
  return {
    difficultyLevel: level,
    difficultyLabel: DIFFICULTY_LEVELS[level - 1],
    ...(gameCode === 'object-naming' ? { showHintInitially: level <= 2 } : {}),
    ...(gameCode === 'emoji-match' ? { optionCount: [2, 3, 4, 6][level - 1] } : {}),
    ...(gameCode === 'color-line' ? { totalPairs: level + 1 } : {}),
    ...(gameCode === 'object-classification' ? {
      categoryCount: [2, 2, 3, 4][level - 1],
      itemCount: [4, 6, 6, 8][level - 1],
      showExamples: level === 1,
    } : {}),
  }
}

// Product question-bank tiers, not a clinical ability assessment.
const objectTiers = [
  ['苹果', '香蕉', '猫咪', '小狗', '杯子', '床', '太阳', '月亮', '西瓜', '兔子'],
  ['花朵', '大树', '小鸟', '小鱼', '鸭子', '房子', '椅子', '勺子', '蛋糕', '星星'],
  ['橙子', '葡萄', '桃子', '草莓', '熊猫', '雨伞', '书本', '足球', '牙刷', '手表'],
  ['汽车', '飞机', '自行车', '公交车', '火车', '轮船', '手机', '相机', '电视机', '钥匙'],
]

export function objectDifficulty(name) {
  const index = objectTiers.findIndex((tier) => tier.includes(name))
  return index < 0 ? 1 : index + 1
}
