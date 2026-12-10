import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core'
import { useEffect, useRef, type MutableRefObject } from 'react'
import type { Track } from '../src/types'

interface TransportEvent {
  action: 'play' | 'pause' | 'stop' | 'previous' | 'next' | 'seek'
  position?: number
}

interface AndroidControls {
  sync(state: {
    trackId: string
    title: string
    artist: string
    album: string
    position: number
    duration: number
    playing: boolean
    speed: number
  }): Promise<void>
  artwork(update: { trackId: string; jpeg: string }): Promise<void>
  stop(): Promise<void>
  addListener(
    event: 'transport',
    callback: (event: TransportEvent) => void,
  ): Promise<PluginListenerHandle>
}

const controls = registerPlugin<AndroidControls>('PlaybackControls')

export const hasAndroidMedia = () =>
  Capacitor.getPlatform() === 'android' &&
  Capacitor.isPluginAvailable('PlaybackControls')

// Both IndexedDB blob URLs and packaged covers are local to the WebView.
// Send a small, cropped bitmap across the bridge, never the original file.
function loadCover(track: Track, publish: (jpeg: string) => void): () => void {
  const image = new Image()
  let active = true
  image.onload = () => {
    if (!active) return
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 192
      const context = canvas.getContext('2d')
      const size = Math.min(image.naturalWidth, image.naturalHeight)
      if (!context || !size) return
      context.drawImage(
        image,
        (image.naturalWidth - size) / 2,
        (image.naturalHeight - size) / 2,
        size,
        size,
        0,
        0,
        192,
        192,
      )
      publish(canvas.toDataURL('image/jpeg', 0.82).split(',')[1])
    } catch {
      // A broken cover leaves the track title and transport controls usable.
    }
  }
  if (track.cover) image.src = track.cover
  return () => {
    active = false
    image.onload = null
    image.removeAttribute('src')
  }
}

export function useAndroidMedia(
  audio: HTMLAudioElement,
  loaded: MutableRefObject<Track | undefined>,
  track: Track | undefined,
  play: () => void,
  pause: () => void,
  skip: (direction: number) => void,
  seek: (seconds: number) => void,
) {
  const refresh = useRef<() => void>()
  useEffect(() => {
    if (!hasAndroidMedia()) return
    let disposed = false
    let announced = false
    let artworkKey = ''
    let previouslyPlaying = false
    let cancelCover: (() => void) | undefined
    let sequence = 0
    const release = () => {
      sequence++
      cancelCover?.()
      cancelCover = undefined
      artworkKey = ''
      if (announced) void controls.stop().catch(() => {})
      announced = false
    }
    const sync = () => {
      if (disposed) return
      const current = loaded.current
      if (!current || audio.error || audio.ended) {
        release()
        return
      }
      const playing = !audio.paused
      if (playing && !previouslyPlaying) artworkKey = ''
      previouslyPlaying = playing
      if (!announced && !playing) return
      announced = true
      const generation = ++sequence
      const duration = Number.isFinite(audio.duration)
        ? audio.duration
        : current.duration
      const sent = controls.sync({
        trackId: current.id,
        title: current.title,
        artist: current.artist,
        album: current.album,
        position: Math.round((audio.currentTime || 0) * 1000),
        duration: Math.round((duration || 0) * 1000),
        playing,
        speed: audio.playbackRate,
      })
      void sent
        .then(() => {
          if (disposed || generation !== sequence) return
          const key = JSON.stringify([current.id, current.cover])
          if (artworkKey === key) return
          cancelCover?.()
          artworkKey = key
          cancelCover = loadCover(current, (jpeg) => {
            if (!disposed && announced && artworkKey === key) {
              void controls
                .artwork({ trackId: current.id, jpeg })
                .catch(() => {})
            }
          })
        })
        .catch(() => {
          // Android may deny a new foreground service if playback is initiated
          // from a background tab. A future explicit play retries normally.
          if (generation === sequence) {
            announced = false
            artworkKey = ''
          }
        })
    }
    refresh.current = sync
    const subscription = controls
      .addListener('transport', (event) => {
        if (disposed) return
        switch (event.action) {
          case 'play':
            play()
            break
          case 'pause':
            pause()
            break
          case 'previous':
            skip(-1)
            break
          case 'next':
            skip(1)
            break
          case 'seek':
            if (typeof event.position === 'number') seek(event.position / 1000)
            break
          case 'stop':
            pause()
            seek(0)
            release()
            break
        }
      })
      .catch(() => undefined)
    const events = [
      'play',
      'playing',
      'pause',
      'seeked',
      'ratechange',
      'durationchange',
      'loadedmetadata',
      'ended',
      'error',
    ]
    for (const name of events) audio.addEventListener(name, sync)
    sync()
    return () => {
      disposed = true
      refresh.current = undefined
      for (const name of events) audio.removeEventListener(name, sync)
      void subscription.then((handle) => handle?.remove()).catch(() => {})
      release()
    }
  }, [audio, loaded, play, pause, skip, seek])

  useEffect(() => {
    refresh.current?.()
  }, [track?.id, track?.title, track?.artist, track?.album, track?.cover])
}
