import { useCallback, useEffect, useRef, useState } from 'react'
import type { Track } from './types'
import { hasAndroidMedia, useAndroidMedia } from '../native/androidMedia'

export type RepeatMode = 'off' | 'one' | 'all'

const volumeKey = 'folia.volume'

function initialVolume() {
  try {
    const stored = localStorage.getItem(volumeKey)
    if (stored !== null && Number.isFinite(Number(stored))) {
      return Math.min(1, Math.max(0, Number(stored)))
    }
  } catch {
    /* Storage can be unavailable in a private WebView. */
  }
  return 0.8
}

function shuffled(ids: string[]) {
  const order = ids.slice()
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

function availableDuration(audio: HTMLAudioElement, fallback = 0) {
  return Number.isFinite(audio.duration) && audio.duration > 0
    ? audio.duration
    : fallback
}

export function usePlayer(tracks: Track[], onError: (message: string) => void) {
  const [volume, storeVolume] = useState(initialVolume)
  const [audio] = useState(() => {
    const element = new Audio()
    // A consistent CORS mode lets Chromium seek across initial network and
    // service-worker range responses when the PWA takes control mid-playback.
    element.crossOrigin = 'anonymous'
    element.preload = 'metadata'
    element.volume = volume
    return element
  })
  const [activeId, setActiveId] = useState(tracks[0]?.id)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(tracks[0]?.duration ?? 0)
  const [repeat, setRepeat] = useState<RepeatMode>('off')
  const [shuffle, setShuffle] = useState(false)

  const catalog = useRef(tracks)
  const handleError = useRef(onError)
  catalog.current = tracks
  handleError.current = onError

  const loaded = useRef<Track>()
  const playRequest = useRef(0)
  const reportedError = useRef(-1)
  const deferredSeek = useRef<number | null>(null)
  const repeatMode = useRef<RepeatMode>('off')
  const shuffleOrder = useRef<string[] | null>(null)
  const track = tracks.find((item) => item.id === activeId) ?? tracks[0]

  const setVolume = useCallback(
    (value: number) => {
      if (!Number.isFinite(value)) return
      const next = Math.max(0, Math.min(1, value))
      audio.volume = next
      storeVolume(next)
      try {
        localStorage.setItem(volumeKey, String(next))
      } catch {
        /* Playback is still available. */
      }
    },
    [audio],
  )

  const report = useCallback((message: string) => {
    if (reportedError.current !== playRequest.current) {
      reportedError.current = playRequest.current
      handleError.current(message)
    }
  }, [])

  const load = useCallback(
    (item: Track) => {
      setActiveId(item.id)
      const previous = loaded.current
      loaded.current = item
      if (previous?.id === item.id && previous.src === item.src) return
      ++playRequest.current
      deferredSeek.current = null
      audio.src = item.src
      audio.load()
      setPlaying(false)
      setPosition(0)
      setDuration(item.duration)
    },
    [audio],
  )

  const play = useCallback(() => {
    if (!loaded.current) {
      const first = catalog.current[0]
      if (!first) return
      load(first)
    }
    const request = ++playRequest.current
    // Keep play() on the original input event stack for mobile user activation.
    const result = audio.play()
    setPlaying(!audio.paused)
    void result.catch((error: DOMException) => {
      if (request !== playRequest.current || error.name === 'AbortError') return
      setPlaying(false)
      report(
        error.name === 'NotAllowedError'
          ? 'Tap play to allow audio on this device.'
          : 'This audio file could not be played. Check the file and its codec.',
      )
    })
  }, [audio, load, report])

  const pause = useCallback(() => {
    ++playRequest.current
    audio.pause()
    setPlaying(false)
  }, [audio])

  const seek = useCallback(
    (seconds: number) => {
      if (!Number.isFinite(seconds) || !loaded.current) return
      const length = availableDuration(audio, loaded.current.duration)
      const next = Math.max(
        0,
        Math.min(length > 0 ? length : Infinity, seconds),
      )
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        audio.currentTime = next
      } else {
        deferredSeek.current = next
      }
      setPosition(next)
    },
    [audio],
  )

  const select = useCallback(
    (id: string, start = true) => {
      const item = catalog.current.find((candidate) => candidate.id === id)
      if (!item) return
      load(item)
      if (start) play()
      else pause()
    },
    [load, pause, play],
  )

  const toggle = useCallback(() => {
    if (audio.paused) play()
    else pause()
  }, [audio, pause, play])

  const toggleShuffle = useCallback(() => {
    if (shuffleOrder.current) {
      shuffleOrder.current = null
      setShuffle(false)
      return
    }
    const current = loaded.current?.id
    const others = shuffled(
      catalog.current
        .filter((item) => item.id !== current)
        .map((item) => item.id),
    )
    shuffleOrder.current = current ? [current, ...others] : others
    setShuffle(true)
  }, [])

  const cycleRepeat = useCallback(() => {
    const next = { off: 'one', one: 'all', all: 'off' } as const
    repeatMode.current = next[repeatMode.current]
    setRepeat(repeatMode.current)
  }, [])

  const advance = useCallback(
    (direction: number, automatic: boolean) => {
      const ids = shuffleOrder.current ?? catalog.current.map((item) => item.id)
      if (ids.length === 0 || !direction) return
      if (automatic && repeatMode.current === 'one') {
        seek(0)
        play()
        return
      }
      const index = ids.indexOf(loaded.current?.id ?? '')
      const next = index + Math.sign(direction)
      if (automatic && next >= ids.length && repeatMode.current === 'off') {
        setPlaying(false)
        return
      }
      const id = ids[(next + ids.length) % ids.length]
      if (id === loaded.current?.id) seek(0)
      select(id, automatic || !audio.paused)
    },
    [audio, play, seek, select],
  )

  const skip = useCallback(
    (direction: number) => advance(direction, false),
    [advance],
  )

  // Native audio stays mounted during navigation and while the screen is locked.
  useEffect(() => {
    const session =
      !hasAndroidMedia() && 'mediaSession' in navigator
        ? navigator.mediaSession
        : null
    function syncTime() {
      const length = availableDuration(audio, loaded.current?.duration)
      const current = deferredSeek.current ?? audio.currentTime
      setPosition(current)
      setDuration(length)
      if (session?.setPositionState && length > 0) {
        try {
          session.setPositionState({
            duration: length,
            playbackRate: audio.playbackRate,
            position: Math.min(length, Math.max(0, current)),
          })
        } catch {
          /* Some WebViews implement only the action handlers. */
        }
      }
    }
    function onMetadata() {
      const pending = deferredSeek.current
      deferredSeek.current = null
      if (pending !== null) seek(pending)
      syncTime()
    }
    function syncPlayback() {
      setPlaying(!audio.paused && !audio.ended)
      if (session)
        session.playbackState =
          audio.paused || audio.ended ? 'paused' : 'playing'
    }
    function onEnded() {
      syncPlayback()
      syncTime()
      advance(1, true)
    }
    function onFailure() {
      if (
        !audio.error ||
        !loaded.current ||
        audio.error.code === MediaError.MEDIA_ERR_ABORTED
      )
        return
      setPlaying(false)
      report(
        audio.error.code === MediaError.MEDIA_ERR_NETWORK
          ? 'Audio could not be loaded. Check that the local file is available.'
          : 'This audio file could not be decoded on this device.',
      )
    }
    const events: Record<string, EventListener> = {
      loadedmetadata: onMetadata,
      durationchange: syncTime,
      timeupdate: syncTime,
      seeked: syncTime,
      ratechange: syncTime,
      play: syncPlayback,
      pause: syncPlayback,
      ended: onEnded,
      error: onFailure,
    }
    for (const [name, listener] of Object.entries(events))
      audio.addEventListener(name, listener)
    const handlers: Partial<
      Record<MediaSessionAction, MediaSessionActionHandler>
    > = {
      play,
      pause,
      stop: () => {
        pause()
        seek(0)
      },
      previoustrack: () => skip(-1),
      nexttrack: () => skip(1),
      seekbackward: (action) =>
        seek(audio.currentTime - (action.seekOffset ?? 10)),
      seekforward: (action) =>
        seek(audio.currentTime + (action.seekOffset ?? 10)),
      seekto: (action) => {
        if (typeof action.seekTime === 'number') seek(action.seekTime)
      },
    }
    const supported: MediaSessionAction[] = []
    if (session) {
      for (const action of Object.keys(handlers) as MediaSessionAction[]) {
        try {
          session.setActionHandler(action, handlers[action]!)
          supported.push(action)
        } catch {
          /* Each browser exposes a different set of transport actions. */
        }
      }
    }
    return () => {
      ++playRequest.current
      for (const [name, listener] of Object.entries(events))
        audio.removeEventListener(name, listener)
      for (const action of supported) session?.setActionHandler(action, null)
      if (session) {
        session.metadata = null
        session.playbackState = 'none'
      }
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      loaded.current = undefined
    }
  }, [audio, advance, pause, play, report, seek, skip])

  useEffect(() => {
    if (!track) {
      if (loaded.current) {
        pause()
        audio.removeAttribute('src')
        audio.load()
        loaded.current = undefined
        setPosition(0)
        setDuration(0)
      }
      return
    }
    const replacingSource =
      loaded.current?.id === track.id && loaded.current.src !== track.src
    const resume = !audio.paused && replacingSource
    const previousPosition = audio.currentTime
    load(track)
    if (replacingSource) seek(previousPosition)
    if (resume) play()
  }, [audio, load, pause, play, seek, track])

  useEffect(() => {
    if (!shuffleOrder.current) return
    const ids = tracks.map((item) => item.id)
    const present = new Set(ids)
    const retained = shuffleOrder.current.filter((id) => present.has(id))
    const existing = new Set(retained)
    shuffleOrder.current = [
      ...retained,
      ...shuffled(ids.filter((id) => !existing.has(id))),
    ]
  }, [tracks])

  useEffect(() => {
    if (
      hasAndroidMedia() ||
      !('mediaSession' in navigator) ||
      typeof MediaMetadata === 'undefined'
    )
      return
    navigator.mediaSession.metadata = track
      ? new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album,
          artwork: track.cover ? [{ src: track.cover }] : [],
        })
      : null
  }, [track?.id, track?.title, track?.artist, track?.album, track?.cover])

  useAndroidMedia(audio, loaded, track, play, pause, skip, seek)

  return {
    audio,
    track,
    playing,
    position,
    duration,
    volume,
    setVolume,
    shuffle,
    toggleShuffle,
    repeat,
    cycleRepeat,
    select,
    toggle,
    skip,
    seek,
  }
}
