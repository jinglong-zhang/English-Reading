# 每日外刊（The Daily Margin）：开发与交接文档

最后更新：2026-09-01（Asia/Shanghai）

## 文档职责与开发入口

开发、排障、部署或开启新 Codex 对话时，**以本文件 `PROJECT_HANDOFF.md` 为主要入口和事实基线**。
它负责记录完整架构、数据模型、产品决策、线上资源、迁移、验证方式、已知限制和后续任务。

`README.md` 只负责仓库首页的项目简介、当前主流程和最短本地启动步骤。两份文档出现冲突时，应先以
当前代码、迁移和线上状态核实，再修正本文件；不能仅根据 README 推断完整实现。每次新增功能、迁移、
线上资源或重要界面决策，都应在同一轮修改中同步更新本文件。

回归测试约定：涉及查词预热的真实数据验证只使用最新的 9 页、95 句文章
`4c605d62-d71e-46b2-91fb-20fbc2cd16e8`；配音时间轴回归仍可使用 3 页、27 句文章
`d8b63b9c-1e8d-476d-a623-913ebb05d2bc`，不再使用 75 句旧文章作为测试样例。

## 1. 项目目标与当前状态

这是一个仅供个人使用的、手机优先的英文外刊学习 PWA。主要设备是 iPhone，开发和管理设备是 Windows，不依赖 macOS 或原生 iOS 开发。

当前线上版本已经可以：

- 导入单份 PDF，或 1–30 张 JPG/PNG/HEIC 图片。
- PDF 原文件上限 25 MiB；图片导入不再按手机原图总大小限制，浏览器会先缩放为最宽
  1800 px 并压缩为 JPEG（目标每页不超过 2 MiB），再逐页上传；服务端单页硬上限 10 MiB。
- 在浏览器中使用 PDF.js 提取文字型 PDF。
- 对文字不足的扫描页或封面渲染 JPEG，并使用百炼 Qwen OCR。
- 自动识别标题、清理页眉页脚、恢复英文段落。
- 自动翻译，不再经过人工校对或确认页。
- 美式英语使用 CosyVoice v3.5 Plus + 自定义原创音色 `Obsidian` 一次生成整篇 MP3，并在阅读页逐句播放、高亮和滚动。
- 每句英文前有独立播放按钮，可随时跳回并重听任意一句；后台尚未完成连续音轨时按钮禁用。
- 阅读页可从顶部隐藏底部全文朗读播放器，隐藏偏好保存在当前设备；每句独立播放按钮始终保留。
- 百炼流式返回词级时间戳，Worker 将它们映射为每句的开始、结束毫秒；遇到供应商分句差异时按片段插值并强制时间轴单调、无重叠。全文朗读始终使用同一个音频源，单句播放只 seek 到对应时间。
- 连续音轨接口支持 HTTP Range，iPhone 可以按需读取和跳转，不必先下载整篇 WAV。
- 句间停顿固定为 0 毫秒且不再提供设置入口。
- 显示逐段中文翻译，支持隐藏翻译。
- 自动生成并显示中文标题翻译；阅读页的“隐藏翻译”同时控制标题译文。
- 上下文查词、音标、中文语境义、单词发音和生词本。
- 保存阅读进度、阅读时长、打卡日期和连续天数。
- 删除文章及其正文、翻译、音频、查词记录和学习进度。
- 从“发现”页浏览、搜索和按主题筛选 VOA Learning English、Global Voices、Our World in Data、
  NASA/JPL 的近期文章；只有点“加入阅读”后才抓取正文并产生 AI/TTS 成本。
- 网页文章会提取并缓存数据图、地图、信息图和解释性示意图，按原文段落位置插入阅读页；新闻照片、
  头像、Logo 和装饰图会被过滤，历史网页文章由定时任务逐步回填图表。
- 文章库支持向左滑动卡片后删除文章。
- 以首次密码登录加一年期 HttpOnly Cookie 保护个人数据和 AI 额度。
- 跟随 iOS 系统深色模式，阅读页、查词卡片、生词本、设置、导入与登录页使用统一深色表面和高对比度
  文字；原生表单、自动填充和 Safari/PWA 顶栏颜色也随主题切换。
- 阅读正文会把该句已经完成词典卡片预热的重点词显示为红色下划线；当前点击查看的词额外显示淡红
  背景。标记按句子缓存生成，不会把尚未缓存的同形词误标为可即时查询。

当前产品主名称为“每日外刊”；`THE DAILY MARGIN` 保留为小号英文品牌标识。PWA 名称、iOS 主屏幕
名称和中文界面均使用“每日外刊”，浏览器标题为“每日外刊 · The Daily Margin”。Worker 名称、域名、
Cookie 名称等内部技术标识继续沿用 `foreign-press-reading` / `daily-margin`，不要仅为改名迁移这些标识。

