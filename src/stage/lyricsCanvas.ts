import type { LyricLine, Track } from '../types'

export type LyricMode = 'spotlight' | 'flow' | 'matte' | 'stars' | 'chat'

interface LyricFrame {
  width: number
  height: number
  time: number
  track: Track
  mode: LyricMode
  bilingual: boolean
  cover: HTMLImageElement | null
  backdrop?: HTMLCanvasElement | HTMLVideoElement
  phase: number
  safeTop?: number
  safeBottom?: number
}

type Ctx = CanvasRenderingContext2D
interface Row {
  text: string
  start: number
  end: number
  width: number
}
interface TypeBlock {
  rows: Row[]
  font: string
  size: number
  leading: number
  height: number
}
interface View {
  x: number
  y: number
  w: number
  h: number
  fullW: number
  fullH: number
}
interface Timing {
  start: number
  end: number
  lo: number
  hi: number
  text: string
}

const sans = '"Folia Sans", "Arial", "Noto Sans CJK SC", sans-serif'
const serif = '"Times New Roman", "Noto Serif CJK JP", serif'
const ink = '#191d21'
const paper = '#e6e7df'
const light = '#f7f8f4'
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
const settle = (t: number) => 1 - (1 - clamp(t)) ** 4
const wrapped = new Map<string, Row[]>()
const timings = new WeakMap<LyricLine, Timing[]>()

function setFont(
  ctx: Ctx,
  size: number,
  weight: number,
  family = sans,
): string {
  ctx.font = `${weight} ${size}px ${family}`
  return ctx.font
}

