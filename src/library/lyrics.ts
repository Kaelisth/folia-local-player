import type { LyricLine, TimedWord } from '../types'

type Draft = Omit<LyricLine, 'end'> & { end?: number }
const stamp = /\[(\d+):(\d{1,2}(?:[.:]\d+)?)\]/g
const wordStamp = /<(\d+):(\d{1,2}(?:[.:]\d+)?)>/g
const toSeconds = (minutes: string, seconds: string) =>
  Number(minutes) * 60 + Number(seconds.replace(':', '.'))

function finish(drafts: Draft[], duration?: number): LyricLine[] {
  const lines: Draft[] = []
  for (const source of drafts.sort((a, b) => a.start - b.start)) {
    if (!Number.isFinite(source.start)) continue
    if (!source.text.trim()) {
      // A bare LRC timestamp closes the preceding line for an instrumental break.
      const prev = lines.at(-1)
      if (prev && source.start > prev.start)
        prev.end = Math.min(prev.end ?? Infinity, source.start)
      continue
    }
    const row = {
      ...source,
      start: Math.max(0, source.start),
      text: source.text.trim(),
    }
    const prev = lines.at(-1)
    if (prev && Math.abs(row.start - prev.start) < 0.008) {
      if (prev.text !== row.text) prev.translation ??= row.text
    } else lines.push(row)
  }
  return lines.map((row, i) => {
    const next = lines[i + 1]?.start
    const fallbackEnd = next ?? Math.min(duration || Infinity, row.start + 6)
    const end = Math.max(
      row.start + 0.01,
      Math.min(next ?? Infinity, row.end ?? fallbackEnd),
    )
    const words = row.words.map((word, j, list) => ({
      ...word,
      start: Math.max(row.start, Math.min(word.start, end)),
      end: Math.min(
        end,
        Math.max(
          word.start,
          Number.isFinite(word.end) ? word.end : (list[j + 1]?.start ?? end),
        ),
      ),
    }))
    return { ...row, end, words }
  })
}

function parseLrc(input: string): Draft[] {
  const offset =
    Number(input.match(/\[offset\s*:\s*([+-]?\d+)\]/i)?.[1] ?? 0) / 1000
  const rows: Draft[] = []
  for (const line of input.split(/\r?\n/)) {
    const matched = [...line.matchAll(stamp)]
    if (!matched.length) continue
    const body = line.replace(stamp, '').trim()
    const tags = [...body.matchAll(wordStamp)]
    const base = toSeconds(matched[0][1], matched[0][2])
    const segments: TimedWord[] = []
    if (tags.length) {
      const before = body.slice(0, tags[0].index)
      if (before)
        segments.push({
          start: base,
          end: toSeconds(tags[0][1], tags[0][2]),
          text: before,
        })
      tags.forEach((tag, i) => {
        const next = tags[i + 1]
        const text = body.slice(tag.index! + tag[0].length, next?.index)
        if (text)
          segments.push({
            start: toSeconds(tag[1], tag[2]),
            end: next ? toSeconds(next[1], next[2]) : Infinity,
            text,
          })
      })
    }
    const lastTag = tags.at(-1)
    const explicitEnd =
      lastTag && lastTag.index! + lastTag[0].length === body.length
        ? toSeconds(lastTag[1], lastTag[2])
        : undefined
    for (const m of matched) {
      const start = toSeconds(m[1], m[2])
      const shift = start - base - offset
      rows.push({
        start: start - offset,
        end: explicitEnd === undefined ? undefined : explicitEnd + shift,
        text: body.replace(wordStamp, ''),
        words: segments.map((w) => ({
          ...w,
          start: w.start + shift,
          end: w.end + shift,
        })),
      })
    }
  }
  return rows
}

function parseYrc(input: string): Draft[] {
  const rows: Draft[] = []
  for (const line of input.split(/\r?\n/)) {
    const header = line.match(/^\s*\[(\d+),(\d+)\]/)
    if (!header) continue
    const start = Number(header[1]) / 1000
    const end = start + Number(header[2]) / 1000
    const body = line.slice(header[0].length)
    const parts = [
      ...body.matchAll(
        /\((\d+),(\d+)(?:,-?\d+)?\)([^()]*(?:\((?!\d+,)[^()]*\)[^()]*)*)/g,
      ),
    ]
    const relative = parts.length > 0 && Number(parts[0][1]) < Number(header[1])
    const words = parts.map((m) => {
      const at = Number(m[1]) / 1000 + (relative ? start : 0)
      return { start: at, end: at + Number(m[2]) / 1000, text: m[3] }
    })
    rows.push({
      start,
      end,
      words,
      text: parts.length ? words.map((w) => w.text).join('') : body,
    })
  }
  return rows
}

function attr(el: Element, local: string) {
  return Array.from(el.attributes).find((a) => a.localName === local)?.value
}

