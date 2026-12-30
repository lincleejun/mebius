import { build, transform } from "esbuild"
import { readFile, mkdir, writeFile, copyFile, cp, rm, stat } from "node:fs/promises"
import { Resvg } from "@resvg/resvg-js"
import { join } from "node:path"
const out = "dist"
const pkg = JSON.parse(await readFile("package.json", "utf8"))
const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"))
if (manifest.version !== pkg.version) throw Error("package and manifest versions differ")
await rm(out, { recursive: true, force: true })
await cp("public", out, { recursive: true })
await mkdir(join(out, "icons"))
// Toolbar sizes are redrawn on whole pixels: [grid, bar thickness, bar spacing, top, side, corner].
// The 64 px master covers 64 and up. A light tile keeps both inks readable on light and dark toolbars.
const small = {
  16: [16, 2, 6, 2, 2, 4],
  24: [24, 2, 8, 5, 4, 5.5],
  32: [32, 3, 10, 7, 6, 7],
  48: [48, 4, 16, 10, 8, 11],
}
function lens([n, thick, pitch, top, side, corner]) {
  const face = (y, edge) => +(n / 2 + edge * n * 0.1 + 0.2 * (n / 2 - y)).toFixed(2)
  const rows = [top, top + pitch]
  const source = rows
    .map((y) => `M${side} ${y}H${face(y, -1)}L${face(y + thick, -1)} ${y + thick}H${side}z`)
    .join("")
  const target = rows
    .map((y) => y + pitch / 2)
    .map((y) => `M${face(y, 1)} ${y}H${n - side}V${y + thick}H${face(y + thick, 1)}z`)
    .join("")
  const bend = rows
    .map((y) => [y, y + pitch / 2])
    .map(
      ([a, b]) =>
        `M${face(a, -1)} ${a}L${face(b, 1)} ${b}L${face(b + thick, 1)} ${b + thick}L${face(a + thick, -1)} ${a + thick}z`,
    )
    .join("")
  const slab = `M${face(0, -1)} 0H${face(0, 1)}L${face(n, 1)} ${n}H${face(n, -1)}z`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}">
<rect width="${n}" height="${n}" rx="${corner}" fill="#fcfdfe"/><path d="${slab}" fill="#2b7fe0" opacity="${n === 16 ? 0.3 : 0.2}"/>${n === 16 ? "" : `<path d="${bend}" fill="#7aaeea"/>`}
<path d="${source}" fill="#0d1b27"/><path d="${target}" fill="#1f74d8"/>
<rect x=".5" y=".5" width="${n - 1}" height="${n - 1}" rx="${corner - 0.5}" fill="none" stroke="#0d1b27" stroke-opacity=".2"/></svg>`
}
const master = await readFile("src/assets/parallel.svg", "utf8")
for (const width of [16, 24, 32, 48, 64, 128, 256]) {
  const svg = small[width] ? lens(small[width]) : master
  const pixels = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render()
  await writeFile(join(out, "icons", width + ".png"), pixels.asPng())
}
const lib = "node_modules/pdfjs-dist"
await mkdir(out + "/pdfjs")
await copyFile(lib + "/LICENSE", out + "/pdfjs/LICENSE.txt")
for (const name of ["pdf.worker.min.mjs", "pdf.renderer.min.mjs"])
  await copyFile(lib + "/build/" + name, out + "/pdfjs/" + name)
for (const folder of ["cmaps", "standard_fonts", "iccs", "wasm"]) {
  await cp(join(lib, folder), join(out, "pdfjs", folder), {
    recursive: true,
    filter: (name) => !name.toLowerCase().includes("quickjs"),
  })
}
// Mebius: the port comes from the same file the local service reads. MEBIUS_DEFAULTS=upstream is for the e2e suite.
let port = 7887
try {
  port = JSON.parse(await readFile(".local/mebius.json", "utf8")).port || port
} catch {}
const base = {
  define: {
    __MEBIUS_PORT__: String(Number(process.env.MEBIUS_PORT) || port),
    __MEBIUS_LOCAL__: String(process.env.MEBIUS_DEFAULTS !== "upstream"),
  },
  bundle: true,
  outdir: out,
  target: "chrome131",
  minify: !process.env.READABLE,
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
  loader: { ".css": "text" },
}
const inlineStyles = {
  name: "shadow-styles",
  setup(builder) {
    builder.onLoad({ filter: /\.css$/ }, async ({ path }) => {
      const css = await readFile(path, "utf8")
      const result = await transform(css, {
        loader: "css",
        minify: base.minify,
        target: base.target,
        charset: "utf8",
      })
      return { loader: "text", contents: result.code }
    })
  },
}
await Promise.all([
  build({
    ...base,
    format: "esm",
    plugins: [inlineStyles],
    entryPoints: {
      engine: "src/content/index.ts",
      worker: "src/background/worker.ts",
      popup: "src/ui/popup.ts",
      pdf: "src/pdf/viewer.ts",
      offscreen: "src/video/offscreen.ts",
      pcm: "src/video/pcm.ts",
    },
  }),
  build({
    ...base,
    format: "iife",
    plugins: [inlineStyles],
    entryPoints: { content: "src/content/bootstrap.ts", float: "src/content/float.ts" },
  }),
  build({
    ...base,
    loader: { ".css": "css" },
    entryPoints: { ui: "src/ui/ui.css", reader: "src/pdf/reader.css" },
  }),
])
const sizes = await Promise.all(
  ["content", "float", "engine", "worker", "popup", "pdf"].map(
    async (name) => name + " " + (await stat(out + "/" + name + ".js")).size + " B",
  ),
)
console.log("Mebius", pkg.version, "·", sizes.join(" · "))