// Preserve string offsets so the same timeline can illuminate a wrapped line.
function wrap(ctx: Ctx, text: string, width: number): Row[] {
  const key = `${ctx.font}\n${Math.round(width)}\n${text}`
  const hit = wrapped.get(key)
  if (hit) return hit
  const rows: Row[] = []
  const parts =
    text.match(/\n|[^\S\n]+|[\p{Script=Latin}\p{Number}'’\-]+|./gu) || []
  let buffer = '',
    start = 0,
    offset = 0
  const flush = () => {
    const s = buffer.trimEnd()
    if (s)
      rows.push({
        text: s,
        start,
        end: start + s.length,
        width: ctx.measureText(s).width,
      })
    buffer = ''
  }
  for (const part of parts) {
    if (part === '\n') {
      flush()
      start = ++offset
      continue
    }
    if (buffer && ctx.measureText(buffer + part).width > width) flush()
    if (!buffer) start = offset
    if (!buffer && !part.trim()) {
      offset += part.length
      continue
    }
    if (ctx.measureText(part).width > width && part.trim()) {
      for (const c of part) {
        if (buffer && ctx.measureText(buffer + c).width > width) {
          flush()
          start = offset
        }
        buffer += c
        offset += c.length
      }
    } else {
      buffer += part
      offset += part.length
    }
  }
  flush()
  if (wrapped.size > 560) wrapped.clear()
  wrapped.set(key, rows)
  return rows
}

function block(
  ctx: Ctx,
  text: string,
  width: number,
  height: number,
  ideal: number,
  weight: number,
  focus = 0,
  family = sans,
): TypeBlock {
  let size = Math.max(10, Math.round(ideal))
  let font = setFont(ctx, size, weight, family)
  let rows = wrap(ctx, text, width)
  while (rows.length * size * 1.18 > height && size > 13) {
    size = Math.max(13, Math.floor(size * 0.84))
    font = setFont(ctx, size, weight, family)
    rows = wrap(ctx, text, width)
  }
  const leading = size * 1.18
  const limit = Math.max(1, Math.floor(height / leading))
  if (rows.length > limit) {
    let index = rows.findIndex((row) => row.end >= focus)
    if (index < 0) index = rows.length - 1
    const first = clamp(index - Math.floor(limit / 2), 0, rows.length - limit)
    rows = rows.slice(first, first + limit)
  }
  return { rows, font, size, leading, height: rows.length * leading }
}

function getTiming(line: LyricLine): Timing[] {
  const saved = timings.get(line)
  if (saved) return saved
  const entries: Timing[] = []
  let cursor = 0
  for (const word of line.words) {
    const label = word.text.trim()
    if (!label) continue
    const lo = line.text.indexOf(label, cursor)
    if (lo < 0) continue
    const hi = lo + label.length
    entries.push({ start: word.start, end: word.end, lo, hi, text: label })
    cursor = hi
  }
  timings.set(line, entries)
  return entries
}

function sungPosition(line: LyricLine, time: number) {
  const parts = getTiming(line)
  if (!parts.length) return time >= line.start ? line.text.length : 0
  let position = 0
  for (const part of parts) {
    if (time < part.start) break
    if (time < part.end)
      return (
        part.lo +
        (part.hi - part.lo) *
          clamp((time - part.start) / Math.max(0.02, part.end - part.start))
      )
    position = part.hi
  }
  return position
}

function print(
  ctx: Ctx,
  b: TypeBlock,
  x: number,
  top: number,
  color: string,
  align: CanvasTextAlign = 'center',
  pos?: number,
) {
  ctx.font = b.font
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  b.rows.forEach((row, i) => {
    const left =
      align === 'center'
        ? x - row.width / 2
        : align === 'right'
          ? x - row.width
          : x
    const y = top + (i + 0.5) * b.leading
    if (pos === undefined) {
      ctx.fillStyle = color
      ctx.fillText(row.text, left, y)
      return
    }
    ctx.fillStyle = 'rgba(237,242,246,.42)'
    ctx.fillText(row.text, left, y)
    if (pos <= row.start) return
    ctx.save()
    if (pos < row.end) {
      let index = 0,
        prefix = '',
        width = 0
      for (const char of row.text) {
        if (row.start + index + char.length >= pos) {
          const a = ctx.measureText(prefix).width
          width =
            a +
            (ctx.measureText(prefix + char).width - a) *
              clamp((pos - row.start - index) / char.length)
          break
        }
        prefix += char
        index += char.length
      }
      ctx.beginPath()
      ctx.rect(left - 2, y - b.leading, width + 2, b.leading * 2)
      ctx.clip()
    }
    ctx.shadowColor = 'rgba(213,230,247,.68)'
    ctx.shadowBlur = b.size * 0.12
    ctx.fillStyle = color
    ctx.fillText(row.text, left, y)
    ctx.restore()
  })
}

function path(
  ctx: Ctx,
  x: number,
  y: number,
  x2: number,
  y2: number,
  color: string,
  width = 0.75,
) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}
function star(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x + r * 0.1, y - r * 0.1, x + r * 0.72, y)
  ctx.quadraticCurveTo(x + r * 0.1, y + r * 0.1, x, y + r)
  ctx.quadraticCurveTo(x - r * 0.1, y + r * 0.1, x - r * 0.72, y)
  ctx.quadraticCurveTo(x - r * 0.1, y - r * 0.1, x, y - r)
  ctx.fill()
}
function circle(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  color: string,
  fill = false,
) {
  ctx.beginPath()
  ctx.arc(x, y, Math.max(0.3, r), 0, Math.PI * 2)
  if (fill) {
    ctx.fillStyle = color
    ctx.fill()
  } else {
    ctx.strokeStyle = color
    ctx.lineWidth = 0.8
    ctx.stroke()
  }
}
function caption(
  ctx: Ctx,
  t: string | undefined,
  w: number,
  h: number,
  focus: number,
) {
  return block(ctx, t || '', w, h, clamp(w * 0.035, 12, 18), 400, focus)
}
function dots(ctx: Ctx, v: View, phase: number) {
  for (let i = 0; i < 5; i++) {
    const n = (Math.cos(phase * 1.8 - i * 0.64) + 1) * 0.5
    circle(
      ctx,
      v.x + v.w / 2 + (i - 2) * 14,
      v.y + v.h / 2,
      1.5 + 0.8 * n,
      `rgba(241,245,248,${0.3 + n * 0.6})`,
      true,
    )
  }
}
function spotlight(
  ctx: Ctx,
  v: View,
  f: LyricFrame,
  line: LyricLine,
  next?: LyricLine,
) {
  const pos = sungPosition(line, f.time)
  const lyric = block(
    ctx,
    line.text,
    v.w * 0.97,
    v.h * 0.42,
    clamp(v.w * 0.084, 25, 64),
    600,
    pos,
  )
  const tr = caption(
    ctx,
    f.bilingual ? line.translation : '',
    v.w * 0.9,
    v.h * 0.18,
    pos,
  )
  const center = v.x + v.w * 0.5
  const top = v.y + v.h * 0.48 - (lyric.height + tr.height) / 2
  const enter = settle((f.time - line.start + 0.09) / 0.75)
  ctx.globalAlpha *= 0.4 + 0.6 * enter
  ctx.translate(0, (1 - enter) * 14)
  print(ctx, lyric, center, top, light, 'center', pos)
  print(ctx, tr, center, top + lyric.height + 10, 'rgba(235,240,242,.76)')
  if (next && v.h > 160) {
    const n = block(
      ctx,
      next.text,
      v.w * 0.75,
      v.h * 0.13,
      clamp(v.w * 0.04, 12, 20),
      400,
    )
    print(
      ctx,
      n,
      center,
      top + lyric.height + tr.height + clamp(v.h * 0.1, 22, 64),
      'rgba(235,240,242,.36)',
    )
  }
}
function flow(ctx: Ctx, v: View, f: LyricFrame, l: LyricLine, index: number) {
  const enter = settle((f.time - l.start + 0.08) / 1.0)
  const invert = index % 2 === 1
  const side = invert ? -1 : 1
  const pos = sungPosition(l, f.time)
  const main = block(
    ctx,
    l.text,
    v.w * 0.91,
    v.h * 0.42,
    clamp(v.w * 0.13, 30, 104),
    800,
    pos,
  )
  const sub = caption(
    ctx,
    f.bilingual ? l.translation : '',
    v.w * 0.86,
    v.h * 0.18,
    pos,
  )
  const y = v.y + (v.h - main.height - sub.height) / 2
  const cx = v.x + v.w / 2
  ctx.save()
  ctx.globalAlpha *= 0.57
  setFont(ctx, Math.min(v.fullW * 0.36, v.h * 0.6), 800)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.strokeStyle = 'rgba(236,240,239,.28)'
  ctx.lineWidth = 1
  const phrase = main.rows[0]?.text || l.text
  ctx.strokeText(
    phrase,
    cx - side * v.w * (0.12 + 0.18 * (1 - enter)),
    y - v.h * 0.02,
  )
  ctx.restore()
  const rail = y - clamp(v.h * 0.062, 8, 26)
  path(ctx, 0, rail, v.fullW, rail - v.h * 0.07, 'rgba(235,240,243,.46)')
  path(
    ctx,
    v.fullW * 0.66,
    rail - v.h * 0.08,
    v.fullW * 0.94,
    rail + v.h * 0.26,
    'rgba(235,240,243,.39)',
  )
  const nodeX = v.x + v.w * (invert ? 0.8 : 0.17)
  circle(
    ctx,
    nodeX,
    rail - (v.h * 0.07 * nodeX) / v.fullW,
    4,
    'rgba(244,245,239,.84)',
  )
  star(
    ctx,
    v.x + v.w * (invert ? 0.1 : 0.9),
    y + main.height + sub.height + 12,
    Math.min(15, v.h * 0.05),
    light,
  )
  ctx.save()
  ctx.globalAlpha *= 0.38 + 0.62 * enter
  const dx = side * (1 - enter) * v.w * 0.17
  const align = invert ? 'right' : 'left'
  const x = v.x + v.w * (invert ? 0.97 : 0.03)
  main.rows.forEach((r, i) => {
    const row = { ...main, rows: [r] }
    const shift = dx * (i % 2 === 0 ? 1 : -0.7)
    print(ctx, row, x + shift, y + i * main.leading, light, align, pos)
  })
  print(
    ctx,
    sub,
    x + dx * 0.3,
    y + main.height + 9,
    'rgba(241,242,239,.76)',
    align,
  )
  ctx.restore()
}
function matte(ctx: Ctx, v: View, f: LyricFrame, l: LyricLine, index: number) {
  const beat = settle((f.time - l.start + 0.05) / 0.9)
  const kind = index % 3
  const cx = v.fullW * 0.5,
    cy = v.y + v.h * 0.48
  const rects: [number, number, number, number][] = []
  if (kind === 0) {
    rects.push(
      [0, 0, v.fullW * 0.37 * beat, v.fullH],
      [v.fullW * (1 - 0.16 * beat), 0, v.fullW * 0.16, v.fullH],
      [v.fullW * 0.365, 0, v.fullW * 0.49, (v.y + v.h * 0.1) * beat],
    )
  } else if (kind === 1) {
    const r = Math.min(v.w * 0.46, v.h * 0.46) * (0.84 + 0.16 * beat)
    circle(ctx, cx, cy, r, 'rgba(13,18,26,.44)', true)
    circle(ctx, cx, cy, r, 'rgba(241,242,235,.64)')
    circle(ctx, cx, cy, r * 0.88, 'rgba(241,242,235,.32)')
    ctx.save()
    ctx.translate(cx, cy)
    for (let i = 0; i < 60; i++) {
      const a = (i * Math.PI) / 30
      const len = i % 5 === 0 ? 0.09 : 0.035
      path(
        ctx,
        Math.sin(a) * r,
        -Math.cos(a) * r,
        Math.sin(a) * r * (1 - len),
        -Math.cos(a) * r * (1 - len),
        'rgba(242,245,242,.62)',
      )
    }
    const a = ((f.time % 60) * Math.PI) / 30
    path(
      ctx,
      0,
      0,
      Math.sin(a) * r * 0.89,
      -Math.cos(a) * r * 0.89,
      'rgba(240,245,245,.42)',
    )
    ctx.restore()
  } else {
    const n = 7,
      step = v.fullW / n
    for (let i = 0; i < n; i++) {
      const local = settle((f.time - l.start + 0.1 - i * 0.067) / 0.72)
      const hh = (v.y + v.h * (0.14 + (n - i) * 0.033)) * local
      rects.push([i * step, 0, step + 0.5, hh])
      rects.push([
        i * step,
        v.fullH - v.h * (0.1 + i * 0.035) * local,
        step + 0.5,
        v.h,
      ])
    }
  }
  ctx.fillStyle = paper
  for (const [x, y, w, h] of rects) ctx.fillRect(x, y, w, h)
  const pos = sungPosition(l, f.time),
    maxW = v.w * (kind === 1 ? 0.85 : 0.96)
  const main = block(
    ctx,
    l.text,
    maxW,
    v.h * 0.39,
    clamp(v.w * 0.085, 24, 72),
    kind === 1 ? 400 : 700,
    pos,
    kind === 1 ? serif : sans,
  )
  const sub = caption(
    ctx,
    f.bilingual ? l.translation : '',
    maxW * 0.9,
    v.h * 0.17,
    pos,
  )
  const top = cy - (main.height + sub.height) / 2
  const drawType = (color: string, subColor: string) => {
    ctx.save()
    ctx.translate(cx, cy)
    if (kind === 1) ctx.scale(0.92 + beat * 0.08, 0.92 + beat * 0.08)
    else ctx.translate(-(1 - beat) * v.w * 0.09, (1 - beat) * 8)
    print(ctx, main, 0, top - cy, color)
    print(ctx, sub, 0, top - cy + main.height + 10, subColor)
    ctx.restore()
  }
  drawType(light, 'rgba(238,240,239,.76)')
  if (rects.length) {
    ctx.save()
    ctx.beginPath()
    for (const [x, y, w, h] of rects) ctx.rect(x, y, w, h)
    ctx.clip()
    drawType(ink, '#40454b')
    ctx.restore()
  }
}