线上地址：

<https://foreign-press-reading.daily-margin-reader.workers.dev>

以下是 2026-08-05 留存的真实回归样例，不代表线上当前文章总数；需要确认现存数据时应查询 D1：

- 最新文章：`These 6 Signs Mean You Carry a Rare Aura That Terrifies Most People`
- 文章 ID：`4c605d62-d71e-46b2-91fb-20fbc2cd16e8`
- 9 页、50 个段落、95 个句子，状态为 `ready`；六级水平完整词典卡片预热只在该文章试运行。
- 次新文章：`How the UK's extreme heat is shifting the conversation about air-con`
- 文章 ID：`d8b63b9c-1e8d-476d-a623-913ebb05d2bc`
- 3 页、18 个段落、27 个句子；Obsidian 全文 MP3 和 27/27 句时间戳完成，状态为 `ready`。
- 旧样例：`Why Some Healthy Habits Still Take So Much Effort`

- 文章 ID：`01c21eb9-ef29-454e-8ce8-499077d48b38`
- 17 页、26 个段落、75 个句子。
- 26/26 段翻译完成，75/75 句音频完成，状态为 `ready`。

## 2. 用户体验与产品决策

当前导入流程刻意压缩为一步：

```text
选择文件 → 自动上传 → 自动识别 → 自动翻译 → 打开阅读页（配音在后台继续）
```

以下旧需求已经从主要流程移除：

- 手填标题、来源和日期。
- 图片排序、旋转和删除确认界面。
- OCR 后人工校对。
- “确认后生成翻译和音频”的二次操作。

底层仍保留 `/review` 和 `/confirm` 等兼容接口，但新导入不会使用这些步骤。后续可在确认没有旧数据依赖后清理。

PWA 只缓存应用外壳，不离线缓存文章、原文件、翻译或音频。

发现页与阅读页的当前决策：

- 发现 Feed 每 6 小时同步一次；来源为 VOA Learning English、Global Voices、Our World in Data 和
  NASA/JPL。主题为世界、科技、科学、健康、环境、文化和生活。
- 商业、金融、市场和宏观经济内容在 Feed 解析阶段排除，查询阶段也屏蔽旧 `business` 标签。
- 中文搜索词会在必要时用文本模型归一化为英文关键词；普通浏览和英文搜索不调用模型。
- 发现页只保存 Feed 元数据。用户明确点“加入阅读”后，才从允许的官方域名提取正文；不绕过登录、
  验证码或付费墙。
- 阅读页标题上方保留期刊来源；标题下方只显示“页数 · 句数 · 翻译开关”。作者、日期以及重复的
  “来源 / 许可 / 中文翻译与配音由 AI 生成”说明不在此区域展示，避免手机端拥挤。
- 图表正常加载时只显示图片，图片本身可点击打开原图，不显示额外图注、替代说明或“查看原图”文字栏。
  图片失败时才显示紧凑的“图表暂时无法加载”和原图入口。来源、许可、caption 和 alt 文本仍保存在
  后端，其中 alt 文本用于图片可访问性和失败处理。

## 3. 技术栈

### 前端

- TypeScript
- React 19
- React Router
- Vite
- `vite-plugin-pwa`
- PDF.js
- `heic-to`
- Lucide 图标

### 服务端与云资源

- Hono
- Cloudflare Worker，同时承载静态资源、API 和 Queue consumer。
- Cloudflare D1，保存结构化数据及二进制分块。
- Cloudflare Queues，执行后台任务。
- 阿里云百炼，提供 OCR、文本生成和 TTS。

没有使用 R2。该账号创建 R2 时被要求先完成订阅/付款方式验证，因此 v1 改为用 D1 分块保存文件。

## 4. 目录与关键文件

