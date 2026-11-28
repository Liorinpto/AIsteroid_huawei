export const classificationCategories = [
  { id: 'fruit', title: '水果', color: '#F59E0B', exampleAsset: '/twemoji/1f34e.svg', exampleLabel: '苹果' },
  { id: 'animal', title: '动物', color: '#10B981', exampleAsset: '/twemoji/1f431.svg', exampleLabel: '小猫' },
  { id: 'transport', title: '交通工具', color: '#3B82F6', exampleAsset: '/twemoji/1f697.svg', exampleLabel: '汽车' },
  { id: 'daily', title: '日用品', color: '#8B5CF6', exampleAsset: '/twemoji/1f511.svg', exampleLabel: '钥匙' },
]

const groups = {
  fruit: [['apple', '苹果', '1f34e'], ['banana', '香蕉', '1f34c'], ['strawberry', '草莓', '1f353'], ['orange', '橙子', '1f34a'], ['grapes', '葡萄', '1f347'], ['watermelon', '西瓜', '1f349']],
  animal: [['cat', '小猫', '1f431'], ['dog', '小狗', '1f436'], ['rabbit', '兔子', '1f430'], ['panda', '熊猫', '1f43c'], ['bird', '小鸟', '1f426'], ['fish', '小鱼', '1f41f']],
  transport: [['car', '汽车', '1f697'], ['bus', '公交车', '1f68c'], ['train', '火车', '1f686'], ['plane', '飞机', '2708'], ['ship', '轮船', '1f6a2'], ['bicycle', '自行车', '1f6b2']],
  daily: [['cup', '杯子', '1f964'], ['book', '书本', '1f4d6'], ['umbrella', '雨伞', '2602'], ['key', '钥匙', '1f511'], ['toothbrush', '牙刷', '1faa5'], ['chair', '椅子', '1fa91']],
}

export const classificationItems = Object.entries(groups).flatMap(([categoryKey, items]) =>
  items.map(([code, label, unicode]) => ({ code, label, categoryKey, assetPath: `/twemoji/${unicode}.svg` })),
)