interface SpaceWord {
  text: string
  start: number
  end: number
}
const spaceWords = new WeakMap<LyricLine, SpaceWord[]>()
function segments(line: LyricLine): SpaceWord[] {
  const cached = spaceWords.get(line)
  if (cached) return cached
  const timing = getTiming(line)
  let words: SpaceWord[]
  if (timing.length > 1) words = timing
  else {
    const chunks = line.text.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{1,3}|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu,
    ) || [line.text]
    words = chunks.map((text, i) => ({
      text,
      start: line.start + ((line.end - line.start) * i) / chunks.length,
      end: line.start + ((line.end - line.start) * (i + 1)) / chunks.length,
    }))
  }
  spaceWords.set(line, words)
  return words
}
// Stable positions avoid the flicker of particles regenerated inside an animation loop.
const orbitalDust = Array.from({ length: 54 }, (_, i) => {
  const u = ((i * 37) % 53) / 53 - 0.5
  const arc = Math.sin(i * 2.39996) * 0.13 + u * 0.48
  return {
    x: u * 2.3,
    y: arc + Math.cos(i * 1.17) * 0.12,
    z: 0.4 + (i % 13) * 0.082,
  }
})

function starField(ctx: Ctx, v: View, f: LyricFrame, l: LyricLine) {
  const phrase = settle((f.time - l.start) / Math.max(0.6, l.end - l.start))
  const cameraX = 0.045 * Math.sin(f.time * 0.09)
  const cameraY = 0.025 * Math.cos(f.time * 0.1)
  orbitalDust.forEach((p, i) => {
    const depth = 1.45 / (1.4 + p.z - phrase * 0.1)
    const x = v.x + v.w * (0.5 + (p.x - cameraX) * depth)
    const y = v.y + v.h * (0.5 + (p.y - cameraY) * depth)
    const pulse = 0.65 + 0.35 * Math.cos(f.phase * 0.65 + i)
    ctx.fillStyle = `rgba(220,232,244,${depth * pulse * 0.48})`
    if (i % 11 === 0) star(ctx, x, y, depth * 3.7, ctx.fillStyle)
    else ctx.fillRect(x, y, depth * 1.5, depth * 1.1)
  })
}