```text
src/client/
  App.tsx                 登录门禁、应用布局、路由
  api.ts                  同源 API 客户端
  pages/ImportPage.tsx    PDF.js/HEIC 预处理与一步上传
  pages/ReviewPage.tsx    自动处理进度页；ready 后跳阅读页
  pages/ReaderPage.tsx    双语阅读、播放、查词和打卡
  pages/DiscoverPage.tsx  发现 Feed、主题筛选、搜索与加入阅读
  pages/LibraryPage.tsx   文章库
  pages/VocabularyPage.tsx 生词本
  pages/SettingsPage.tsx  阅读与预算设置
  styles.css              全局和移动端样式

src/worker/
  index.ts                Worker 入口、Session API、静态资源与 Queue
  auth.ts                 Cookie 登录、Basic/Access 兼容认证
  routes.ts               REST API
  queue.ts                extract/figures/translate/glossary/voice 后台处理
  discovery.ts            Feed 同步、网页正文/图表提取、图表回填
  ai.ts                   百炼 OpenAI 兼容接口、OCR 与 TTS
  objectStore.ts          D1 二进制分块存储
  budget.ts               用量预留、账本和上海时区
  stats.ts                连续打卡计算
  env.ts                  Worker 环境变量类型

src/shared/types.ts       前后端共享类型和文章状态
migrations/0001_initial.sql
migrations/0002_d1_object_store.sql
migrations/0003_voice_revision.sql
migrations/0004_remove_sentence_gap.sql
migrations/0005_article_audio_track.sql
migrations/0006_article_title_translation.sql
migrations/0007_glossary_jobs.sql
migrations/0008_pronunciation_cache.sql
migrations/0009_dictionary_cards.sql
migrations/0010_dictionary_pronunciation_candidates.sql
migrations/0011_article_discovery.sql
migrations/0012_discovery_health_environment.sql
migrations/0013_checkin_streak_baseline.sql
migrations/0014_article_figures.sql
wrangler.jsonc            Cloudflare 资源与模型配置
```

## 5. Cloudflare 线上资源

- Cloudflare 登录邮箱：`ldd756156663@gmail.com`
- Account ID：`e8cbfff0175c7225559981885a722da3`
- Worker：`foreign-press-reading`
- workers.dev 账号子域：`daily-margin-reader`
- D1 数据库：`foreign-press-reading`
- D1 database ID：`a7dbb2be-bc71-446c-8c70-fdda72f94b10`
- 主队列：`foreign-press-processing`
- 主队列 ID：`3463ba50e3c1433b87fce1c84900ab76`
- 死信队列：`foreign-press-processing-dlq`

Queue consumer 必须保持：

- `max_batch_size: 1`
- `max_concurrency: 1`
- `max_retries: 3`
- `retry_delay: 15`

曾经发生过 Worker 上传成功、但 Queue consumer 未注册，导致任务永远停在 `queued / attempts=0`。排障时首先执行：

```powershell
npx wrangler queues info foreign-press-processing
```

应看到 Producer 和 Consumer 都是 `worker:foreign-press-reading`，消费者数量为 1。

## 6. 服务端 Secret 与普通变量

Cloudflare Secret：

- `BAILIAN_API_KEY`
- `BAILIAN_COSY_VOICE_US`
- `APP_PASSWORD`
- `MERRIAM_WEBSTER_COLLEGIATE_KEY`
- `YOUDAO_APP_ID`
- `YOUDAO_APP_SECRET`

这些值不得写入仓库。部署新环境时必须逐项设置；修改 `APP_PASSWORD` 会让所有已有 Cookie 自动失效，
需要重新登录一次。是否已在线设置应以 `wrangler secret list` 或相应功能的线上验证为准，文档不记录
Secret 的真实值。

`wrangler.jsonc` 中的普通变量：

- `BAILIAN_COMPATIBLE_BASE_URL`
- `BAILIAN_TEXT_MODEL`
- `BAILIAN_OCR_MODEL`
- `BAILIAN_TTS_ENDPOINT`
- `BAILIAN_TTS_MODEL`
- `BAILIAN_TTS_VOICE_US`
- `BAILIAN_TTS_VOICE_GB`
- `ALLOWED_EMAIL`
- `ENVIRONMENT`

`ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD` 目前仍是占位值。当前生产认证不依赖 Cloudflare Access，而是依赖 `APP_PASSWORD` 签发的 Cookie；保留 Access JWT 验证代码用于以后可选升级。

注意：百炼 Key 曾经在历史对话中明文出现。用户当时明确选择继续使用，没有轮换。安全上仍建议未来在百炼控制台重新生成专用 Key，再更新 Worker Secret。

## 7. 登录机制

过去使用浏览器 Basic Auth，iPhone 经常重复弹出用户名和密码。现已改成：

1. 静态应用外壳可以公开加载，但所有数据 API 仍受保护。
2. `POST /api/session` 校验个人密码。
3. 服务端签发 HMAC-SHA256 Cookie：`daily_margin_session`。
4. Cookie 属性：`HttpOnly; Secure; SameSite=Lax; Path=/`，有效期一年。
5. `GET /api/session` 用于前端恢复登录。
6. `DELETE /api/session` 可清除登录。
7. API 中间件按 Session Cookie、旧 Basic Auth、Cloudflare Access JWT 的顺序兼容验证。

不能为了省事完全移除认证，否则任何得到 URL 的人都能读取文章并消耗百炼余额。

微信/QQ 登录暂不实现。它们需要开放平台应用、审核、回调域名和额外隐私配置，对单人工具没有收益。

