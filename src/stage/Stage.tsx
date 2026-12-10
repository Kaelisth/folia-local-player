import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowLeft,
  Aperture,
  Check,
  ChevronDown,
  CircleDot,
  Film,
  Focus,
  Frame,
  Image as StillImage,
  Languages,
  MessageCircle,
  Minus,
  MoveHorizontal,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  X,
} from 'lucide-react'
import type { Track } from '../types'
import Scene from './Scene'
import type { LyricMode } from './lyricsCanvas'
import './stage.css'

export type StageProps = {
  track: Track
  playing: boolean
  audio: HTMLAudioElement
  globalVideo?: string
  onExit: () => void
  onToggle: () => void
  onSkip: (n: number) => void
  onLyrics: (f: File) => Promise<void>
  onVideo: (f: File | null, global: boolean) => Promise<void>
  language: 'en' | 'zh'
}

const modes = [
  {
    id: 'spotlight',
    short: 'Spotlight',
    zh: '流光',
    icon: CircleDot,
    title: 'Spotlight',
  },
  {
    id: 'flow',
    short: 'Kinetic',
    zh: '流线',
    icon: MoveHorizontal,
    title: 'Kinetic Flow',
  },
  {
    id: 'matte',
    short: 'Matte',
    zh: '时计',
    icon: Frame,
    title: 'PV Matte & Clock',
  },
  {
    id: 'stars',
    short: 'Orbit',
    zh: '星轨',
    icon: Orbit,
    title: 'Constellation 3D',
  },
  {
    id: 'chat',
    short: 'Chat',
    zh: '对话',
    icon: MessageCircle,
    title: 'Chat Bubble',
  },
] as const

const fmt = (s: number) => {
  const seconds = Math.floor(Number.isFinite(s) ? Math.max(0, s) : 0)
  return (
    Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0') +
    ':' +
    (seconds % 60).toString().padStart(2, '0')
  )
}
function read(key: string, fallback: string) {
  try {
    return localStorage.getItem('folia.stage.' + key) ?? fallback
  } catch {
    return fallback
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem('folia.stage.' + key, value)
  } catch {
    /* Storage may be unavailable in private mode. */
  }
}
function preferredMode(): LyricMode {
  const mode = read('mode', 'spotlight')
  return modes.find((m) => m.id === mode)?.id ?? 'spotlight'
}