interface WordSprite {
  canvas: HTMLCanvasElement
  width: number
  height: number
  textWidth: number
  textHeight: number
}

const wordSprites = new Map<string, WordSprite>()
let spritePixels = 0

// Depth changes the projected size continuously. Bake its blur on a small glyph
// surface, so drawing a distant word never filters the full high-DPI stage.
function depthWord(
  ctx: Ctx,
  view: View,
  text: string,
  tier: number,
  density: number,
): WordSprite {
  const size = Math.round(clamp(view.w * 0.12, 28, 80))
  const maxWidth = Math.round(view.w * 0.87)
  const maxHeight = Math.round(view.fullH * 0.2)
  const key = [size, maxWidth, maxHeight, density, tier, text].join('\n')
  const cached = wordSprites.get(key)
  if (cached) {
    wordSprites.delete(key)
    wordSprites.set(key, cached)
    return cached
  }

  const blur = [0, 0.9, 2.4, 5][tier]
  const padding = Math.ceil(blur * 3 + 5)
  const glyph = block(
    ctx,
    text,
    maxWidth,
    maxHeight,
    size,
    tier === 0 ? 650 : 500,
  )
  const textWidth = Math.max(1, ...glyph.rows.map((row) => row.width))
  const textHeight = Math.max(1, glyph.height)
  const width = Math.ceil(textWidth + 2 * padding)
  const height = Math.ceil(textHeight + 2 * padding)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * density)
  canvas.height = Math.ceil(height * density)
  const brush = canvas.getContext('2d')!
  brush.scale(density, density)
  if (blur) brush.filter = `blur(${blur * density}px)`
  else {
    brush.shadowColor = 'rgba(219,230,245,.52)'
    brush.shadowBlur = 3 * density
  }
  print(brush, glyph, width / 2, padding, light)
  const sprite = { canvas, width, height, textWidth, textHeight }
  wordSprites.set(key, sprite)
  spritePixels += canvas.width * canvas.height
  // Bound both the number of words and backing store memory (about 8 MiB).
  while (
    wordSprites.size > 96 ||
    (spritePixels > 2_000_000 && wordSprites.size > 1)
  ) {
    const [oldKey, old] = wordSprites.entries().next().value!
    wordSprites.delete(oldKey)
    spritePixels -= old.canvas.width * old.canvas.height
  }
  return sprite
}