## 8. AI 模型与调用方式

当前全部使用阿里云百炼华北 2（北京）：

- 文本：`qwen3.5-plus`
- OCR：`qwen3.5-ocr`
- 美式全文 TTS：`cosyvoice-v3.5-plus`
- 默认美式音色：`Obsidian`（Voice Design 创建的原创低沉、略带沙感、克制自然男声；不要描述为或实现成特定真人/角色的克隆）
- 默认英式音色映射：`Neil`（清晰、专业新闻播报男声；百炼目前没有明确标注的英式母语男声）

2026-08-03 起，美式文章改用 Obsidian 整篇合成，`language_hints` 固定为 `en`，并用 instruction
要求以平静、自然、克制、连贯的外刊阅读方式朗读。27 句最新文章已重配；75 句旧文章仍保留
Aiden/逐句 WAV，不要把旧文章当回归样例或批量重配。

文本和 OCR 通过百炼 OpenAI 兼容接口调用；美式 TTS 使用 CosyVoice HTTP SSE 接口，读取完整
MP3 URL 与词级时间戳。英式 `Neil` 暂时保留旧多模态逐句接口兼容路径。

查词链路使用 `qwen3.5-flash` 并行生成词形、词性、原词 IPA 和最多四个常见中文义项，相关语境义
排在首位；同时调用 Merriam-Webster 取得英文 `shortdef` 与录音，并以 Dictionary API 补充 IPA/音频。
正常词条并行完成后一次显示，不再先出现释义、稍后插入来源行；仅词形语境与韦氏结果不匹配时补查 lemma。
免费的 Dictionary API 等待上限 900 ms，不再因词形变化串行进行
第二次请求。独立 glossary Queue 先按“已掌握六级核心词汇”的水平从全文筛选可能查询的词，目标
60–100 个、硬上限 120 个，再为所有对应句子生成完整中文义项、词性和词形信息，同时预取韦氏
英文义项与录音缓存。
正常阅读点击直接命中 D1 和共享词典缓存，不再实时等待 AI；glossary 失败不影响文章 `ready`。
单词发音在阅读页和生词本统一使用有道智云音色：美音为 `youxiaodao`（有小道），英音为
`youyingying`。服务端始终提交点击到的原词并代理 MP3；有道临时失败时，才从共享
`pronunciation_cache` 选择 Merriam-Webster 或 Dictionary API 中与原词精确匹配的录音。
不再使用设备系统美音，Obsidian 仅用于整篇外刊朗读。
结果不显示例句。欧路官方 OpenAPI 只开放生词本、笔记和
语音评分等能力，没有返回词义/音标/发音的正式查词 API，因此未采用网页抓取方案。

继续使用 `qwen3.5-plus` 的原因：

- 对外刊清理、翻译、结构化 JSON 和语境查词已经足够。
- 文本费用只占单篇成本约 4%。
- `qwen3.7-plus` 实时调用更贵；`qwen3.7-max` 即使五折仍明显更贵。
- DeepSeek V4 Flash 可胜任翻译，但只能替换文本，无法替代 OCR/TTS；按当前用量每月只省几毛钱，还增加一家服务和 JSON 空输出重试风险。

## 9. 后台处理与幂等性

文章状态：

```text
uploading | extracting | needs_review | queued | translating | voicing | ready | failed
```

新流程实际使用：

```text
uploading → extracting → queued → translating → voicing → ready
```

网页文章在提取后会并行投递 `translate` 和 `figures`；`figures` 失败不阻塞翻译、配音或文章进入
`ready`。独立的 `glossary` 预热同样是非阻塞任务。

### Discovery

- Cron 表达式为 `17 */6 * * *`，每 6 小时同步一次全部官方 Feed，并为尚未同步图表的历史网页文章
  投递回填任务；管理接口 `POST /api/discovery/sync` 也会执行相同操作。
- Feed 只保存近期开源/可直接访问文章的元数据和全文检索索引。普通来源保留 90 天；VOA
  Health & Lifestyle 因 Feed 更新频率不同不套用这一清理条件。
- 网页导入限制为配置中的 HTTPS 官方域名，最多跟随 3 次仍受域名校验的重定向；HTML 上限 2 MiB，
  正文必须为 400–8,000 个英文词。
- 导入已存在的 discovery item 时直接返回原 article ID，不创建重复文章。

### Extract

- 页面已有足够文字时，直接使用浏览器提取结果。
- 无文字页面读取 D1 中的图片并调用 `qwen3.5-ocr`。
- 图片 OCR 会单独标记并逐字保留原刊中文标题。PDF 首页即使已有可用文字层也会额外上传页面图，
  以识别嵌在封面图片中的中文标题；正文仍优先使用 PDF 文字层。
