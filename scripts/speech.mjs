import { createServer, request } from "node:http"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as wait } from "node:timers/promises"
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// Mebius: 一个进程同时管转写（whisper.cpp）和翻译转发。两样各自可缺，缺的那条路由返回 503。
const built = resolve(root, ".local/whisper/build/bin/whisper-server")
const cli = process.env.MEBIUS_WHISPER || (existsSync(built) ? built : "whisper-server")
const model = process.env.MEBIUS_WHISPER_MODEL || resolve(root, ".local/ggml-large-v3-turbo-q5_0.bin")
const hasSpeech = existsSync(model)
// .local/mebius.json: { "upstreams": { "<模型名>": { "url": ".../v1", "key": "...", "model": "<可选，改写模型名>" }, "*": {…} } }
// Key 只在这个文件里（.local/ 已在 .gitignore），不进浏览器。
const configPath = process.env.MEBIUS_CONFIG || resolve(root, ".local/mebius.json")
// 没有配置文件时走本机 Claude Code 的无头模式（claude -p），用登录着的订阅，不需要 Key。
const claude = (model) => ({ cli: process.env.MEBIUS_CLAUDE || "claude", model })
let upstreams = { haiku: claude("haiku"), sonnet: claude("sonnet"), "*": claude("haiku") }
let port = 7887
try {
  const config = JSON.parse(readFileSync(configPath, "utf8"))
  upstreams = { ...upstreams, ...config.upstreams }
  if (config.port) port = config.port
} catch (e) {
  if (e.code !== "ENOENT") {
    console.error("读不了 " + configPath + "：" + e.message)
    process.exit(1)
  }
}
// 一条消息的内容 → 文字。图片（扫描版 PDF 的页面）存成临时文件，文字里写上路径让 CLI 自己去读。
let shot = 0
function flatten(content, files) {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return null
  const out = []
  for (const part of content) {
    const data = part?.type === "image_url" && /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(part.image_url?.url)
    if (part?.type === "text" && typeof part.text === "string") out.push(part.text)
    else if (data) {
      const file = local + "/page-" + ++shot + ".jpg"
      writeFileSync(file, Buffer.from(data[1], "base64"))
      files.push(file)
      out.unshift("Read the image file " + file + " first; it is the page the following refers to.")
    } else return null
  }
  return out.join("\n")
}
// 每个请求起一个无头 CLI（claude -p 或 agy -p）：不读用户设置和 MCP、不存会话，只做一问一答。
// ponytail: 每次冷启动 claude 约 3 秒、agy 十几秒；嫌慢再换成常驻的 stream-json 进程。
function headless(up, body, res, end) {
  const files = []
  const done = (...a) => {
    for (const f of files) rmSync(f, { force: true })
    end(...a)
  }
  const parts = (role) =>
    (body.messages || []).filter((m) => (m.role === "system") === role).map((m) => flatten(m.content, files))
  const system = parts(true).join("\n"), user = parts(false)
  if (!user.length || user.includes(null)) return done(400, "text or JPEG messages only")
  const agy = /(^|\/)agy$/.test(up.cli)
  const args = agy
    ? [
        "--model", up.model, "--output-format", "json", "--print-timeout", "110s", "--disable-slash-commands",
        "--sandbox", "-p=" + [system, ...user].filter(Boolean).join("\n\n"),
      ]
    : [
        "-p", "--model", up.model, "--system-prompt", system || "You are a translator.",
        ...(files.length ? ["--tools", "Read", "--allowedTools", "Read"] : ["--tools", ""]),
        "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
        "--no-session-persistence", "--output-format", "json",
      ]
  const child = spawn(up.cli, args, { cwd: local, stdio: ["pipe", "pipe", "ignore"] })
  const timer = setTimeout(() => child.kill("SIGKILL"), 120000)
  res.on("close", () => {
    if (!res.writableFinished) child.kill("SIGKILL")
  })
  let out = ""
  child.stdout.setEncoding("utf8").on("data", (c) => (out += c))
  child.on("error", () => done(502, "cannot start " + up.cli))
  child.on("close", () => {
    clearTimeout(timer)
    if (res.writableEnded) return
    try {
      const reply = JSON.parse(out)
      const content = agy ? reply.status === "SUCCESS" && reply.response : !reply.is_error && reply.result
      if (typeof content !== "string") return done(502, String(reply.result || reply.status || "failed").slice(0, 300))
      for (const f of files) rmSync(f, { force: true })
      res.end(JSON.stringify({ model: up.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }] }))
    } catch {
      done(502, up.cli + " failed")
    }
  })
  child.stdin.on("error", () => {})
  child.stdin.end(agy ? "" : user.join("\n"))
}
async function forward(req, res, end) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    if ((size += c.length) > 2_000_000) return end(413)
    chunks.push(c)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch {
    return end(400)
  }
  // 带图片的请求（扫描版 PDF）优先走 vision 这一项，没配就用同一个模型
  const seeing = JSON.stringify(body?.messages ?? "").includes('"image_url"')
  const up = (seeing && upstreams.vision) || upstreams[body?.model] || upstreams["*"]
  if (up?.cli) return headless(up, body, res, end)
  if (!up?.url) return end(503, "no upstream for model " + body?.model)
  if (up.model) body.model = up.model
  const stop = new AbortController()
  res.on("close", () => {
    if (!res.writableFinished) stop.abort()
  })
  try {
    const reply = await fetch(up.url.replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(up.key ? { Authorization: "Bearer " + up.key } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(120000)]),
    })
    res.statusCode = reply.status
    res.setHeader("Content-Type", reply.headers.get("content-type") || "application/json")
    for await (const c of reply.body) res.write(c)
    res.end()
  } catch {
    if (!res.headersSent) end(502)
    else res.destroy()
  }
}
const local = mkdtempSync("/tmp/rove-speech-")
const socketPath = local + "/speech.sock"
const PORT = Number(process.env.MEBIUS_PORT) || port
const path = "/v1/audio/transcriptions"
const worker = hasSpeech
  ? spawn(cli, ["-m", model, "--host", socketPath, "--inference-path", path, "-l", "auto", "-nt", "-t", "4"], {
      cwd: local,
      stdio: "ignore",
    })
  : null