function parseTtml(input: string): Draft[] {
  const doc = new DOMParser().parseFromString(input, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length)
    throw new Error('TTML XML 格式无效')
  const root = doc.documentElement
  const multiplier = (attr(root, 'frameRateMultiplier') || '1 1')
    .trim()
    .split(/\s+/)
    .map(Number)
  const fps =
    Number(attr(root, 'frameRate') || 30) * (multiplier[0] / multiplier[1])
  const subFrames = Number(attr(root, 'subFrameRate') || 1)
  const ticks = Number(
    attr(root, 'tickRate') || (attr(root, 'frameRate') ? fps * subFrames : 1),
  )
  function clock(raw: string | null): number | undefined {
    if (!raw) return
    const s = raw.trim()
    const unit = s.match(/^(\d*\.?\d+)(ms|h|m|s|f|t)$/)
    if (unit)
      return (
        Number(unit[1]) *
        { ms: 0.001, h: 3600, m: 60, s: 1, f: 1 / fps, t: 1 / ticks }[unit[2]]!
      )
    if (/^\d+:\d+:\d+:\d+(?:\.\d+)?$/.test(s)) {
      const [h, m, sec, f] = s.split(':')
      const [frame, sub] = f.split('.')
      return (
        +h * 3600 +
        +m * 60 +
        +sec +
        (+frame + Number(sub || 0) / subFrames) / fps
      )
    }
    const fields = s.split(':')
    if (fields.length <= 3 && fields.every((v) => /^\d+(?:\.\d+)?$/.test(v))) {
      return fields.reduce((a, v) => a * 60 + Number(v), 0)
    }
  }
  const role = (el: Element) => attr(el, 'role') || ''
  const translationRole = (el: Element) => /translation/i.test(role(el))
  const ancillary = (el: Element) =>
    /translation|romanization|phonetic/i.test(role(el))
  const translations = new Map<string, string>()
  for (const el of Array.from(doc.getElementsByTagNameNS('*', 'text'))) {
    const key = attr(el, 'for')
    if (key && el.textContent?.trim()) {
      const group = el.parentElement
      if (
        /translation/i.test(group?.localName || '') &&
        (!translations.has(key) || /^zh/i.test(attr(group!, 'lang') || ''))
      )
        translations.set(key, el.textContent.trim())
    }
  }
  const rows: Draft[] = []
  for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
    let start = clock(p.getAttribute('begin'))
    let end = clock(p.getAttribute('end'))
    if (end === undefined && start !== undefined && p.hasAttribute('dur'))
      end = start + (clock(p.getAttribute('dur')) || 0)
    const pieces: string[] = []
    const words: TimedWord[] = []
    let translation = translations.get(attr(p, 'key') || attr(p, 'id') || '')
    function visit(node: Node, inherited?: { start: number; end: number }) {
      if (node.nodeType === Node.TEXT_NODE) {
        const raw = (node.textContent || '').replace(/\s+/g, ' ')
        if (!raw || (!raw.trim() && /[\r\n]/.test(node.textContent || '')))
          return
        pieces.push(raw)
        if (inherited) words.push({ ...inherited, text: raw })
        else if (!raw.trim() && words.length)
          words[words.length - 1].text += raw
        return
      }
      if (!(node instanceof Element)) return
      if (ancillary(node)) {
        if (
          translationRole(node) &&
          (!translation || /^zh/i.test(attr(node, 'lang') || ''))
        )
          translation = node.textContent?.trim()
        return
      }
      if (node.localName === 'br') {
        pieces.push(' ')
        return
      }
      const at = clock(node.getAttribute('begin'))
      let until = clock(node.getAttribute('end'))
      if (until === undefined && at !== undefined && node.hasAttribute('dur'))
        until = at + (clock(node.getAttribute('dur')) || 0)
      const timing =
        at === undefined ? inherited : { start: at, end: until ?? Infinity }
      node.childNodes.forEach((child) => visit(child, timing))
    }
    p.childNodes.forEach((node) => visit(node))
    start ??= words[0]?.start
    if (start === undefined) continue
    // TTML exports use either media timestamps or offsets from the paragraph.
    if (words.length && words[0].start < start - 0.001) {
      for (const word of words) {
        word.start += start
        word.end += start
      }
    }
    const wordEnd = words.at(-1)?.end
    if (end === undefined && wordEnd !== undefined && Number.isFinite(wordEnd))
      end = wordEnd
    rows.push({ start, end, words, text: pieces.join(''), translation })
  }
  return rows
}

export async function readLyrics(
  file: File,
  duration?: number,
): Promise<LyricLine[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let encoding = 'utf-8'
  if (bytes[0] === 255 && bytes[1] === 254) encoding = 'utf-16le'
  if (bytes[0] === 254 && bytes[1] === 255) encoding = 'utf-16be'
  let input = new TextDecoder(encoding).decode(bytes)
  if (encoding === 'utf-8' && input.includes('\uFFFD'))
    input = new TextDecoder('gb18030').decode(bytes)
  const ext = file.name.toLowerCase().split('.').pop()
  const draft =
    ext === 'ttml'
      ? parseTtml(input)
      : ext === 'yrc'
        ? parseYrc(input)
        : parseLrc(input)
  const lines = finish(draft, duration)
  if (!lines.length) throw new Error('歌词文件中没有可识别的时间戳')
  return lines
}
