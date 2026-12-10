import { useEffect, useRef } from 'react'
import type { Track } from '../types'
import { drawLyrics, type LyricMode } from './lyricsCanvas'

type Props = {
  track: Track
  audio: HTMLAudioElement
  playing: boolean
  mode: LyricMode
  bilingual: boolean
  offset: number
  pure: boolean
  videoReady: boolean
  videoNode: HTMLVideoElement | null
  bounds: { top: number; bottom: number }
}
type Background = { bitmap: HTMLCanvasElement; vignette: CanvasGradient }

function buildBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  image: HTMLImageElement | null,
): Background {
  const bitmap = document.createElement('canvas')
  const scale = Math.min(1.35, 1500 / Math.max(w, h))
  bitmap.width = Math.max(1, Math.round(w * scale))
  bitmap.height = Math.max(1, Math.round(h * scale))
  const brush = bitmap.getContext('2d')!
  const bw = bitmap.width,
    bh = bitmap.height
  brush.fillStyle = '#171d22'
  brush.fillRect(0, 0, bw, bh)
  if (image && image.naturalWidth > 0) {
    const coverScale = Math.max(
      bw / image.naturalWidth,
      bh / image.naturalHeight,
    )
    const iw = image.naturalWidth * coverScale,
      ih = image.naturalHeight * coverScale
    brush.filter = 'saturate(.52) contrast(1.06)'
    brush.drawImage(image, (bw - iw) * 0.5, (bh - ih) * 0.42, iw, ih)
    brush.filter = 'none'
  } else {
    const wash = brush.createRadialGradient(
      bw * 0.58,
      bh * 0.38,
      12,
      bw * 0.54,
      bh * 0.4,
      Math.max(bw, bh) * 0.8,
    )
    wash.addColorStop(0, '#65747b')
    wash.addColorStop(0.36, '#39464e')
    wash.addColorStop(1, '#12181d')
    brush.fillStyle = wash
    brush.fillRect(0, 0, bw, bh)
  }
  const vignette = ctx.createRadialGradient(
    w * 0.5,
    h * 0.41,
    Math.min(w, h) * 0.16,
    w * 0.5,
    h * 0.47,
    Math.max(w, h) * 0.74,
  )
  vignette.addColorStop(0, 'rgba(2,6,10,.54)')
  vignette.addColorStop(0.5, 'rgba(3,6,10,.58)')
  vignette.addColorStop(1, 'rgba(1,3,5,.9)')
  return { bitmap, vignette }
}

export default function Scene(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cover = useRef<HTMLImageElement | null>(null)
  const live = useRef(props)
  const repaint = useRef<() => void>(() => {})
  live.current = props

  useEffect(() => {
    let liveImage = true
    cover.current = null
    repaint.current()
    if (!props.track.cover) return
    const image = new Image()
    image.onload = () => {
      if (liveImage) {
        cover.current = image
        repaint.current()
      }
    }
    image.src = props.track.cover
    return () => {
      liveImage = false
    }
  }, [props.track.cover])

  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const ctx = node.getContext('2d', { alpha: true })
    if (!ctx) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let w = 0,
      h = 0,
      raf = 0,
      dirty = true,
      lastPaint = -1000,
      bg: Background | undefined
    let top = live.current.bounds.top,
      bottom = live.current.bounds.bottom
    let origin = performance.now(),
      activeId = live.current.track.id
    const resize = () => {
      // client dimensions stay in the stage's coordinate system in a rotated viewport.
      w = Math.max(1, node.clientWidth)
      h = Math.max(1, node.clientHeight)
      const dpr = Math.min(
        window.devicePixelRatio || 1,
        2,
        1950 / Math.max(w, h),
      )
      node.width = Math.round(w * dpr)
      node.height = Math.round(h * dpr)
      ctx.setTransform(node.width / w, 0, 0, node.height / h, 0, 0)
      dirty = true
    }
    const render = (now: number) => {
      if (document.hidden) return
      raf = requestAnimationFrame(render)
      const {
        track,
        audio,
        mode,
        offset,
        pure,
        bilingual,
        videoReady,
        bounds,
        playing,
      } = live.current
      if (
        !dirty &&
        (reduce.matches || !playing) &&
        now - lastPaint < (reduce.matches ? 100 : 31)
      )
        return
      const dt = Math.min(100, now - lastPaint)
      lastPaint = now
      if (dirty || !bg) {
        bg = buildBackground(ctx, w, h, cover.current)
        dirty = false
      }
      if (track.id !== activeId) {
        activeId = track.id
        origin = now
      }
      const phase = reduce.matches ? 0 : (now - origin) / 1000
      ctx.clearRect(0, 0, w, h)
      if (!videoReady) {
        const over = 1.045 + 0.018 * Math.sin(phase * 0.16)
        ctx.drawImage(
          bg.bitmap,
          ((1 - over) * w) / 2 + w * 0.007 * Math.sin(phase * 0.13),
          ((1 - over) * h) / 2 + h * 0.006 * Math.cos(phase * 0.11),
          w * over,
          h * over,
        )
      }
      ctx.fillStyle = bg.vignette
      ctx.fillRect(0, 0, w, h)
      if (!videoReady && !reduce.matches) {
        ctx.fillStyle = '#e2eef6'
        for (let i = 0; i < 19; i++) {
          const angle = i * 2.39996
          const x = (0.5 + 0.51 * Math.sin(angle * 1.85 + phase * 0.015)) * w
          const y = (0.5 + 0.5 * Math.cos(angle * 0.93 + phase * 0.021)) * h
          ctx.globalAlpha = 0.09 + 0.075 * Math.sin(i * 0.93 + phase * 0.51)
          ctx.fillRect(x, y, i % 6 === 0 ? 1.6 : 1, 1)
        }
        ctx.globalAlpha = 1
      }
      const follow = reduce.matches ? 1 : 1 - Math.exp(-dt / 95)
      top += (bounds.top - top) * follow
      bottom += (bounds.bottom - bottom) * follow
      if (!pure) {
        ctx.save()
        drawLyrics(ctx, {
          width: w,
          height: h,
          time: Math.max(0, audio.currentTime + offset),
          phase,
          track,
          mode,
          bilingual,
          cover: cover.current,
          backdrop: videoReady
            ? (live.current.videoNode ?? undefined)
            : bg.bitmap,
          safeTop: top,
          safeBottom: bottom,
        })
        ctx.restore()
      }
    }
    const visibility = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden) raf = requestAnimationFrame(render)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    repaint.current = () => {
      dirty = true
    }
    document.addEventListener('visibilitychange', visibility)
    resize()
    visibility()
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      repaint.current = () => {}
    }
  }, [])

  return <canvas ref={canvas} className="stg-art" aria-hidden="true" />
}
