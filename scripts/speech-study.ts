// Plays the clips from `node scripts/speech-corpus.mjs` through the live transcription code and scores what a
// viewer would have seen: where lines break, wrong and lost words, and the wait from the last word to its translation.
// Audio runs on a simulated clock that stops while a request is out, so a run takes the time of its requests.
//   npm run study:speech -- <tag> [clip ...] [--live] [--plain] [--hint] [--brief] [--trace]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { transcribe, translate } from "../src/background/transport"
import { isTarget } from "../src/core/language"
import { localService, type Endpoint, type Language } from "../src/core/model"
import { SpeechFrames } from "../src/video/audio"
import { Listener, Reel } from "../src/video/speech"
import { stops } from "../src/video/youtube"

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"))
const [tag = "latest", ...only] = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const live = flags.includes("--live")
const plain = flags.includes("--plain")
const dir = resolve(".local/asr")
const speech: Endpoint = { url: "http://127.0.0.1:7887/v1/audio/transcriptions", model: "whisper-1", key: "" }
type Clip = { lang: string; text?: string; kind: string; music?: number }
const clips: Record<string, Clip> = JSON.parse(readFileSync(dir + "/clips/clips.json", "utf8"))

export class Clock {
  now = 0
  private from = performance.now()
  private busy = new Set<Promise<unknown>>()
  private waits: { at: number; go: () => void }[] = []
  // Real work takes as long on this clock as it really took.
  async work<T>(job: () => Promise<T>): Promise<T> {
    if (live) return job()
    const from = this.now
    const t0 = performance.now()
    const run = job()
    const mark = run.catch(() => {})
    this.busy.add(mark)
    try {
      return await run
    } finally {
      this.busy.delete(mark)
      await this.until(from + (performance.now() - t0) / 1000)
    }
  }
  until(at: number) {
    if (live) return sleep(Math.max(0, (at - this.now) * 1000)).then(() => {})
    return new Promise<void>((go) => {
      if (at <= this.now) go()
      else this.waits.push({ at, go })
    })
  }
  after = (seconds: number, run: () => void) => {
    let on = true
    void this.until(this.now + seconds).then(() => on && run())
    return () => {
      on = false
    }
  }
  async advance(seconds: number) {
    if (live) {
      const target = this.now + seconds
      await sleep(Math.max(0, this.from + target * 1000 - performance.now()))
      this.now = target
      return
    }
    this.now += seconds
    const due = this.waits.filter((w) => w.at <= this.now).sort((a, b) => a.at - b.at)
    this.waits = this.waits.filter((w) => w.at > this.now)
    for (const w of due) w.go()
    do await new Promise((r) => setImmediate(r))
    while (this.busy.size && (await Promise.all(this.busy)))
  }
}

export type Shown = { at: number; source: string; target: string; state?: string }
export interface Rig {
  clock: Clock
  lang: string
  pair: { from: "auto"; to: Language; revision: number }
  transcribe: typeof transcribe
  endpoint: Endpoint
  translate(text: string, signal: AbortSignal): Promise<string>
  show(source: string, target: string, state?: string): void
}
type Pipe = { push(channels: Float32Array[]): void; stop?(): void }

function samples(file: string) {
  const b = readFileSync(file)
  let at = 12
  while (b.toString("ascii", at, at + 4) !== "data") at += 8 + b.readUInt32LE(at + 4)
  const pcm = new Int16Array(b.buffer, b.byteOffset + at + 8, b.readUInt32LE(at + 4) >> 1)
  return Float32Array.from(pcm, (v) => v / 32768)
}