export default function Stage({
  track,
  playing,
  audio,
  globalVideo,
  onExit,
  onToggle,
  onSkip,
  onLyrics,
  onVideo,
  language,
}: StageProps) {
  const zh = language === 'zh'
  const [shown, setShown] = useState(true)
  const [settings, setSettings] = useState(false)
  const [mode, setMode] = useState<LyricMode>(preferredMode)
  const [pure, setPure] = useState(false)
  const [bilingual, setBilingual] = useState(
    () => read('bilingual', 'true') === 'true',
  )
  const [offset, setOffset] = useState(
    () => Number(read('offset.' + track.id, '0')) || 0,
  )
  const [clock, setClock] = useState(() => ({
    time: audio.currentTime,
    duration: Number.isFinite(audio.duration) ? audio.duration : track.duration,
  }))
  const [locked, setLocked] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [mediaReady, setMediaReady] = useState('')
  const [busy, setBusy] = useState(false)
  const [bounds, setBounds] = useState({ top: 72, bottom: 200 })
  const stage = useRef<HTMLDivElement>(null),
    space = useRef<HTMLDivElement>(null),
    scene = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLElement>(null),
    controls = useRef<HTMLElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null),
    settingsClose = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(),
    feedbackTimer = useRef<ReturnType<typeof setTimeout>>()
  const tapTimer = useRef<ReturnType<typeof setTimeout>>()
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null)
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const importType = useRef<'lyrics' | 'video' | 'global'>('lyrics')
  const fsOwned = useRef(false)
  const mounted = useRef(true)
  const videoUrl = track.video || globalVideo || ''
  const overlay = shown && !settings
  const t = (en: string, cn: string) => (zh ? cn : en)

  const announce = useCallback((message: string) => {
    clearTimeout(feedbackTimer.current)
    setFeedback(message)
    feedbackTimer.current = setTimeout(() => setFeedback(''), 2200)
  }, [])

  const wake = useCallback(() => {
    clearTimeout(timer.current)
    setShown(true)
    timer.current = setTimeout(() => setShown(false), 3000)
  }, [])
  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setShown(false)
  }, [])

  useEffect(() => {
    mounted.current = true
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    stage.current?.focus({ preventScroll: true })
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
      clearTimeout(feedbackTimer.current)
      clearTimeout(tapTimer.current)
      if (fsOwned.current && document.fullscreenElement)
        void document.exitFullscreen().catch(() => {})
      previous?.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (settings) {
      clearTimeout(timer.current)
      settingsClose.current?.focus({ preventScroll: true })
    } else wake()
  }, [settings, wake])

  useEffect(() => {
    const refresh = () => {
      const duration = Number.isFinite(audio.duration)
        ? audio.duration
        : track.duration
      setClock({ time: audio.currentTime || 0, duration })
    }
    setOffset(Number(read('offset.' + track.id, '0')) || 0)
    refresh()
    for (const name of [
      'timeupdate',
      'durationchange',
      'loadedmetadata',
      'seeked',
      'emptied',
    ])
      audio.addEventListener(name, refresh)
    return () => {
      for (const name of [
        'timeupdate',
        'durationchange',
        'loadedmetadata',
        'seeked',
        'emptied',
      ])
        audio.removeEventListener(name, refresh)
    }
  }, [audio, track.id, track.duration])

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (!space.current || !top.current || !controls.current) return
      setBounds({
        top: top.current.offsetTop + top.current.offsetHeight + 10,
        bottom: space.current.clientHeight - controls.current.offsetTop + 10,
      })
    })
    if (space.current) observer.observe(space.current)
    if (controls.current) observer.observe(controls.current)
    if (top.current) observer.observe(top.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const node = video.current
    if (!node || !videoUrl) return
    const update = () => {
      if (document.hidden || !playing) node.pause()
      else void node.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      document.removeEventListener('visibilitychange', update)
      node.pause()
    }
  }, [playing, videoUrl])

  useEffect(() => {
    const orientation = screen.orientation
    return () => {
      if (locked) orientation?.unlock?.()
    }
  }, [locked])

  const dismissSettings = useCallback(() => {
    setSettings(false)
    wake()
    setTimeout(() => settingsButton.current?.focus({ preventScroll: true }), 0)
  }, [wake])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target
      if (e.key === 'Tab') {
        if (!settings) wake()
        const scope = settings
          ? stage.current?.querySelector('.stg-sheet')
          : stage.current
        const items = scope?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]):not([type=file]), [tabindex="0"]',
        )
        const focusable = items
          ? [...items].filter(
              (item) =>
                item.offsetParent !== null &&
                getComputedStyle(item).visibility !== 'hidden',
            )
          : []
        const first = focusable[0],
          last = focusable[focusable.length - 1]
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === stage.current)
        ) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (settings) dismissSettings()
        else onExit()
      } else if (
        !settings &&
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLButtonElement
        )
      ) {
        if (e.code === 'Space') {
          e.preventDefault()
          onToggle()
          wake()
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          onSkip(e.key === 'ArrowLeft' ? -1 : 1)
          wake()
        }
      }
    }
    stage.current?.addEventListener('keydown', onKey)
    const el = stage.current
    return () => el?.removeEventListener('keydown', onKey)
  }, [settings, dismissSettings, onExit, onSkip, onToggle, wake])

  const setOrientation = async () => {
    wake()
    if (locked) {
      screen.orientation?.unlock?.()
      setLocked(false)
      if (fsOwned.current && document.fullscreenElement)
        await document.exitFullscreen().catch(() => {})
      fsOwned.current = false
      return
    }
    setLocked(true)
    try {
      if (stage.current?.requestFullscreen && !document.fullscreenElement) {
        await stage.current.requestFullscreen()
        fsOwned.current = true
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (s: string) => Promise<void>
      }
      await orientation?.lock?.('landscape')
    } catch {
      /* The CSS viewport rotation provides cinema framing on browsers without orientation locking. */
    }
  }
  const changeOffset = (step: number) => {
    const next = Math.round((offset + step) * 10) / 10
    setOffset(next)
    store('offset.' + track.id, String(next))
    wake()
  }
  const togglePure = () => {
    setPure(!pure)
    if (pure) wake()
    else hide()
  }
  const chooseFile = (kind: typeof importType.current) => {
    importType.current = kind
    if (file.current) {
      file.current.accept =
        kind === 'lyrics'
          ? '.lrc,.ttml,.yrc'
          : '.mp4,.webm,video/mp4,video/webm'
      file.current.value = ''
      file.current.click()
    }
  }
  const importAsset = async (
    picked: File | null,
    kind: typeof importType.current,
  ) => {
    setBusy(true)
    try {
      if (kind === 'lyrics') {
        if (!picked) return
        await onLyrics(picked)
      } else await onVideo(picked, kind === 'global')
      if (!mounted.current) return
      setSettings(false)
      announce(
        picked
          ? t('Imported', '已导入') + ' · ' + picked.name
          : t('Background removed', '已移除背景'),
      )
    } catch (e) {
      if (mounted.current)
        announce(
          e instanceof Error
            ? e.message
            : t('Could not import this file', '无法导入此文件'),
        )
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  const position = (e: ReactPointerEvent) => {
    const rotated =
      locked && window.matchMedia('(orientation: portrait)').matches
    return rotated
      ? { x: e.clientY, y: -e.clientX }
      : { x: e.clientX, y: e.clientY }
  }
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0) return
    start.current = { ...position(e), id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!start.current || start.current.id !== e.pointerId || !scene.current)
      return
    const point = position(e),
      dx = point.x - start.current.x,
      dy = point.y - start.current.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return
    scene.current.style.transition = 'none'
    scene.current.style.transform =
      Math.abs(dx) > Math.abs(dy)
        ? 'translate3d(' + dx * 0.15 + 'px,0,0) scale(1.045)'
        : 'translate3d(0,' +
          Math.max(0, dy) * 0.16 +
          'px,0) scale(' +
          (1 - Math.min(0.04, Math.max(0, dy) / 3500)) +
          ')'
  }
  const resetDrag = () => {
    start.current = null
    if (scene.current) {
      scene.current.style.transition = ''
      scene.current.style.transform = ''
    }
  }
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const origin = start.current
    if (!origin || origin.id !== e.pointerId) return
    resetDrag()
    const point = position(e),
      dx = point.x - origin.x,
      dy = point.y - origin.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 14) {
      clearTimeout(tapTimer.current)
      lastTap.current = null
      if (Math.abs(dx) > 49 && Math.abs(dx) > Math.abs(dy) * 1.15)
        onSkip(dx < 0 ? 1 : -1)
      else if (dy > 64 && dy > Math.abs(dx) * 1.15) onExit()
      return
    }
    const now = performance.now()
    if (
      lastTap.current &&
      now - lastTap.current.time < 310 &&
      Math.hypot(point.x - lastTap.current.x, point.y - lastTap.current.y) < 36
    ) {
      clearTimeout(tapTimer.current)
      lastTap.current = null
      onToggle()
      announce(playing ? t('Paused', '已暂停') : t('Playing', '播放中'))
    } else {
      clearTimeout(tapTimer.current)
      lastTap.current = { time: now, ...point }
      tapTimer.current = setTimeout(() => {
        lastTap.current = null
        if (shown) hide()
        else wake()
      }, 310)
    }
  }
  const seek = (seconds: number) => {
    if (!Number.isFinite(seconds) || !Number.isFinite(audio.duration)) return
    audio.currentTime = Math.min(audio.duration, Math.max(0, seconds))
    setClock((c) => ({ ...c, time: audio.currentTime }))
    wake()
  }
  const progress = Math.min(100, (100 * clock.time) / (clock.duration || 1))
  const currentLine = track.lyrics.find(
    (l) =>
      l.start <= audio.currentTime + offset &&
      l.end > audio.currentTime + offset,
  )
  return (
    <div
      className={'stg' + (locked ? ' stg-locked' : '')}
      ref={stage}
      role="dialog"
      aria-modal="true"
      aria-label={t('Playback stage', '播放舞台')}
      tabIndex={-1}
    >
      <div className="stg-space" ref={space}>
        <div className="stg-scene" ref={scene}>
          {videoUrl && (
            <video
              key={videoUrl}
              ref={video}
              className="stg-film"
              src={videoUrl}
              loop
              muted
              playsInline
              preload="auto"
              onLoadedData={() => setMediaReady(videoUrl)}
              onError={() => {
                setMediaReady('')
                announce(
                  t(
                    'Video unavailable · Cover background',
                    '视频无法解码 · 已使用封面背景',
                  ),
                )
              }}
            />
          )}
          <Scene
            track={track}
            audio={audio}
            playing={playing}
            mode={mode}
            offset={offset}
            bilingual={bilingual}
            pure={pure}
            videoReady={!!videoUrl && mediaReady === videoUrl}
            videoNode={video.current}
            bounds={overlay ? bounds : { top: 20, bottom: 28 }}
          />
          {pure && (
            <div className={'stg-pure' + (overlay ? ' stg-pure-tools' : '')}>
              <div>
                <small>{track.artist}</small>
                <h2>{track.title}</h2>
              </div>
              {track.cover && (
                <figure>
                  <img src={track.cover} alt="" />
                </figure>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label={t('Toggle stage controls', '显示或收起播控')}
          className="stg-hit"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={resetDrag}
          onClick={(e) => {
            if (e.detail === 0) {
              if (shown) hide()
              else wake()
            }
          }}
        />
        <span className="stg-sr">
          {track.artist} — {track.title}. {currentLine?.text}{' '}
          {bilingual && currentLine?.translation}
        </span>
        <div
          className={'stg-chrome' + (overlay ? ' stg-visible' : '')}
          aria-hidden={!overlay}
          onPointerDown={wake}
        >
          <header className="stg-top" ref={top}>
            <button
              type="button"
              className="stg-tool stg-back"
              onClick={onExit}
              aria-label={t('Back to library', '返回曲库')}
              title={t('Back to library', '返回曲库')}
            >
              <ArrowLeft />
            </button>
            <div className="stg-track">
              <strong>{track.title}</strong>
              <span>{track.artist}</span>
            </div>
            <div className="stg-tools">
              <button
                type="button"
                className="stg-tool"
                onClick={togglePure}
                aria-pressed={pure}
                aria-label={t('Pure appreciation mode', '纯粹欣赏模式')}
                title={t('Pure appreciation mode', '纯粹欣赏模式')}
              >
                <Focus />
              </button>
              <button
                type="button"
                className="stg-tool"
                onClick={() => void setOrientation()}
                aria-pressed={locked}
                aria-label={t('Landscape lock', '横屏锁定')}
                title={t('Landscape lock', '横屏锁定')}
              >
                <RotateCw />
              </button>
              <button
                type="button"
                className="stg-tool"
                ref={settingsButton}
                onClick={() => setSettings(true)}
                aria-label={t('Stage settings and imports', '舞台设置与导入')}
                title={t('Stage settings and imports', '舞台设置与导入')}
              >
                <SlidersHorizontal />
              </button>
            </div>
          </header>
          <section
            className="stg-console"
            ref={controls}
            aria-label={t('Playback controls', '播控')}
          >
            <div className="stg-seek">
              <time>{fmt(clock.time)}</time>
              <input
                type="range"
                min={0}
                max={clock.duration || 1}
                step={0.05}
                value={Math.min(clock.time, clock.duration || 1)}
                aria-label={t('Seek', '播放进度')}
                aria-valuetext={fmt(clock.time)}
                style={{ '--stg-progress': progress + '%' } as CSSProperties}
                onChange={(e) => seek(e.currentTarget.valueAsNumber)}
              />
              <time>{fmt(clock.duration)}</time>
            </div>
            <div className="stg-playback">
              <button
                type="button"
                className="stg-lang"
                aria-label={t('Bilingual lyrics', '双语歌词')}
                title={t('Bilingual lyrics', '双语歌词')}
                aria-pressed={bilingual}
                onClick={() => {
                  setBilingual(!bilingual)
                  store('bilingual', String(!bilingual))
                  wake()
                }}
              >
                <Languages />
              </button>
              <div className="stg-transport">
                <button
                  type="button"
                  onClick={() => {
                    onSkip(-1)
                    wake()
                  }}
                  aria-label={t('Previous track', '上一曲')}
                >
                  <SkipBack />
                </button>
                <button
                  type="button"
                  className="stg-play"
                  onClick={() => {
                    onToggle()
                    wake()
                  }}
                  aria-label={playing ? t('Pause', '暂停') : t('Play', '播放')}
                >
                  {playing ? <Pause /> : <Play />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSkip(1)
                    wake()
                  }}
                  aria-label={t('Next track', '下一曲')}
                >
                  <SkipForward />
                </button>
              </div>
              <div className="stg-offset">
                <button
                  type="button"
                  aria-label={t(
                    'Lyric time minus 0.1 seconds',
                    '歌词时间减 0.1 秒',
                  )}
                  onClick={() => changeOffset(-0.1)}
                >
                  <Minus />
                </button>
                <output title={t('Lyric timing offset', '歌词时间偏移')}>
                  {offset >= 0 ? '+' : ''}
                  {offset.toFixed(1)}s
                </output>
                <button
                  type="button"
                  aria-label={t(
                    'Lyric time plus 0.1 seconds',
                    '歌词时间加 0.1 秒',
                  )}
                  onClick={() => changeOffset(0.1)}
                >
                  <Plus />
                </button>
              </div>
            </div>
            <div
              className="stg-modes"
              role="group"
              aria-label={t('Lyric modes', '歌词模式')}
            >
              {modes.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  aria-pressed={!pure && mode === m.id}
                  title={m.title}
                  aria-label={m.title}
                  onClick={() => {
                    setMode(m.id)
                    store('mode', m.id)
                    setPure(false)
                    wake()
                  }}
                >
                  <m.icon />
                  <span>{zh ? m.zh : m.short}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
        {!overlay && !settings && (
          <div className="stg-capsule" aria-hidden="true">
            <i style={{ transform: 'scaleX(' + progress / 100 + ')' }} />
          </div>
        )}
        {settings && (
          <div className="stg-modal" onClick={dismissSettings}>
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="stg-settings-label"
              className="stg-sheet"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="stg-sheet-head">
                <h2 id="stg-settings-label">
                  {t('Stage settings', '舞台设置')}
                </h2>
                <button
                  type="button"
                  className="stg-tool"
                  ref={settingsClose}
                  aria-label={t('Close settings', '关闭设置')}
                  onClick={dismissSettings}
                >
                  <X />
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                className="stg-setting"
                onClick={() => chooseFile('lyrics')}
              >
                <Subtitles />
                <span>
                  <strong>{t('Import lyrics', '导入歌词')}</strong>
                  <small>LRC · TTML · YRC</small>
                </span>
                <Plus />
              </button>
              <button
                type="button"
                disabled={busy}
                className="stg-setting"
                onClick={() => chooseFile('video')}
              >
                <Film />
                <span>
                  <strong>{t('Track video', '单曲视频背景')}</strong>
                  <small>
                    {t(
                      'MP4 / WebM for this track',
                      '此曲专用的 MP4 / WebM 视频',
                    )}
                  </small>
                </span>
                {track.video ? <Check /> : <Plus />}
              </button>
              {track.video && (
                <button
                  type="button"
                  disabled={busy}
                  className="stg-remove"
                  onClick={() => void importAsset(null, 'video')}
                >
                  {t('Remove track video', '移除单曲视频')}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className="stg-setting"
                onClick={() => chooseFile('global')}
              >
                <StillImage />
                <span>
                  <strong>{t('Library video', '全局视频背景')}</strong>
                  <small>
                    {t(
                      'Default background for all tracks',
                      '用作所有曲目的默认背景',
                    )}
                  </small>
                </span>
                {globalVideo ? <Check /> : <Plus />}
              </button>
              {globalVideo && (
                <button
                  type="button"
                  disabled={busy}
                  className="stg-remove"
                  onClick={() => void importAsset(null, 'global')}
                >
                  {t('Remove library video', '移除全局视频')}
                </button>
              )}
              <button
                type="button"
                className="stg-setting"
                onClick={() => {
                  dismissSettings()
                  setPure(!pure)
                }}
              >
                <Aperture />
                <span>
                  <strong>{t('Pure appreciation', '纯粹欣赏')}</strong>
                  <small>
                    {t('Cover art and motion background', '封面与动态背景')}
                  </small>
                </span>
                {pure ? <Check /> : <ChevronDown />}
              </button>
            </section>
          </div>
        )}
        <div
          className={'stg-feedback' + (feedback ? ' stg-feedback-visible' : '')}
          role="status"
        >
          {feedback}
        </div>
        <input
          type="file"
          ref={file}
          hidden
          onChange={(e) => {
            const picked = e.currentTarget.files?.[0]
            if (picked) void importAsset(picked, importType.current)
          }}
        />
      </div>
    </div>
  )
}