let stop = false
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json")
  res.setHeader("Cache-Control", "no-store")
  const end = (status, text = "") => {
    res.statusCode = status
    res.end(JSON.stringify({ text }))
  }
  if (
    req.headers.host !== "127.0.0.1:" + PORT ||
    (req.headers.origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin))
  )
    return end(403)
  if (req.url === "/health" && req.method === "GET") return end(200, "ready")
  if (req.url === "/v1/models" && req.method === "GET")
    return res.end(JSON.stringify({ data: Object.keys(upstreams).map((id) => ({ id, object: "model" })) }))
  if (req.url === "/v1/chat/completions" && req.method === "POST") return forward(req, res, end)
  if (req.url !== path || req.method !== "POST") return end(404)
  if (!worker) return end(503)
  if (
    !req.headers["content-type"]?.startsWith("multipart/form-data") ||
    !(Number(req.headers["content-length"]) <= 1000000)
  )
    return end(400)
  try {
    const input = new Request("http://127.0.0.1/", {
      headers: { "Content-Type": req.headers["content-type"] },
      method: "POST",
      body: req,
      duplex: "half",
    })
    const data = await input.formData()
    const file = data.get("file")
    if (!(file instanceof Blob) || file.size < 46 || file.size > 960044) return end(400)
    const bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") return end(400)
    const fields = new FormData()
    fields.set("file", new Blob([bytes], { type: "audio/wav" }), "chunk.wav")
    const detail = data.get("response_format") === "verbose_json"
    fields.set("response_format", detail ? "verbose_json" : "json")
    for (const name of ["prompt", "language"]) {
      const value = data.get(name)
      if (typeof value === "string" && value && value.length <= 1000) fields.set(name, value)
    }
    const body = new Response(fields)
    const raw = Buffer.from(await body.arrayBuffer())
    const call = request(
      {
        socketPath,
        path,
        method: "POST",
        headers: { "Content-Type": body.headers.get("content-type"), "Content-Length": raw.length },
      },
      (reply) => {
        let text = ""
        reply.setEncoding("utf8")
        reply.on("data", (c) => {
          text += c
        })
        reply.on("end", () => {
          try {
            const value = JSON.parse(text)
            if (reply.statusCode !== 200 || typeof value.text !== "string") return end(502)
            if (!detail || !Array.isArray(value.segments)) return end(200, value.text.trim())
            const segments = value.segments.map(({ text, avg_logprob, no_speech_prob }) => ({
              text: String(text),
              avg_logprob,
              no_speech_prob,
            }))
            res.end(JSON.stringify({ text: value.text.trim(), language: value.language, segments }))
          } catch {
            end(502)
          }
        })
      },
    )
    call.on("error", () => {
      if (!res.writableEnded) end(502)
    })
    call.setTimeout(17000, () => call.destroy())
    res.on("close", () => {
      if (!res.writableFinished) call.destroy()
    })
    call.end(raw)
  } catch {
    end(400)
  }
})
server.requestTimeout = 10000
server.maxConnections = 6
function shutdown() {
  if (stop) return
  stop = true
  server.close()
  server.closeAllConnections()
  if (worker) worker.kill("SIGTERM")
  else rmSync(local, { recursive: true, force: true })
}
worker?.on("error", () => {
  console.error("启动不了 " + cli)
  process.exitCode = 1
  shutdown()
  rmSync(local, { recursive: true, force: true })
})
worker?.on("exit", (code) => {
  if (!stop) {
    console.error("Whisper 未能保持运行，请检查模型和本机环境。")
    process.exitCode = code || 1
    shutdown()
  }
  rmSync(local, { recursive: true, force: true })
})
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
process.on("SIGHUP", shutdown)
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? "本机 " + PORT + " 端口已被占用，在 .local/mebius.json 里改 port 后重新 npm run build。" : "本地转写启动失败。")
  process.exitCode = 1
  shutdown()
})
for (let i = 0; worker && i < 400 && !existsSync(socketPath) && !stop; i++) await wait(100)
if (worker && !existsSync(socketPath)) {
  shutdown()
  process.exitCode = 1
} else if (!stop)
  server.listen(PORT, "127.0.0.1", () => {
    console.log("Mebius 本机服务已就绪，关闭窗口或按 Ctrl+C 停止。")
    console.log(worker ? "转写 http://127.0.0.1:" + PORT + path : "转写未启用（没有模型，npm run speech:setup）")
    const names = Object.keys(upstreams)
    console.log("翻译 http://127.0.0.1:" + PORT + "/v1  模型：" + names.join("、"))
  })
