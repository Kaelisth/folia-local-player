import type { Track, LyricLine } from '../types'
import scores from './scores.json'
import { readLyrics } from './lyrics'

interface Asset {
  version: string
  blob: Blob
}
interface AudioSource {
  path: string
  title: string
  artist: string
  album: string
  duration: number
  audio: Asset
  cover?: Asset
}
interface RecordData {
  id: string
  addedOrder?: number
  source?: AudioSource
  lyrics?: LyricLine[]
  video?: Asset
}

const globalId = '@global'
const storeName = 'library'
const fallbackCover =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><radialGradient id="g"><stop stop-color="#4a4d4b"/><stop offset=".8" stop-color="#202324"/><stop offset="1" stop-color="#343738"/></radialGradient></defs><path fill="#aaaaa0" d="M0 0h256v256H0z"/><circle cx="128" cy="128" r="110" fill="url(#g)"/><g fill="none" stroke="#95978d" opacity=".45"><circle cx="128" cy="128" r="99"/><circle cx="128" cy="128" r="77"/><circle cx="128" cy="128" r="72"/></g><circle cx="128" cy="128" r="29" fill="#d7d7c8"/><circle cx="128" cy="128" r="4" fill="#303334"/></svg>',
  )
let connection: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('folia-music-archive', 1)
      req.onupgradeneeded = () =>
        req.result.createObjectStore(storeName, { keyPath: 'id' })
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
      req.onerror = () => reject(req.error)
    }).catch((error) => {
      connection = undefined
      throw error
    })
  }
  return connection
}
function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function records(): Promise<RecordData[]> {
  const db = await openDatabase()
  return result(db.transaction(storeName).objectStore(storeName).getAll())
}
async function edit<T>(
  apply: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    let value: T
    const tx = db.transaction(storeName, 'readwrite')
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error || new Error('本地曲库写入失败'))
    apply(tx.objectStore(storeName), (data) => {
      value = data
    })
  })
}
function patchOne(id: string, patch: Partial<RecordData>) {
  return edit<void>((store, done) => {
    const req = store.get(id)
    req.onsuccess = () => {
      store.put({ id, ...req.result, ...patch })
      done()
    }
  })
}

const urls = new Map<string, { version: string; url: string }>()
function urlFor(key: string, media?: Asset): string | undefined {
  const cached = urls.get(key)
  if (cached && cached.version === media?.version) return cached.url
  if (cached) {
    // Allow the mounted player to replace its active source before releasing the old URL.
    setTimeout(() => URL.revokeObjectURL(cached.url), 10_000)
    urls.delete(key)
  }
  if (!media) return
  const url = URL.createObjectURL(media.blob)
  urls.set(key, { version: media.version, url })
  return url
}
function asset(blob: Blob): Asset {
  const version = Array.from(crypto.getRandomValues(new Uint32Array(3))).join(
    '-',
  )
  return { version, blob }
}
function materialize(row: RecordData): Track {
  const s = row.source!
  return {
    id: row.id,
    title: s.title,
    artist: s.artist,
    album: s.album,
    duration: s.duration,
    cover: urlFor(row.id + '/cover', s.cover) ?? fallbackCover,
    src: urlFor(row.id + '/audio', s.audio)!,
    lyrics: row.lyrics ?? [],
    video: urlFor(row.id + '/video', row.video),
  }
}

export function getDemoTracks(): Track[] {
  return scores.map((score) => ({
    ...score,
    cover: '/art/' + score.id + '.webp',
    src: '/audio/' + score.id + '.mp3',
    demo: true,
  }))
}
export async function hydrateDemos(): Promise<Track[]> {
  const db = await openDatabase()
  const store = db.transaction(storeName).objectStore(storeName)
  return Promise.all(
    getDemoTracks().map(async (demo) => {
      const saved: RecordData | undefined = await result(store.get(demo.id))
      return {
        ...demo,
        lyrics: saved?.lyrics ?? demo.lyrics,
        video: urlFor(demo.id + '/video', saved?.video),
      }
    }),
  )
}
export async function loadLibrary(): Promise<Track[]> {
  return (await records())
    .filter((row) => row.source)
    .sort((a, b) => (a.addedOrder ?? 0) - (b.addedOrder ?? 0))
    .map(materialize)
}

function mediaDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    const finish = () => {
      const value = Number.isFinite(audio.duration) ? audio.duration : 0
      clearTimeout(timer)
      audio.onloadedmetadata = audio.onerror = null
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = setTimeout(finish, 4500)
    audio.preload = 'metadata'
    audio.onloadedmetadata = audio.onerror = finish
    audio.src = url
  })
}
const pathOf = (file: File) =>
  (file.webkitRelativePath || file.name).normalize('NFC').replace(/\\/g, '/')