- 每页调用文本模型清理版面。
- 页面清理按最多 3 页并行执行，结果仍按原页顺序合并；17 页样例原先串行约需 7 分钟。
- PDF 双栏内容会由客户端标记英文左栏和中文右栏，服务端提示词只保留英文正文。
- 完成后直接预留预算并投递 translate，不进入人工校对。

### Figures

- 只处理 `origin_type='web'` 的网页文章。候选来自原文 `figure/img/figcaption` 结构，并根据描述和 URL
  保留 chart、graph、map、diagram、infographic、data visualization 等解释性视觉内容；Logo、头像、
  人像、缩略图、广告和装饰图被排除，每篇最多 20 张。
- 图片 URL 必须为 HTTPS 且属于当前来源允许域名，最多跟随 3 次受校验的重定向；仅接受 PNG、JPEG、
  WebP、AVIF，单张上限 8 MiB。OWID 图片会请求有界宽度，避免缓存超大原图。
- 图片写入 D1 object store；`article_figures` 同时保存原图 URL、alt、caption、尺寸、状态、错误和
  `after_paragraph_position`。段落位置优先通过锚点文本匹配，失败时回退到原文索引。
- 阅读接口只把当前登录者文章的图表返回给前端；图片代理接口同样校验文章所有权。
- 单张下载失败仍保留失败记录；整个任务失败写入 `articles.figures_error`，不改变文章主状态。
- 删除文章时会一并删除缓存图表对象；重新同步成功后会清理已经不再使用的旧对象。

### Translate

- 原图或 PDF 中识别到的中文标题直接写入 `articles.title_zh`，不得改写，并跳过标题机翻；只有
  原始页面没有中文标题时才调用 Qwen Flash 翻译英文标题。
- 每批最多 4 个段落。
- 每批结果立即写入 D1。
- 模型漏掉某个 ID 时，自动对该段单独补译。
- 重试时只查询 `translation_zh` 为空的段落，不重复整篇翻译。
- 全部翻译完成后按英文句子拆分，并依次投递 glossary 预热和整篇 voice 消息。

### Glossary

- job ID 为 `{articleId}:glossary:`；Qwen Flash 先从去重后的全文候选词中选择六级以上、学术、低频、
  语义不透明或容易误解的词，并纳入熟词僻义和难辨认词形；排除意义一眼可懂的基础词、缩写和
  明显专名。候选充足时目标 60–100 个，简单文章不凑数，每篇硬限制 120 个原词。
- 入选词的每个句子语境按最多 20 条一批生成 `lemma`、原词 IPA、词性、词形说明和最多 4 个中文
  常见义项；响应数量不完整会令任务重试，已生成的完整缓存会在重试时跳过。
- 原词的韦氏英文 `shortdef` 和录音以最多 3 并发预取到共享 `pronunciation_cache`；仅原词缺少匹配
  词性时补查 lemma，因此单篇最多 240 次韦氏请求，实际会因共享缓存而更少。
- 预热结果直接写入与实时查词共用的 `lookup_cache`，只升级旧格式记录，不覆盖已有完整查词结果。
- 失败只记录 glossary job，不改变文章状态；实时查词仍是兜底路径。

### Voice

- 每篇文章一个幂等 voice job，ID 为 `{articleId}:voice:`。
- Queue 最大并发固定为 1，避免供应商限流和大音频写入竞态。
- 临时失败在前三次内保持文章状态 `voicing`，不会立刻向用户显示失败。
- 整篇 MP3、全部句子时间戳写入完成后，文章变为 `ready` 并释放预算预留。
- 文章进入 `voicing` 时前端即视为可阅读，进度页自动跳转阅读页；阅读页每 3 秒刷新一次
  音频完成度，全部完成后停止轮询。配音不再阻塞正文和翻译的使用。
- `POST /api/articles/:id/revoice` 可安全重配音：生成期间保留旧音轨，成功切换新音轨后才删除旧
  文件；保留句子 ID、正文、翻译、查词、生词和阅读进度，并通过 `voice_revision` 记录新一轮用量。
- 音轨 URL 使用对象版本参数防止 Safari/PWA 在重配后继续命中旧缓存。

### 线上效率实测（2026-08-01）

排除早期 Queue consumer 未注册造成的无效等待后，17 页样例旧流程的有效耗时约为：

- 逐页清理约 7 分钟（当时仍为串行；现已改为最多 3 页并行）。
- 翻译约 36 分钟；该任务累计尝试 9 次，是本次样例的主要异常耗时来源。
- Cherry 女声配音 75 句约 74 秒，但发生 25 次额外尝试。
- Aiden 男声重新配音 75 句约 5 分钟，全部成功。

