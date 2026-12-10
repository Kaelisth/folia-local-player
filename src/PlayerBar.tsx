import {
  Expand,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { CSSProperties } from 'react'
import { useRef } from 'react'
import type { usePlayer } from './usePlayer'
import type { Language } from './types'
import { formatTime, IconButton } from './ui'

export function PlayerBar({
  p,
  language,
  onOpen,
}: {
  p: ReturnType<typeof usePlayer>
  language: Language
  onOpen: () => void
}) {
  const backup = useRef(0.75),
    t = p.track
  if (!t) return null
  const l = (en: string, zh: string) => (language === 'zh' ? zh : en)
  const progress = p.duration > 0 ? p.position / p.duration : 0
  return (
    <footer
      className="player-bar"
      style={{ '--mobile-progress': progress * 100 + '%' } as CSSProperties}
      aria-label={l('Music player', '音乐播放器')}
    >
      <div className="player-inner">
        <button
          className="playing-track"
          onClick={onOpen}
          title={l('Open visual stage', '打开视觉舞台')}
        >
          <img src={t.cover} alt="" />
          <span>
            <strong>{t.title}</strong>
            <small>{t.artist}</small>
          </span>
        </button>
        <div className="transport">
          <div className="transport-buttons">
            <IconButton
              className={'optional ' + (p.shuffle ? 'active' : '')}
              label={l('Shuffle', '随机播放')}
              aria-pressed={p.shuffle}
              onClick={p.toggleShuffle}
            >
              <Shuffle />
            </IconButton>
            <IconButton
              label={l('Previous track', '上一曲')}
              onClick={() => p.skip(-1)}
            >
              <SkipBack className="solid" size={16} />
            </IconButton>
            <IconButton
              className="main-play"
              label={p.playing ? l('Pause', '暂停') : l('Play', '播放')}
              onClick={p.toggle}
            >
              {p.playing ? (
                <Pause size={17} className="solid" />
              ) : (
                <Play size={17} className="solid inset-play" />
              )}
            </IconButton>
            <IconButton
              label={l('Next track', '下一曲')}
              onClick={() => p.skip(1)}
            >
              <SkipForward className="solid" size={16} />
            </IconButton>
            <IconButton
              className={'optional ' + (p.repeat !== 'off' ? 'active' : '')}
              label={l('Repeat', '循环') + ' · ' + p.repeat}
              onClick={p.cycleRepeat}
            >
              {p.repeat === 'one' ? <Repeat1 /> : <Repeat />}
            </IconButton>
          </div>
          <div className="mini-seek">
            <time>{formatTime(p.position)}</time>
            <input
              type="range"
              aria-label={l('Playback position', '播放进度')}
              min="0"
              max={p.duration || 1}
              value={Math.min(p.position, p.duration || 1)}
              step=".1"
              onChange={(e) => p.seek(+e.target.value)}
              style={{ '--fill': progress * 100 + '%' } as CSSProperties}
            />
            <time>{formatTime(p.duration || t.duration)}</time>
          </div>
        </div>
        <div className="player-tools">
          <div className="volume">
            <IconButton
              label={p.volume ? l('Mute', '静音') : l('Unmute', '恢复音量')}
              onClick={() => {
                if (p.volume) {
                  backup.current = p.volume
                  p.setVolume(0)
                } else p.setVolume(backup.current || 0.75)
              }}
            >
              {p.volume ? <Volume2 /> : <VolumeX />}
            </IconButton>
            <input
              aria-label={l('Volume', '音量')}
              type="range"
              min="0"
              max="1"
              step=".01"
              value={p.volume}
              onChange={(e) => p.setVolume(+e.target.value)}
              style={{ '--fill': p.volume * 100 + '%' } as CSSProperties}
            />
          </div>
          <span className="tool-divider" />
          <IconButton
            label={l('Open full-screen stage', '打开全屏舞台')}
            onClick={onOpen}
          >
            <Expand size={18} />
          </IconButton>
        </div>
      </div>
    </footer>
  )
}
