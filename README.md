# 每日外刊

个人英文外刊阅读 PWA。可以直接浏览、搜索精选英文来源，也可以在 iPhone 或 Windows 选择一份 PDF/图片；系统自动完成文字提取、OCR、段落整理、中文翻译和逐句配音，完成后直接进入双语阅读。

线上地址：<https://foreign-press-reading.daily-margin-reader.workers.dev>

完整的架构、部署、排障和项目交接信息见 [PROJECT_HANDOFF.md](./PROJECT_HANDOFF.md)。

## 当前流程

1. 在“发现”中搜索近期精选文章并点“加入阅读”，或选择一份 PDF、1–30 张图片/HEIC。
2. 浏览器优先用 PDF.js 提取文字；文字不足的页面转成 JPEG。
3. Cloudflare Queue 自动执行正文提取、图表缓存、翻译和配音。
4. 翻译按最多 4 段一批生成，缺段时自动逐段补译。
5. 音频单并发生成，避免百炼 TTS 限流。
6. 状态变为 `ready` 后自动进入阅读页。

发现页每 6 小时从 VOA Learning English、Global Voices、Our World in Data 和 NASA/JPL 的官方 Feed 同步一次元数据，并提供世界、科技、科学、健康、环境、文化和生活主题；商业、金融、市场及宏观经济内容会在同步时排除。只有用户明确加入阅读后才抓取正文并产生 AI/TTS 成本；不绕过登录、验证码或付费墙。

网页文章中的数据图、地图、信息图和解释性示意图会缓存并按原文位置插入阅读页；新闻照片、头像、Logo 和装饰图会被过滤。历史网页文章由定时任务自动补齐，不会重做翻译或配音。

没有人工校对、标题填写或二次确认步骤。

## 本地运行

需要 Node.js 20+、Cloudflare 账号和华北 2（北京）百炼 API Key。

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

在 `.dev.vars` 中填写 `BAILIAN_API_KEY`。该文件已被 Git 忽略，不得提交。

- 前端：<http://localhost:5173>
- Worker API：<http://localhost:8787>

## 验证与部署

```powershell
npm run typecheck
npm test
npm run build
npm run db:remote
npx wrangler deploy
```

服务端 Secret：

```powershell
npx wrangler secret put BAILIAN_API_KEY
npx wrangler secret put APP_PASSWORD
```

不要把任何真实密钥或密码写入代码、配置模板、日志或提交记录。
