CREATE TABLE "PatientTrainingSettings" (
    "userId" INTEGER NOT NULL PRIMARY KEY,
    "objectNamingLevel" INTEGER NOT NULL DEFAULT 1 CHECK ("objectNamingLevel" BETWEEN 1 AND 4),
    "emojiMatchLevel" INTEGER NOT NULL DEFAULT 1 CHECK ("emojiMatchLevel" BETWEEN 1 AND 4),
    "colorLineLevel" INTEGER NOT NULL DEFAULT 1 CHECK ("colorLineLevel" BETWEEN 1 AND 4),
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PatientTrainingSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Update the built-in bank in place; preserve question IDs and training snapshots.
UPDATE "ObjectNamingQuestion" SET "difficulty" = 2
WHERE "answer" IN ('花朵', '大树', '小鸟', '小鱼', '鸭子', '房子', '椅子', '勺子', '蛋糕', '星星') AND "difficulty" = 1;
UPDATE "ObjectNamingQuestion" SET "difficulty" = 3
WHERE "answer" IN ('橙子', '葡萄', '桃子', '草莓', '熊猫', '雨伞', '书本', '足球', '牙刷', '手表') AND "difficulty" = 1;
UPDATE "ObjectNamingQuestion" SET "difficulty" = 4
WHERE "answer" IN ('汽车', '飞机', '自行车', '公交车', '火车', '轮船', '手机', '相机', '电视机', '钥匙') AND "difficulty" = 1;