const canonical = (path: string) => path.toLowerCase()
const stem = (path: string) => path.replace(/\.[^./]+$/, '')
const baseName = (path: string) => path.split('/').at(-1)!
const extension = (file: File) => file.name.toLowerCase().split('.').at(-1)!
const audioExt = new Set(['mp3', 'flac', 'm4a', 'ogg', 'wav'])
const videoExt = new Set(['mp4', 'webm'])
const lyricsRank: Record<string, number> = { lrc: 1, yrc: 2, ttml: 3 }

async function inspectAudio(file: File): Promise<AudioSource> {
  const source: AudioSource = {
    path: pathOf(file),
    title: stem(file.name),
    artist: 'Unknown artist',
    album: '',
    duration: 0,
    audio: asset(file),
  }
  try {
    const { parseBlob, selectCover } = await import('music-metadata-browser')
    const metadata = await parseBlob(file, { duration: true })
    source.title = metadata.common.title?.trim() || source.title
    source.artist =
      metadata.common.artist?.trim() ||
      metadata.common.artists?.join(', ') ||
      source.artist
    source.album = metadata.common.album?.trim() || ''
    source.duration = metadata.format.duration || 0
    const cover = selectCover(metadata.common.picture)
    if (cover?.data?.length) {
      source.cover = asset(
        new Blob([new Uint8Array(cover.data)], {
          type: cover.format || 'image/jpeg',
        }),
      )
    }
  } catch {
    // Browser decoders can still play files with absent or damaged tags.
  }
  if (!(source.duration > 0 && Number.isFinite(source.duration)))
    source.duration = await mediaDuration(file)
  if (!source.duration) throw new Error('无法读取音频：' + file.name)
  return source
}

interface Sidecar {
  file: File
  lyrics?: LyricLine[]
  video?: Asset
  rank: number
}
function matchingSource(rows: RecordData[], file: File): RecordData[] {
  const name = stem(pathOf(file))
  const exact = rows.filter(
    (row) => row.source && stem(row.source.path) === name,
  )
  if (exact.length) return exact
  const folded = rows.filter(
    (row) => row.source && canonical(stem(row.source.path)) === canonical(name),
  )
  if (folded.length === 1) return folded
  if (file.webkitRelativePath) return []
  // A standalone picker omits directories. Only match by basename when unambiguous.
  const matches = rows.filter(
    (row) =>
      row.source &&
      canonical(baseName(stem(row.source.path))) === canonical(name),
  )
  return matches.length === 1 ? matches : []
}

export async function importFiles(files: File[]): Promise<Track[]> {
  const sources: AudioSource[] = []
  const sides: Sidecar[] = []
  const failures: unknown[] = []
  for (const file of files) {
    const ext = extension(file)
    try {
      if (audioExt.has(ext)) sources.push(await inspectAudio(file))
      else if (lyricsRank[ext])
        sides.push({
          file,
          lyrics: await readLyrics(file),
          rank: lyricsRank[ext],
        })
      else if (videoExt.has(ext))
        sides.push({ file, video: asset(file), rank: 0 })
    } catch (error) {
      failures.push(error)
    }
  }
  if (!sources.length && !sides.length) {
    if (failures.length) throw failures[0]
    return []
  }
  const changed = await edit<RecordData[]>((store, done) => {
    const read = store.getAll()
    read.onsuccess = () => {
      const map = new Map((read.result as RecordData[]).map((r) => [r.id, r]))
      const modified = new Set<string>()
      let nextOrder = Array.from(map.values()).reduce(
        (max, row) => Math.max(max, row.addedOrder ?? 0),
        0,
      )
      for (const source of sources) {
        const id = 'local:' + source.path
        const existing = map.get(id)
        map.set(id, {
          ...existing,
          id,
          source,
          addedOrder: existing?.addedOrder ?? ++nextOrder,
        })
        modified.add(id)
      }
      const rows = Array.from(map.values())
      for (const side of sides.sort((a, b) => a.rank - b.rank)) {
        for (const row of matchingSource(rows, side.file)) {
          if (side.lyrics) row.lyrics = side.lyrics
          if (side.video) row.video = side.video
          modified.add(row.id)
        }
      }
      const updated = Array.from(modified, (id) => map.get(id)!)
      for (const row of updated) store.put(row)
      done(updated)
    }
  })
  return changed.map(materialize)
}

export async function bindLyrics(track: Track, file: File): Promise<Track> {
  const lyrics = await readLyrics(file, track.duration)
  await patchOne(track.id, { lyrics })
  return { ...track, lyrics }
}
export async function bindVideo(
  track: Track | null,
  file: File | null,
): Promise<string | undefined> {
  if (file && !videoExt.has(extension(file)))
    throw new Error('请选择 MP4 或 WebM 视频')
  const id = track?.id ?? globalId
  const video = file ? asset(file) : undefined
  await patchOne(id, { video })
  return urlFor(id + '/video', video)
}
export async function loadGlobalVideo(): Promise<string | undefined> {
  const db = await openDatabase()
  const row: RecordData | undefined = await result(
    db.transaction(storeName).objectStore(storeName).get(globalId),
  )
  return urlFor(globalId + '/video', row?.video)
}