function constellation(
  ctx: Ctx,
  v: View,
  f: LyricFrame,
  line: LyricLine,
  prev?: LyricLine,
  next?: LyricLine,
) {
  starField(ctx, v, f, line)
  const words = segments(line)
  let current = 0
  while (current + 1 < words.length && words[current + 1].start <= f.time)
    current++
  const start = words[current]?.start ?? line.start
  const approach = settle(
    (f.time - start) /
      Math.min(
        0.4,
        Math.max(0.1, ((words[current]?.end ?? line.end) - start) * 0.66),
      ),
  )
  const last = prev ? segments(prev).slice(-3) : []
  const notes = [
    ...last,
    ...words.slice(Math.max(0, current - 4), current + 5),
    ...(next && words.length - current < 4 ? segments(next).slice(0, 3) : []),
  ]
  const cursor =
    last.length +
    Math.min(4, current) -
    (current > 0 || prev ? 1 - approach : 0)
  const xs = [-0.36, 0.2, -0.22, 0, 0.21, -0.24, 0.36]
  const ys = [-0.39, -0.28, -0.15, 0, 0.16, 0.26, 0.35]
  const nodes = notes
    .map((word, i) => {
      const distance = i - cursor,
        slot = clamp(distance + 3, 0, 6),
        a = Math.floor(slot),
        b = Math.min(6, a + 1),
        mix = slot - a
      // Each waypoint sits on a different z-plane. The focal plane advances with the sung word.
      const z = Math.abs(distance) ** 1.2 * 0.29,
        scale = 1 / (1 + z)
      let x = xs[a] + (xs[b] - xs[a]) * mix
      x += Math.sin(f.phase * 0.28 + distance * 0.8) * (1 - scale) * 0.05
      const y = ys[a] + (ys[b] - ys[a]) * mix
      return {
        word,
        distance,
        scale,
        x: v.x + v.w * (0.5 + x * (0.69 + 0.31 * scale)),
        y: v.y + v.h * (0.47 + y * (0.73 + 0.27 * scale)),
      }
    })
    .filter((n) => Math.abs(n.distance) <= 3.2)
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1],
      b = nodes[i]
    ctx.lineWidth = 0.7
    ctx.strokeStyle = `rgba(226,235,243,${0.25 * Math.min(a.scale, b.scale)})`
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.bezierCurveTo(
      a.x + v.w * 0.12,
      a.y + v.h * 0.025,
      b.x - v.w * 0.03,
      b.y - v.h * 0.045,
      b.x,
      b.y,
    )
    ctx.stroke()
  }
  const density = Math.min(
    2,
    Math.max(1, Math.round(ctx.canvas.width / f.width)),
  )
  for (const n of [...nodes].sort((a, b) => a.scale - b.scale)) {
    const distance = Math.abs(n.distance)
    const focus = clamp(1 - distance)
    const tier =
      distance < 0.45 ? 0 : distance < 1.35 ? 1 : distance < 2.45 ? 2 : 3
    const sprite = depthWord(ctx, v, n.word.text, tier, density)
    const maxWidth = Math.min(
      v.w * (0.35 + focus * 0.52),
      2 * Math.min(n.x - v.x, v.x + v.w - n.x),
    )
    const scale = Math.min(
      n.scale ** 1.6,
      maxWidth / sprite.textWidth,
      (v.h * 0.18) / sprite.textHeight,
    )
    const width = sprite.width * scale
    const height = sprite.height * scale
    ctx.save()
    ctx.globalAlpha *= 0.18 + n.scale ** 2 * 0.82
    ctx.drawImage(
      sprite.canvas,
      n.x - width / 2,
      n.y - height / 2,
      width,
      height,
    )
    ctx.restore()
    if (focus > 0.2) {
      const twinkle = 0.8 + 0.2 * Math.sin(f.phase * 3.2)
      star(
        ctx,
        Math.min(v.x + v.w - 5, n.x + (sprite.textWidth * scale) / 2 + 9),
        n.y - sprite.textHeight * scale * 0.32,
        clamp(9 * focus * twinkle, 2, 9),
        light,
      )
    }
  }
  const sub = caption(
    ctx,
    f.bilingual ? line.translation : '',
    v.w * 0.84,
    v.h * 0.13,
    0,
  )
  print(ctx, sub, v.x + v.w * 0.5, v.y + v.h * 0.87, 'rgba(234,239,244,.75)')
}