// Words for spaced scripts, one character each for Chinese and Japanese.
type Token = { text: string; after: string; end?: number }
const piece = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{M}\p{N}]+(?:['’][\p{L}]+)*/gu
function tokens(text: string): Token[] {
  const out: Token[] = []
  let last = 0
  for (const m of text.normalize("NFKC").toLowerCase().matchAll(piece)) {
    if (out.length) out.at(-1)!.after = text.slice(last, m.index)
    out.push({ text: m[0].replace("’", "'"), after: "" })
    last = m.index + m[0].length
  }
  if (out.length) out.at(-1)!.after = text.slice(last)
  return out
}
// For each token of `a`, the token of `b` it lines up with, and the count of each kind of difference.
function align(a: Token[], b: Token[]) {
  const n = a.length,
    m = b.length
  const cost = new Uint32Array((n + 1) * (m + 1))
  const w = m + 1
  for (let i = 0; i <= n; i++) cost[i * w] = i
  for (let j = 0; j <= m; j++) cost[j] = j
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      cost[i * w + j] = Math.min(
        cost[(i - 1) * w + j - 1] + (a[i - 1].text === b[j - 1].text ? 0 : 1),
        cost[(i - 1) * w + j] + 1,
        cost[i * w + j - 1] + 1,
      )
  const to = new Int32Array(n).fill(-1)
  let wrong = 0,
    extra = 0,
    lost = 0
  for (let i = n, j = m; i > 0 || j > 0;) {
    const here = cost[i * w + j]
    if (i && j && here === cost[(i - 1) * w + j - 1] + (a[i - 1].text === b[j - 1].text ? 0 : 1)) {
      if (a[i - 1].text !== b[j - 1].text) wrong++
      to[--i] = --j
    } else if (i && here === cost[(i - 1) * w + j] + 1) {
      extra++
      i--
    } else {
      lost++
      j--
    }
  }
  return { to, wrong, extra, lost }
}
const stop = new RegExp(`[.!?…${stops}]`)
const comma = /[,;:，、；：—–]/
const pick = (values: number[], q: number) =>
  values.length
    ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]
    : NaN
const round = (n: number, k = 10) => Math.round(n * k) / k

async function play(name: string, make: (rig: Rig) => Pipe) {
  const clip = clips[name]
  const audio = samples(dir + "/clips/" + name + ".wav")
  const clock = new Clock()
  const shown: Shown[] = []
  const stopped = new AbortController()
  let billed = 0,
    requests = 0
  const to: Language = clip.lang === "zh" ? "en" : "zh-CN"
  const pipe = make({
    clock,
    lang: clip.lang,
    endpoint: speech,
    pair: { from: "auto", to, revision: 0 },
    transcribe: (...args: Parameters<typeof transcribe>) => {
      // A service that knows only the plain request.
      if (plain && args[3]) return Promise.reject(new Error("params"))
      const length = (args[1].size - 44) / 32000
      billed += length
      requests++
      const from = clock.now
      const t0 = performance.now()
      return clock
        .work(() => transcribe(...args))
        .then((heard) => {
          if (flags.includes("--trace"))
            console.log(
              `  · ${round(length)}s sent at ${round(from)}, ${round((performance.now() - t0) / 1000)}s: ${heard.text}`,
            )
          return heard
        })
    },
    translate: (text, signal) =>
      clock.work(async () => {
        const [line] = await translate(
          localService,
          { texts: [text], from: "auto", to, revision: 0, purpose: "caption" },
          signal,
        )
        return line
      }),
    show: (source, target, state) => shown.push({ at: clock.now, source, target, state }),
  })
  const block = 960
  for (let at = 0; at < audio.length + 48000 * 6; at += block) {
    const part = at < audio.length ? audio.subarray(at, at + block) : new Float32Array(block)
    pipe.push([part])
    await clock.advance(part.length / 48000)
  }
  pipe.stop?.()
  stopped.abort()

  // What was on screen, one row for each new original line.
  const rows: { source: string; target: string; at: number; done?: number }[] = []
  for (const e of shown) {
    if (!e.source) continue
    let row = rows.findLast((r) => r.source === e.source)
    if (!row || rows.at(-1) !== row) rows.push((row = { source: e.source, target: "", at: e.at }))
    if (e.target && !row.target) {
      row.target = e.target
      row.done = e.at
    }
  }
  const length = audio.length / 48000
  const base = { clip: name, kind: clip.kind, seconds: round(length), lines: rows.length, requests }
  const cost = round(billed / length, 100)
  if (clip.kind === "no speech") return { ...base, cost, invented: rows.map((r) => r.source), rows }

  const heard: Token[] = JSON.parse(
    readFileSync(dir + "/ref/" + name + ".json", "utf8"),
  ).transcription.flatMap((t: { text: string; offsets: { to: number } }) =>
    tokens(t.text).map((k) => ({ ...k, end: t.offsets.to / 1000 })),
  )
  const offline = JSON.parse(readFileSync(dir + "/ref/" + name + ".json", "utf8"))
    .transcription.map((t: { text: string }) => t.text)
    .join("")
  const truth = tokens(clip.text ?? offline)
  const marked = [clip.text, offline].find((t) => t && (t.match(new RegExp(stop, "g"))?.length ?? 0) > 2)
  const marks = marked ? tokens(marked) : truth
  const said = rows.flatMap((r, line) => tokens(r.source).map((t) => ({ ...t, line })))
  const score = align(said, truth)
  const breaks = align(said, marks).to
  const times = align(said, heard).to
  const ends = { sentence: 0, clause: 0, middle: 0 }
  const wait: number[] = [],
    waitSource: number[] = []
  rows.forEach((row, line) => {
    let last = said.findLastIndex((t) => t.line === line)
    if (last < 0) return
    const first = said.findIndex((t) => t.line === line)
    let b = last
    while (b > first && breaks[b] < 0) b--
    const after = breaks[b] < 0 ? "" : marks[breaks[b]].after
    const kind =
      stop.test(after) || breaks[b] === marks.length - 1
        ? "sentence"
        : comma.test(after)
          ? "clause"
          : "middle"
    ends[kind]++
    Object.assign(row, { ends: kind })
    while (last > first && times[last] < 0) last--
    if (times[last] < 0) return
    const spoken = heard[times[last]].end!
    waitSource.push(row.at - spoken)
    if (row.done !== undefined) wait.push(row.done - spoken)
    Object.assign(row, { spoken: round(spoken), at: round(row.at), done: row.done && round(row.done) })
  })
  return {
    ...base,
    ...ends,
    words: truth.length,
    wrong: score.wrong,
    lost: score.lost,
    extra: score.extra,
    errors: round(((score.wrong + score.lost + score.extra) / truth.length) * 100),
    untranslated: rows.filter((r) => !r.target).length,
    wait: round(pick(wait, 0.5)),
    wait90: round(pick(wait, 0.9)),
    waitSource: round(pick(waitSource, 0.5)),
    cost,
    rows,
  }
}

function listen(rig: Rig): Pipe {
  const reel = new Reel(rig.show, rig.clock.after, () => rig.clock.now)
  const listener = new Listener({
    language: flags.includes("--hint") ? rig.lang : undefined,
    transcribe: (wav, hints, signal) => rig.transcribe(rig.endpoint, wav, signal, hints),
    translate: (text, signal) =>
      isTarget(text, rig.pair) ? Promise.resolve(text) : rig.translate(text, signal),
    line: (...row) => reel.line(...row),
    mood: (mood) => {
      reel.wait(mood === "hearing")
      if (mood && mood !== "hearing") console.log(`  ~ ${mood} at ${round(rig.clock.now)}`)
    },
    end: (error) => console.log("  ! stopped: " + error),
    after: rig.clock.after,
  })
  const frames = new SpeechFrames(
    48000,
    (phrase) => listener.hear(phrase),
    () => listener.voice(),
  )
  return { push: (channels) => frames.push(channels) }
}
const results = []
for (const name of only.length ? only : Object.keys(clips)) {
  const result = await play(name, listen)
  results.push(result)
  const { rows, ...summary } = result
  console.log(JSON.stringify(summary))
  if (!flags.includes("--brief"))
    for (const r of rows)
      console.log(
        `  ${String((r as { spoken?: number }).spoken ?? "").padStart(5)} ${String(r.at).padStart(5)} ${String(r.done ?? "").padStart(5)}  ${(r as { ends?: string }).ends?.[0] ?? " "}  ${r.source}  ⟶  ${r.target}`,
      )
}
mkdirSync(".local/metrics", { recursive: true })
writeFileSync(
  `.local/metrics/speech-${tag.replace(/[^-a-z0-9]/gi, "")}.json`,
  JSON.stringify(results, null, 2) + "\n",
)