因此不要提高 TTS Queue 并发：现有单并发已经会遇到供应商节流，且配音不是整条流程的主要
瓶颈。后续最有价值的观测是再导入 2–3 篇真实文章，确认三页并行后的提取耗时，并记录翻译
重试的具体错误类型。

任务 ID 形式：

```text
{articleId}:{step}:{itemId}
```

用量账本也使用唯一 `idempotency_key`，避免数据库重复记账。注意：模型请求成功但在写账本前崩溃，供应商仍可能实际计费；应用账本只是保护性估算，不是阿里云正式账单。

## 10. D1 数据与对象存储

主要表：

- `users`
- `settings`
- `articles`
- `pages`
- `paragraphs`
- `sentences`
- `jobs`
- `lookup_cache`
- `vocabulary`
- `reading_progress`
- `checkins`
- `usage_ledger`
- `file_objects`
- `file_chunks`
- `pronunciation_cache`
- `discovery_sources`
- `discovery_items`
- `discovery_items_fts`
- `discovery_query_cache`
- `checkin_streak_baselines`
- `article_figures`

因为没有 R2，PDF、页面图片和音频被拆成 512 KiB BLOB，写入 `file_chunks`；元数据写入 `file_objects`。数据库字段仍沿用 `original_r2_key`、`r2_key`、`audio_r2_key` 旧命名，但它们目前表示 D1 object key，不代表 R2。多图导入时客户端先压缩再写入 D1，避免手机原图体积直接消耗数据库容量。

删除文章时，应先删除原文件、页面、音频和图表的全部 object keys，再删除 article；其余关系数据由
外键级联清理。

最近迁移的职责：

- `0011_article_discovery.sql`：发现来源、Feed 条目、FTS5 搜索、中文查询缓存，以及网页文章来源字段。
- `0012_discovery_health_environment.sql`：补充健康、环境发现来源和主题数据。
- `0013_checkin_streak_baseline.sql`：为历史连续打卡天数增加可信锚点，避免旧数据缺失导致天数回退。
- `0014_article_figures.sql`：图表元数据、同步状态，并把 `figures` 加入 Queue job step 约束。

## 11. 成本估算

以已完成的 17 页样例为准：

- 英文正文约 11,000 字符。
- 文本整理、翻译和 OCR 合计约 ¥0.04/篇。
- `qwen3-tts-flash` 按 ¥0.8/万字符，约 ¥0.88/篇。
- 总计约 ¥0.92/篇。
- 每天一篇，30 天约 ¥27–30；考虑查词、较长文章和重试，建议准备 ¥35/月，充值 ¥50 较合适。

应用内部仍使用 `micro_usd` 字段和默认 5 美元月预算，这是早期 OpenAI 方案遗留的保护性单位，不等同于真实人民币账单。后续应把设置页和预算模块改为人民币与百炼官方计价。

## 12. 重要容量限制

仍需关注，但 2026-08-03 的全文 MP3 已显著缓解 WAV 容量问题：

- Cloudflare Free 单个 D1 数据库容量约 500 MB。
- 旧 75 句文章仍主要占用逐句 WAV 和文章级 WAV。
- 最新 27 句文章的 Obsidian 全文 MP3 为 4,170,331 字节；切换后其旧 27 个 WAV 和 10,137,644
  字节文章 WAV 已删除，D1 从约 92.1 MB 降至约 75.9 MB。
- 新文章不再保存逐句音频文件，容量增长会明显减缓；但图片和 MP3 仍在 D1，长期每天一篇仍应迁移 R2。

后续最高优先级应选择一种方案：

1. 启用 R2，把原 PDF 和音频迁出 D1；需要完成 Cloudflare R2 订阅/付款方式设置。
2. 已完成：新美式文章直接请求 MP3；后续可迁移旧文章或英式兼容路径。
3. 改为按需生成或只缓存实际播放过的句子。
4. 使用 iOS Web Speech 作为免费、无存储的可选模式，但音质和音色一致性会下降。
5. 定期清理旧文章及音频。

在解决容量问题前，不建议连续导入十几篇而不删除。

## 13. API 概览

认证：

- `GET /api/session`
- `POST /api/session`
- `DELETE /api/session`

文章与导入：

- `GET /api/discovery`（`q`、`topic`、`cursor`）
- `POST /api/discovery/sync`
- `POST /api/discovery/:id/import`

发现主题为 `world`、`technology`、`science`、`health`、`environment`、`culture`、`lifestyle`。商业、金融、市场和宏观经济内容在 Feed 解析阶段排除，查询阶段也会屏蔽遗留的 `business` 标签。