type Backdrop = HTMLCanvasElement | HTMLVideoElement | HTMLImageElement
let frosted: HTMLCanvasElement | undefined
let previousSource: Backdrop | undefined
let lastGlassFrame = -1
function glassSource(f: LyricFrame): HTMLCanvasElement | undefined {
  const source = f.backdrop || f.cover
  if (!source) return undefined
  const video = source instanceof HTMLVideoElement
  const image = source instanceof HTMLImageElement
  if (
    (video && source.readyState < 2) ||
    (image && (!source.complete || !source.naturalWidth))
  )
    return undefined
  const w = video
    ? source.videoWidth
    : image
      ? source.naturalWidth
      : source.width
  const h = video
    ? source.videoHeight
    : image
      ? source.naturalHeight
      : source.height
  if (w < 1 || h < 1) return undefined
  if (!frosted) frosted = document.createElement('canvas')
  const targetW = 88,
    targetH = Math.max(16, Math.round((targetW * f.height) / f.width))
  const refresh =
    video && (f.phase - lastGlassFrame >= 0.12 || f.phase < lastGlassFrame)
  if (previousSource !== source || refresh || frosted.height !== targetH) {
    frosted.width = targetW
    frosted.height = targetH
    const ctx = frosted.getContext('2d')
    if (!ctx) return undefined
    const scale = Math.max(targetW / w, targetH / h) * 1.12
    ctx.filter = 'blur(2px)'
    ctx.drawImage(
      source,
      (targetW - w * scale) / 2,
      (targetH - h * scale) / 2,
      w * scale,
      h * scale,
    )
    previousSource = source
    lastGlassFrame = f.phase
  }
  return frosted
}
function rounded(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  r = Math.min(w / 2, h / 2, r)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
function chat(
  ctx: Ctx,
  v: View,
  f: LyricFrame,
  line: LyricLine,
  index: number,
) {
  const spacing = clamp(v.w * 0.035, 12, 25),
    pad = clamp(v.w * 0.04, 12, 22)
  const avatar = clamp(v.w * 0.084, 24, 37),
    gap = 9
  const max = Math.min(v.w - avatar - gap, v.w * 0.77, 540)
  const blur = glassSource(f)
  const lines =
    index >= 0
      ? f.track.lyrics.slice(Math.max(0, index - 4), index + 1)
      : [line]
  const cards = lines.map((l, i) => {
    const pos = sungPosition(l, f.time)
    const content = block(
      ctx,
      l.text,
      max - 2 * pad,
      v.h * 0.36,
      clamp(v.w * 0.053, 17, 26),
      550,
      pos,
    )
    const tr = caption(
      ctx,
      f.bilingual ? l.translation : '',
      max - 2 * pad,
      v.h * 0.16,
      pos,
    )
    const subgap = tr.height ? 5 : 0
    const w = Math.min(
      max,
      2 * pad +
        Math.max(
          22,
          ...content.rows.map((r) => r.width),
          ...tr.rows.map((r) => r.width),
        ),
    )
    return {
      content,
      tr,
      w,
      h: 2 * pad + content.height + tr.height + subgap,
      pos,
      side: (Math.max(0, index - lines.length + 1) + i) % 2,
      subgap,
    }
  })
  const incoming = cards[cards.length - 1]
  if (!incoming) return
  const enter = settle((f.time - line.start + 0.06) / 0.75)
  // Anchor a conversation to its bottom edge. Inserting a new message lifts its history.
  let bottom = v.y + v.h * 0.85 + (1 - enter) * (incoming.h + spacing)
  ctx.save()
  ctx.beginPath()
  ctx.rect(v.x - 1, v.y, v.w + 2, v.h)
  ctx.clip()
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i],
      active = i === cards.length - 1
    const y = bottom - c.h,
      right = c.side === 1
    bottom = y - spacing
    if (y + c.h < v.y) break
    const x = right ? v.x + v.w - avatar - gap - c.w : v.x + avatar + gap
    ctx.save()
    ctx.globalAlpha *= active
      ? 0.34 + 0.66 * enter
      : Math.max(0.2, 1 - (cards.length - 1 - i) * 0.18)
    const scale = active ? 0.95 + 0.05 * enter : 1
    const anchorX = right ? x + c.w : x
    ctx.translate(anchorX, y + c.h)
    ctx.scale(scale, scale)
    ctx.translate(-anchorX, -y - c.h)
    rounded(ctx, x, y, c.w, c.h, Math.min(19, pad * 1.2))
    ctx.save()
    ctx.clip()
    if (blur) {
      ctx.save()
      ctx.globalAlpha *= 0.48
      ctx.drawImage(
        blur,
        (x * blur.width) / f.width,
        (y * blur.height) / f.height,
        (c.w * blur.width) / f.width,
        (c.h * blur.height) / f.height,
        x,
        y,
        c.w,
        c.h,
      )
      ctx.restore()
    }
    const glass = ctx.createLinearGradient(x, y, x + c.w, y + c.h)
    glass.addColorStop(
      0,
      right ? 'rgba(179,193,205,.25)' : 'rgba(214,223,228,.23)',
    )
    glass.addColorStop(1, 'rgba(24,33,45,.55)')
    ctx.fillStyle = glass
    ctx.fillRect(x, y, c.w, c.h)
    ctx.restore()
    ctx.strokeStyle = 'rgba(236,243,246,.34)'
    ctx.lineWidth = 0.8
    ctx.stroke()
    print(
      ctx,
      c.content,
      x + pad,
      y + pad,
      light,
      'left',
      active ? c.pos : undefined,
    )
    print(
      ctx,
      c.tr,
      x + pad,
      y + pad + c.content.height + c.subgap,
      'rgba(236,241,245,.8)',
      'left',
    )
    const ax = right ? v.x + v.w - avatar / 2 : v.x + avatar / 2,
      ay = y + c.h - avatar / 2
    circle(ctx, ax, ay, avatar / 2, 'rgba(184,197,208,.26)', true)
    ctx.save()
    ctx.clip()
    if (!right && f.cover?.complete && f.cover.naturalWidth) {
      const size = Math.min(f.cover.naturalWidth, f.cover.naturalHeight)
      ctx.drawImage(
        f.cover,
        (f.cover.naturalWidth - size) / 2,
        (f.cover.naturalHeight - size) / 2,
        size,
        size,
        ax - avatar / 2,
        ay - avatar / 2,
        avatar,
        avatar,
      )
    } else {
      circle(ctx, ax, ay, avatar * 0.26, 'rgba(241,245,242,.58)')
      star(ctx, ax, ay, avatar * 0.17, light)
    }
    ctx.restore()
    circle(ctx, ax, ay, avatar / 2, 'rgba(239,243,245,.52)')
    ctx.restore()
  }
  ctx.restore()
}

