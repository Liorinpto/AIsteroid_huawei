ALTER TABLE "PatientTrainingSettings" ADD COLUMN "objectClassificationLevel" INTEGER NOT NULL DEFAULT 1 CHECK ("objectClassificationLevel" BETWEEN 1 AND 4);
CREATE TABLE "ClassificationItem" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "categoryKey" TEXT NOT NULL,
  "assetPath" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX "ClassificationItem_code_key" ON "ClassificationItem"("code");
CREATE INDEX "ClassificationItem_categoryKey_isActive_idx" ON "ClassificationItem"("categoryKey", "isActive");
-- Seed only the new bank. Existing questions and patient records are unchanged.
INSERT INTO "ClassificationItem" ("code", "label", "categoryKey", "assetPath") VALUES
('apple', '苹果', 'fruit', '/twemoji/1f34e.svg'),
('banana', '香蕉', 'fruit', '/twemoji/1f34c.svg'),
('strawberry', '草莓', 'fruit', '/twemoji/1f353.svg'),
('orange', '橙子', 'fruit', '/twemoji/1f34a.svg'),
('grapes', '葡萄', 'fruit', '/twemoji/1f347.svg'),
('watermelon', '西瓜', 'fruit', '/twemoji/1f349.svg'),
('cat', '小猫', 'animal', '/twemoji/1f431.svg'),
('dog', '小狗', 'animal', '/twemoji/1f436.svg'),
('rabbit', '兔子', 'animal', '/twemoji/1f430.svg'),
('panda', '熊猫', 'animal', '/twemoji/1f43c.svg'),
('bird', '小鸟', 'animal', '/twemoji/1f426.svg'),
('fish', '小鱼', 'animal', '/twemoji/1f41f.svg'),
('car', '汽车', 'transport', '/twemoji/1f697.svg'),
('bus', '公交车', 'transport', '/twemoji/1f68c.svg'),
('train', '火车', 'transport', '/twemoji/1f686.svg'),
('plane', '飞机', 'transport', '/twemoji/2708.svg'),
('ship', '轮船', 'transport', '/twemoji/1f6a2.svg'),
('bicycle', '自行车', 'transport', '/twemoji/1f6b2.svg'),
('cup', '杯子', 'daily', '/twemoji/1f964.svg'),
('book', '书本', 'daily', '/twemoji/1f4d6.svg'),
('umbrella', '雨伞', 'daily', '/twemoji/2602.svg'),
('key', '钥匙', 'daily', '/twemoji/1f511.svg'),
('toothbrush', '牙刷', 'daily', '/twemoji/1faa5.svg'),
('chair', '椅子', 'daily', '/twemoji/1fa91.svg');
