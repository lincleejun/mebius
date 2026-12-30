import { isChinese, type Locale } from "./model"
const surfaceErrors = {
  noVideo: ["没找到播放器，请先播放视频。", "Start a video first."],
  noAccess: ["此页无法注入脚本，请打开普通网页。", "Open a regular web page to translate it."],
  unknown: ["操作未完成，请重试。", "Could not finish. Please retry."],
  disconnected: ["扩展已更新，请刷新页面。", "The extension changed. Reload this page."],
  access: ["请在设置中重新授权这个地址。", "Allow this endpoint in settings."],
} as const
export function explainSurfaceError(error: unknown, locale: Locale) {
  const name = error instanceof Error ? error.message : "unknown"
  const key = Object.hasOwn(surfaceErrors, name) ? (name as keyof typeof surfaceErrors) : "unknown"
  return surfaceErrors[key][isChinese(locale) ? 0 : 1]
}
const detailErrors = {
  config: ["请先选择免费接口或保存自己的 API。", "Choose a free service or save your own API first."],
  free: [
    "免费接口暂不可用，请稍后再试或手动切换。",
    "Free service unavailable. Retry later or switch services.",
  ],
  quota: ["免费额度已用完，请稍后再试或手动切换。", "Free quota exhausted. Retry later or switch services."],
  pack: [
    "这种语言还没下载。点浏览器工具栏里的 Mebius 下载。",
    "This language is not downloaded yet. Click Mebius in the toolbar to get it.",
  ],
  noLocal: [
    "这个 Chrome 没有本机翻译，请更新 Chrome 或换一个接口。",
    "This Chrome has no built-in translator. Update Chrome or choose another service.",
  ],
  pair: [
    "当前接口不支持这组语言，请更换语言或接口。",
    "Choose a supported language pair or another service.",
  ],
  indexOffline: [
    "请双击 Start-Index.command 启动哔哩哔哩翻译助手。",
    "Run Start-Index.command to start the Bilibili helper.",
  ],
  url: ["请填写 HTTPS 地址。本机服务可用 HTTP。", "Use HTTPS or a local HTTP endpoint."],
  query: ["请把密钥填在 API Key 栏，别放进地址。", "Put secrets in API key, outside the URL."],
  model: ["请填写模型 ID。", "Enter a model ID."],
  key: ["API Key 含无效字符，请重新粘贴。", "Check the characters in your API key."],
  auth: ["认证失败，请检查 API Key。", "Authentication failed. Check your API key."],
  notFound: ["找不到接口或模型，请核对地址和模型 ID。", "Check the endpoint path and model ID."],
  params: ["接口不接受请求，请核对协议和模型。", "The request was rejected. Check the protocol and model."],
  rate: ["接口限流，请稍后重试。", "Rate limit reached. Retry shortly."],
  network: ["无法连接，请检查服务和网络。", "Check your network and endpoint."],
  timeout: ["接口超时，请稍后重试。", "The endpoint timed out. Try again."],
  server: ["服务暂不可用，请稍后重试。", "Service unavailable. Try again shortly."],
  size: ["文本过长，请分段翻译。", "Split this text into smaller parts."],
  malformed: ["返回格式不符，请检查接口协议。", "Unexpected response. Check the API format."],
  nothing: ["没有可翻译的内容。", "No translatable text found."],
  speechOffline: [
    "请双击 Start-Speech.command 启动本机转写。",
    "Start the local service with Start-Speech.command, then retry.",
  ],
  noSpeech: ["先在设置中填写语音转写接口。", "Set up a speech endpoint first."],
  audioBusy: ["另一个标签页正在转写，请先停止。", "Stop audio translation in the other tab first."],
  capture: [
    "无法获取标签页音频，请重新打开扩展并重试。",
    "Could not capture this tab. Reopen the extension and retry.",
  ],
  file: ["请选择有时间轴的 SRT 或 WebVTT 字幕。", "Choose a timed SRT or WebVTT file."],
  pdf: ["无法打开 PDF，请下载后从本机打开。", "Could not load this PDF. Download and open it locally."],
  changed: ["输入内容已改变，已保留当前文字。", "The field changed. Your current text was kept."],
  canceled: ["已取消。", "Cancelled."],
} as const
const messages = /* @__PURE__ */ Object.assign({}, detailErrors, surfaceErrors)
export type Fault = keyof typeof messages
export function codeOf(err: unknown): Fault {
  const k = err instanceof Error ? err.message : String(err)
  if (err instanceof Error && err.name === "AbortError") return "canceled"
  return Object.hasOwn(messages, k) ? (k as Fault) : "unknown"
}
export function fail(code: Fault): never {
  throw new Error(code)
}
export function explain(error: unknown, locale: Locale = "system") {
  return messages[codeOf(error)][isChinese(locale) ? 0 : 1]
}
export function httpFault(status: number): Fault {
  if (status === 401 || status === 403) return "auth"
  if (status === 404) return "notFound"
  if (status === 429) return "rate"
  if (status === 408 || status === 504) return "timeout"
  if (status === 413) return "size"
  return status >= 500 ? "server" : "params"
}