function activeLine(lines: LyricLine[], t: number): number {
  let lo = 0,
    hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid].start <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
function intro(ctx: Ctx, v: View, f: LyricFrame) {
  const title = block(
    ctx,
    f.track.title,
    v.w * 0.92,
    v.h * 0.5,
    clamp(v.w * 0.115, 27, 84),
    700,
  )
  const artist = block(
    ctx,
    f.track.artist,
    v.w * 0.83,
    v.h * 0.2,
    clamp(v.w * 0.041, 13, 21),
    400,
  )
  const top = v.y + (v.h - title.height - artist.height - 9) / 2
  ctx.globalAlpha *=
    0.21 + 0.79 * settle((Math.max(f.time, f.phase) + 0.22) / 1.25)
  print(ctx, artist, v.x + v.w / 2, top, 'rgba(233,240,244,.73)')
  print(ctx, title, v.x + v.w / 2, top + artist.height + 9, light)
}

const openingTitles = new WeakMap<Track, LyricLine>()

export function drawLyrics(ctx: Ctx, f: LyricFrame): void {
  if (f.width < 1 || f.height < 1) return
  const margin = clamp(f.width * 0.065, 16, 82)
  const top = clamp(f.safeTop ?? f.height * 0.055, 0, f.height * 0.46)
  const bottom = clamp(f.safeBottom ?? f.height * 0.055, 0, f.height - top - 8)
  const v: View = {
    x: margin,
    y: top,
    w: f.width - 2 * margin,
    h: Math.max(8, f.height - top - bottom),
    fullW: f.width,
    fullH: f.height,
  }
  const lines = f.track.lyrics,
    index = activeLine(lines, f.time)
  let l = lines[index]
  ctx.save()
  try {
    if (!l) {
      if (f.mode === 'spotlight') {
        intro(ctx, v, f)
        return
      }
      const saved = openingTitles.get(f.track)
      l = saved || {
        start: 0,
        end: Math.max(1, lines[0]?.start ?? f.track.duration),
        text: f.track.title,
        translation: f.track.artist,
        words: [],
      }
      if (!saved) openingTitles.set(f.track, l)
    } else if (
      f.mode === 'spotlight' &&
      f.time >= l.end &&
      (!lines[index + 1] || lines[index + 1].start - l.end > 0.6)
    ) {
      dots(ctx, v, f.phase)
      return
    }
    switch (f.mode) {
      case 'spotlight':
        spotlight(ctx, v, f, l, lines[index + 1])
        break
      case 'flow':
        flow(ctx, v, f, l, index)
        break
      case 'matte':
        matte(ctx, v, f, l, Math.max(0, index))
        break
      case 'stars':
        constellation(ctx, v, f, l, lines[index - 1], lines[index + 1])
        break
      case 'chat':
        chat(ctx, v, f, l, index)
        break
    }
  } finally {
    ctx.restore()
  }
}