连续打卡支持 `checkin_streak_baselines` 历史锚点。当前账号以 2026-08-12 为第 67 天；之后只有与锚点连续的真实每日打卡才会递增，断签后按常规规则归零。
- `POST /api/imports`
- `PUT /api/imports/:id/source`
- `POST /api/imports/:id/pages`
- `POST /api/imports/:id/submit`
- `GET /api/articles`
- `GET /api/articles/:id`
- `GET /api/articles/:id/source`
- `GET /api/articles/:articleId/pages/:pageId`
- `GET /api/articles/:articleId/figures/:figureId`
- `DELETE /api/articles/:id`
- 兼容接口：`PUT /api/articles/:id/review`
- 兼容接口：`POST /api/articles/:id/confirm`
- `POST /api/articles/:id/retry`
- `POST /api/articles/:id/revoice`

音频、查词与生词：

- `GET /api/audio/:sentenceId`
- `GET /api/audio-track/:articleId`（支持 HTTP Range）
- `POST /api/lookup`
- `GET /api/lookup/audio/:id`
- `GET /api/vocabulary`
- `POST /api/vocabulary`
- `PATCH /api/vocabulary/:id`
- `DELETE /api/vocabulary/:id`

学习记录与设置：

- `GET /api/dashboard`
- `PUT /api/progress/:articleId`
- `POST /api/checkins/:articleId`
- `GET /api/settings`
- `PATCH /api/settings`
- `GET /api/usage`

## 14. 本地开发

