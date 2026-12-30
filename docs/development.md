# 开发说明

## 试用浏览器

在 macOS 上先运行 `npm ci`、`npx playwright install chromium`、`npm run build` 和 `npm run demo:media`，再双击 [Start-Preview.command](../Start-Preview.command)。它会打开独立的 Chrome for Testing，加载 `dist/`，并提供短文、输入框、两页 PDF 和一段 26 秒的视频。试用浏览器使用临时配置，退出后清除，不影响日常 Chrome。

## 构建与测试

Node.js 22.13+ 或 24+。浏览器回归还需要 FFmpeg 和 Playwright Chromium。试用素材生成使用 macOS 的 `say`。

```sh
npm ci
npx playwright install chromium
npm run verify
npm run package
```

- `npm run check` 运行 TypeScript 检查，`npm test` 运行单元测试，`npm run e2e` 构建并在隔离浏览器里走用户入口。默认测试使用回环地址上的测试服务。
- `npm run bench` 测试一万个段落的页面，`npm run soak -- 4 38 demo` 测试多轮翻译、滚动、暂停与恢复。
- `npm run design` 根据资源和证据截图生成离线预览、图标和配色包。`npm run design:check` 验证 43 个界面、六个场景、主题和下载。`npm run design:shots` 从本地样例采集新的截图，输出在 `.local/review-shots`，不会直接替换证据或上传。核对后把它们复制到 `docs/evidence/0.2.0/`，再运行 `npm run design`。
- `npm run study:float -- 250 trial` 检查悬浮按钮连续翻译与恢复、帧耗时、内存及嵌套页面。`npm run upgrade:check -- path/to/rove-translate-0.1.0.zip` 用临时配置核对升级前后的设置。
- `npm run live:free -- --full` 用独立浏览器和自制样例实测三个直连接口，会消耗相应免费额度。单独启动两个本机助手后，加 `--speech --index` 可验证转写和 Index。普通自动化回归不依赖公网服务。
- `npm run reuse`、`npm run playback`、`npm run study:pdf`、`npm run study:input` 分别覆盖反复开关、连续字幕播放、长文档、空闲恢复与中英混写。后两项可用参数控制页数或轮数。`npm run study:audio` 播放无字幕样片，验证真实采集与本地测试接口之间的音频格式、顺序和停止行为。播放、音频和文档测试需要先准备试读素材。
- `npm run study:slow` 让本地服务延迟返回，验证正文超时期间的输入框响应和限流后的重试。`npm run study:scale` 在五档屏幕像素比下检查工具栏和 PDF。
- `npm run demo:media` 在本机生成试用素材，`npm run preview` 启动隔离的试用浏览器。`npm run preview:check -- --free` 使用 Google 网页接口验证试读入口。
- `node scripts/speech-corpus.mjs` 在 `.local/asr` 生成转写测试素材，`npm run study:speech -- <名称>` 用它们跑一遍转写代码，统计断句、错漏字、等待时间和计费倍数，方法和结果见 [speech.md](speech.md)。需要先启动本机转写服务。
- `npm run speech:setup` 可重建可选转写服务，需要 Git、CMake、C++ 工具链及约 547 MiB 的模型下载。`npm run speech` 仅监听 `127.0.0.1:7887`。
- `npm run live`、`npm run live:speech` 与 `npm run preview:check` 会使用本机实际配置的端点，可能产生调用费用。前两项需要启动本机转写服务。它们不属于默认测试。
