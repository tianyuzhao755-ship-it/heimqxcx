# AI Beauty Engine V2

可解释、稳定、可扩展的综合颜值评分引擎。模型负责**特征提取**，业务层负责**加权融合**；禁止 LLM 直出分数、禁止随机分、禁止固定区间硬编码。

## 1. 模块架构图

```
                    ┌─────────────────────────────────────┐
                    │         beauty-engine-v2/index       │
                    └─────────────────┬───────────────────┘
                                      │
                    ┌─────────────────▼───────────────────┐
                    │              service.js              │
                    │  缓存 · 持久化 · 会员多图聚合          │
                    └─────────────────┬───────────────────┘
                                      │
                    ┌─────────────────▼───────────────────┐
                    │             pipeline.js              │
                    └─────────────────┬───────────────────┘
          ┌───────────────────────────┼───────────────────────────┐
          │                           │                           │
┌─────────▼─────────┐       ┌─────────▼─────────┐       ┌────────▼────────┐
│ adapters/         │       │ layers/           │       │ config/         │
│ vision-router     │──────►│ photo-quality     │       │ weights.json    │
│ vision-local      │       │ face-analysis     │       │ index.js        │
│ vision-sidecar    │       │ appearance        │       └─────────────────┘
│ (OpenCV/face_rank)│       │ beauty-fusion     │
└───────────────────┘       │ confidence        │
                            │ member-aggregate  │
                            └───────────────────┘
```

## 2. 数据流

```
图片 Buffer
  → vision-router（本地 OpenCV 指标 + 可选侧车 InsightFace/face_rank 特征）
  → photo-quality（清晰度/光照/正脸/遮挡… → Photo Quality Score）
  → face-analysis（五官/对称/比例/皮肤… → Facial Score）
  → appearance-analysis（气质/穿搭/高级感… → Style & Appearance Score）
  → beauty-fusion（配置权重加权 + spreadBeauty 拉开分布）
  → confidence（可信度，<60 仅提示不篡改 Beauty）
  → 写入 photo_beauty_analysis
  → member-aggregate（多图去最高最低后均值 → member_beauty_summary）
```

## 3. 数据库设计

### `photo_beauty_analysis`（单图）

| 字段 | 类型 | 说明 |
|------|------|------|
| photo_id | PK | 照片 ID |
| member_id | FK | 会员 |
| image_hash | TEXT | SHA256 缓存键 |
| beauty_score | NUMERIC(4,1) | 单图综合颜值 |
| beauty_confidence | NUMERIC(5,2) | 可信度 0–100 |
| photo_quality_score | NUMERIC(5,2) | 照片质量 |
| appearance_impression_score | NUMERIC(5,2) | 整体形象 |
| style_score | NUMERIC(5,2) | 穿搭气质 |
| facial_score | NUMERIC(5,2) | 五官层汇总 |
| details | JSONB | 后台展示维度 |
| raw_analysis_json | JSONB | 完整原始分析 |
| analysis_version | TEXT | 模型/引擎版本 |
| analyzed_at | TIMESTAMPTZ | 分析时间 |

### `member_beauty_summary`（会员多图）

| 字段 | 说明 |
|------|------|
| final_beauty_score | 去极值后最终颜值 |
| beauty_confidence | 平均可信度 |
| photo_count | 参与计算照片数 |
| aggregate_method | trimmed_mean / mean |
| per_photo_scores | JSON 每张分数 |
| analysis_version | 引擎版本 |

## 4. API 设计

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/members/:id/photos/:photoId/score` | 单图分析 |
| POST | `/api/members/:id/photos/auto-score` | 批量未分析照片 |
| POST | `/api/members/:id/beauty/analyze-all` | 分析全部并重算会员汇总 |
| GET | `/api/members/:id/beauty-analysis` | 会员汇总 + 各图明细 |
| GET | `/api/members/:id/photos/:photoId/beauty` | 单图分析结果 |
| POST | `/api/beauty-score/analyze` | 统一分析入口 |

## 5. 权重配置

文件：`config/weights.json`，环境变量覆盖：`BEAUTY_ENGINE_WEIGHTS_JSON`

默认融合权重：

- facialHarmony 25%
- facialSymmetry 15%
- faceProportion 15%
- skinQuality 10%
- expression 10%
- hairstyle 10%
- style 10%
- photoQuality 5%

侧车 embedding（face_rank 等）最多占五官和谐度 **18%**，不作为最终分唯一来源。

## 6. 多图评分流程

1. 每张图独立分析 → `beauty_score`
2. 收集 ≥3 张：排序后去掉最高、最低，对其余求平均
3. ≤2 张：直接算术平均
4. 写入 `member_beauty_summary.final_beauty_score`

## 7. 缓存策略

- 图片 `SHA256` → `photo_beauty_analysis.image_hash`
- 命中缓存直接返回，同图重复上传不重复计算
- 绑定新 `photo_id` 时复制缓存行

## 8. 异常处理

| 场景 | 行为 |
|------|------|
| 解码失败 | 返回错误，不写入 |
| 无人脸/模糊 | 仍计算分数，confidence<60 + 提示文案 |
| 手调分照片 | 不覆盖 `appearance_score_source=manual` |
| 侧车不可用 | 回退本地 OpenCV 特征，不阻断 |
| 引擎关闭 | `BEAUTY_ENGINE_V2_ENABLED=false` |

## 9. 单元测试

```bash
node backend/beauty-engine-v2/__tests__/engine.test.js
```

覆盖：多图去极值均值、spreadBeauty 分布、权重融合、低质量可信度。

## 10. 回归测试方案

1. **确定性**：同图连续 3 次分析，`beauty_score` 差 ≤0.1
2. **区分度**：高/中/低质量样本人群分数极差 ≥15
3. **多图稳定**：同人多图最终分波动 < 单图最大波动
4. **缓存**：第二次分析 `fromCache=true`
5. **手调保护**：manual 分不被 AI 批量覆盖
6. **API 契约**：`beauty-analysis` 返回 summary + photos 数组

## 环境变量

```env
BEAUTY_ENGINE_V2_ENABLED=true
BEAUTY_ENGINE_VERSION=beauty-engine-v2.0.0
BEAUTY_ENGINE_WEIGHTS_JSON={...}
BEAUTY_VISION_URL=http://127.0.0.1:5000   # 可选侧车
FACE_RANK_URL=http://127.0.0.1:5000        # 同上，embedding 特征
```

## 后续模型替换

实现新适配器 `adapters/vision-insightface.js`，在 `vision-router.js` 注册即可，无需修改融合层与 API。