```powershell
cd C:\Users\zhangjinglong.TONGHAO\Documents\English-Reading
npm install
Copy-Item .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

`.dev.vars` 至少需要：

```dotenv
BAILIAN_API_KEY=真实密钥
ENVIRONMENT=development
DEV_AUTH_EMAIL=reader@example.com
ALLOWED_EMAIL=reader@example.com
```

本地开发模式会通过 `DEV_AUTH_EMAIL` 绕过登录。Vite 的 `/api` 代理指向本地 Worker。

## 15. 构建、测试和部署

每次修改后执行：

```powershell
npm run typecheck
npm test
npm run build
```

2026-09-01 实测 Vitest 为 10 个测试文件、48 项测试，全部通过。覆盖预算日期、连续打卡与历史锚点、
旧 WAV 连续音轨、CosyVoice SSE/时间戳映射、六级预热候选词清理/分组/限额、免费词典与韦氏词条
解析、阅读重点词、标题提取、发现 Feed/主题筛选，以及图表候选筛选和 OWID 图片 URL 归一化。
尚缺完整 API、Queue、Playwright 和真实 WebKit 自动化测试。

数据库迁移：

```powershell
npm run db:local
npm run db:remote
```

部署：

```powershell
npx wrangler deploy
```

设置或轮换 Secret：

```powershell
npx wrangler secret put BAILIAN_API_KEY
npx wrangler secret put BAILIAN_COSY_VOICE_US
npx wrangler secret put APP_PASSWORD
npx wrangler secret put MERRIAM_WEBSTER_COLLEGIATE_KEY
npx wrangler secret put YOUDAO_APP_ID
npx wrangler secret put YOUDAO_APP_SECRET
```

## 16. 常用线上排障命令

查看文章：

```powershell
npx wrangler d1 execute DB --remote --command "SELECT id,title,status,error_message,created_at,updated_at FROM articles ORDER BY created_at DESC LIMIT 10;"
```

查看任务：

```powershell
npx wrangler d1 execute DB --remote --command "SELECT article_id,step,item_id,status,attempts,error_message FROM jobs ORDER BY created_at DESC LIMIT 100;"
```

查看翻译和音频完成度：

```powershell
npx wrangler d1 execute DB --remote --command "SELECT article_id,COUNT(*) paragraphs,SUM(translation_zh IS NOT NULL) translated FROM paragraphs GROUP BY article_id; SELECT article_id,COUNT(*) sentences,SUM(audio_status='ready') audio_ready FROM sentences GROUP BY article_id;"
```

查看 Queue：

```powershell
npx wrangler queues info foreign-press-processing
npx wrangler queues list
```

查看部署：

```powershell
npx wrangler deployments status
```

典型故障判断：

- `queued + attempts=0`：Queue 没有 consumer 或消息没有成功投递。
- `翻译结果缺少段落`：旧版整篇翻译问题；新版应分批并自动补译。
- TTS `429 Throttling.RateQuota`：检查 consumer 的 `max_concurrency=1`，让 Queue 自动重试。
- 页面一直显示旧 UI：iOS PWA Service Worker 缓存；彻底关闭 PWA/Safari 再打开，必要时删除主屏幕图标后重新添加。
- `workers.dev` 在公司电脑 TLS 失败：本地 DNS/代理可能错误解析；手机端此前可以访问。公网正确地址仍由 Cloudflare 部署输出为准。

## 17. 双语词典与单词发音（2026-08-04 更新）

- 2026-08-05 起，单词发音改用有道智云正式 TTS API 的 `youxiaodao`（有小道，英文美式
  发音）；英式设置使用 `youyingying`。始终合成点击到的原词，因此 `fans`、`audiences` 等屈折
  形式不会因权威词典缺少单独录音而禁用播放。
- 有道鉴权使用 Worker Secrets `YOUDAO_APP_ID` 和 `YOUDAO_APP_SECRET`，不得写入仓库或下发到
  浏览器。阅读页打开查词卡时会预加载同源代理 MP3，生词本在点按时加载。
- 遵守有道智云条款，不在 D1 持久缓存其音频，代理响应使用 `Cache-Control: no-store`；同一已打开
  卡片仍可从 HTMLAudioElement 内存中重复播放。
- iOS 连续点按同一发音时，客户端会先暂停当前音频、归零再播放，并用请求序号忽略前一次
  `play()` 的过期异步结果。喇叭触控区为阅读页 54px、生词本 42px，按下、加载和播放均有可见反馈，
  便于区分“没有点中”和“已点中但仍在加载”。
- 有道请求临时失败时，仅回退到 Merriam-Webster 或 Dictionary API 中与原词精确匹配的录音；
  Merriam-Webster 继续负责英文释义与署名，不再决定美式发音按钮是否可用。

- 美式单词发音不再使用 Safari `speechSynthesis`。它与 iOS 翻译 App 的原生高质量语音并非同一
  条链路，并且 Web Speech 可能在系统语音列表尚未加载时退回机械的默认音色。
- Merriam-Webster's Collegiate® Dictionary 的权威录音现在只作为有道临时故障时的备援；API key
  只保存在 `MERRIAM_WEBSTER_COLLEGIATE_KEY` Worker Secret。实测 `stillness` 返回官方录音
  `still001`。
- `POST /api/lookup` 聚合中文义项、韦氏英文精简义项、词形信息和发音；标题与发音始终使用点击到的
  原词，lemma 仅作为 `past tense and past participle of ground` 一类词形说明。
- 韦氏词条与录音 URL 写入扩展后的 `pronunciation_cache` 跨语境复用；中文义项仍按原词和句子写入
  `lookup_cache`。只缓存 URL 和结构化词条，不把 Merriam-Webster 音频复制进 D1。
- 生词本保存结构化中英文义项；中文义项默认展开，韦氏英文释义默认折叠。旧生词继续回退到原有
  `meaning_zh`，不会因迁移丢失。
- 有道不可用时，仅接受 Merriam-Webster 或 Dictionary API 中与点击原词精确匹配、口音明确的录音；
  不把 lemma 录音冒充屈折形式，也不静默退回设备系统美音。
- Merriam-Webster 非商业 API 限制为每个 key 每天 1000 次，并要求展示官方标志；当前个人单用户用量
  远低于限制。确定无录音的结果缓存 30 天，供应商临时失败不写负缓存。

## 18. 下一阶段优先事项

按优先级排序：

1. 在真实 iPhone Safari/PWA 验证发现页、文章加入阅读、正文图表位置、图表点击和加载失败布局；重点
   检查阅读页标题元信息在窄屏下始终保持单行、不拥挤。
2. 观察至少两轮定时 Feed 同步和历史图表回填，确认失败不会阻塞文章阅读，且 D1 图表对象无重复增长。
3. 在真实 iPhone Safari/PWA 上继续验证 Obsidian 全文语气及多个逐句跳转边界。
4. 增加登录、发现页导入、图表代理、一步导入、Queue 恢复和阅读音频的集成测试。
5. 将预算 UI 从美元估算改为人民币百炼实际计价。
6. 增加管理页显示 D1 存储占用和预计还能保存几篇。
7. 清理旧的人工 review/confirm 兼容代码。
8. 如果未来确有多用户需求，再考虑 Cloudflare Access 或正式 OAuth；目前不要做微信/QQ 登录。

## 19. 新对话交接提示词

在新的 Codex 对话里可以直接发送：

```text
请先完整阅读 C:\Users\zhangjinglong.TONGHAO\Documents\English-Reading\PROJECT_HANDOFF.md，
再检查当前 git status 和线上 Cloudflare 状态。继续维护“每日外刊（The Daily Margin）”项目。
不要在代码或回复中泄露百炼 API Key；保留现有用户数据；修改后运行 typecheck、test、build，
涉及线上功能时再部署。开发事实和交接决策以本文件为主，README 只作快速入口；新增功能、迁移或
重要产品决策时同步更新本文件。当前最高优先级是真实 iPhone 上的发现页、图表和窄屏阅读布局回归。
```
