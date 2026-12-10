import { useState } from 'react'
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  Play,
  Sparkle,
} from 'lucide-react'
import { motion } from 'framer-motion'
import type { Language, Track } from './types'
import { IconButton, formatTime } from './ui'

const jp = ['残照', '夜行', '淡青']
export function jpTitle(t: Track) {
  const i = ['AFTERGLOW', 'NIGHT DRIVE', 'PALE BLUE'].indexOf(
    t.title.toUpperCase(),
  )
  return i >= 0 && t.demo ? jp[i] : ''
}

type WallProps = {
  tracks: Track[]
  language: Language
  onPlay: (t: Track) => void
  allTracks: Track[]
}
const num = (i: number) => String(i + 1).padStart(2, '0')
export function Mosaic({ tracks, language, onPlay, allTracks }: WallProps) {
  return (
    <div className={'mosaic total-' + Math.min(tracks.length, 3)}>
      {tracks.slice(0, 3).map((t, i) => {
        const n = num(allTracks.findIndex((x) => x.id === t.id))
        return (
          <button
            className={'art-card art-' + i}
            key={t.id}
            onClick={() => onPlay(t)}
            aria-label={
              (language === 'zh' ? '进入舞台 · ' : 'Open stage · ') + t.title
            }
          >
            <img className="wall-img" src={t.cover} alt="" draggable="false" />
            <span className="shade" />
            <span className="art-top">
              <span className="index-tag">{n}</span>
              {i === 0 && (
                <span className="feature-label">
                  {language === 'zh' ? '焦点曲目' : 'FEATURED TRACK'}
                </span>
              )}
            </span>
            {i === 0 ? (
              <span className="kanji kanji-hero" lang="ja">
                {jpTitle(t)}
              </span>
            ) : (
              <ArrowDownRight className="art-arrow" size={17} />
            )}
            <span className="caption">
              {i === 0 && (
                <span className="hero-meta">
                  <i /> {t.album}
                </span>
              )}
              <strong>{t.title}</strong>
              <span className="artist">
                {t.artist}
                {i !== 0 && (
                  <>
                    <i />
                    {formatTime(t.duration)}
                  </>
                )}
              </span>
            </span>
            {i === 0 && (
              <span className="art-play">
                <Play size={21} fill="currentColor" strokeWidth={1.4} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function Magazine({
  tracks,
  language,
  onPlay,
  allTracks,
  focus = 0,
  onFocus,
  opening = false,
}: WallProps & {
  opening?: boolean
  focus?: number
  onFocus: (n: number) => void
}) {
  const [dx, setDx] = useState(0)
  const t = tracks[focus % tracks.length],
    next = tracks[(focus + 1) % tracks.length]
  if (!t) return null
  const advance = (d: number) =>
    onFocus((focus + d + tracks.length) % tracks.length)
  const n = num(allTracks.findIndex((x) => x.id === t.id))
  return (
    <div className="magazine">
      <motion.div
        key={t.id}
        className="spread"
        initial={{ opacity: 0.3, x: 35, rotateY: -9 }}
        animate={{
          opacity: 1,
          x: 0,
          rotateY: opening ? 0 : -5,
          rotateX: opening ? 0 : 2,
          rotateZ: opening ? 0 : -2,
          scale: opening ? 1.1 : 1,
        }}
        transition={{ type: 'spring', damping: 28, stiffness: 145 }}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.14}
        dragMomentum={false}
        onDrag={(_, info) => setDx(info.offset.x)}
        onDragStart={() => setDx(1)}
        onDragEnd={(_, info) => {
          if (Math.abs(info.offset.x) > 45) advance(info.offset.x < 0 ? 1 : -1)
          window.setTimeout(() => setDx(0), 100)
        }}
      >
        <button className="paper" onClick={() => !dx && onPlay(t)}>
          <span className="paper-meta">
            <span>FOLIA / {n}</span>
            <Sparkle size={16} />
          </span>
          <span className="paper-detail">
            <img src={t.cover} alt="" draggable="false" />
            <span className="paper-jp">{jpTitle(t) || '音楽'}</span>
          </span>
          <span className="paper-title">{t.title}</span>
          <span className="paper-foot">
            {t.artist}
            <ArrowDownRight size={18} />
          </span>
        </button>
        <button
          className="paper-photo"
          onClick={() => !dx && onPlay(t)}
          aria-label={t.title}
        >
          <img src={t.cover} alt="" draggable="false" />
          <span>{t.album}</span>
        </button>
        {tracks.length > 1 && (
          <button
            className="paper-next"
            onClick={() => !dx && advance(1)}
            aria-label={next.title}
          >
            <img src={next.cover} alt="" draggable="false" />
            <strong>{next.title}</strong>
            <span>{next.artist}</span>
          </button>
        )}
      </motion.div>
      {tracks.length > 1 && (
        <div className="mag-pager">
          <IconButton
            label={language === 'zh' ? '上一跨页' : 'Previous spread'}
            onClick={() => advance(-1)}
          >
            <ArrowLeft size={16} />
          </IconButton>
          <span>
            {num(focus)} / {num(tracks.length - 1)}
          </span>
          <IconButton
            label={language === 'zh' ? '下一跨页' : 'Next spread'}
            onClick={() => advance(1)}
          >
            <ArrowRight size={16} />
          </IconButton>
        </div>
      )}
    </div>
  )
}
