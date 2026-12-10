import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  AudioLines,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Grid2X2,
  Heart,
  Images,
  LayoutPanelLeft,
  LibraryBig,
  ListFilter,
  Plus,
  Search,
  SlidersHorizontal,
  Timer,
  Upload,
  X,
} from 'lucide-react'
import type { Language, Track } from './types'
import { chooseMusicFolder } from '../native/folder'
import {
  bindLyrics,
  bindVideo,
  getDemoTracks,
  hydrateDemos,
  importFiles,
  loadGlobalVideo,
  loadLibrary,
} from './library'
import { usePlayer } from './usePlayer'
import { Curtain } from './Curtain'
import Stage from './stage/Stage'
import { Magazine, Mosaic } from './Wall'
import { PlayerBar } from './PlayerBar'
import { formatTime, IconButton, Modal, save, stored, Wordmark } from './ui'
import './app.css'

type View = 'mosaic' | 'magazine'
type Sort = 'added' | 'title' | 'artist' | 'duration'
const merge = (a: Track[], b: Track[]) =>
  Array.from(new Map([...a, ...b].map((t) => [t.id, t])).values())
function App() {
  const [tracks, setTracks] = useState<Track[]>(getDemoTracks)
  const [language, setLanguage] = useState<Language>(() =>
    stored('language', navigator.language.startsWith('zh') ? 'zh' : 'en'),
  )
  const [view, setView] = useState<View>(() => stored('view', 'mosaic')),
    [tab, setTab] = useState<'library' | 'favorites'>('library')
  const [likes, setLikes] = useState<string[]>(() => stored('likes', [])),
    [focus, setFocus] = useState(0)
  const [stage, setStage] = useState(false),
    [curtain, setCurtain] = useState<{
      snapshot: HTMLElement
      scroll: number
    } | null>(null),
    [straighten, setStraighten] = useState(false)
  const [modal, setModal] = useState<'import' | 'settings' | null>(null),
    [busy, setBusy] = useState(false),
    [dragging, setDragging] = useState(false)
  const [searching, setSearching] = useState(false),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState<Sort>('added')
  const [globalVideo, setGlobalVideo] = useState<string>(),
    [toast, setToast] = useState('')
  const fileInput = useRef<HTMLInputElement>(null),
    folderInput = useRef<HTMLInputElement>(null),
    videoInput = useRef<HTMLInputElement>(null)
  const searchField = useRef<HTMLInputElement>(null),
    transitionTimer = useRef<number>(),
    toastTimer = useRef<number>(),
    loadLock = useRef(false)
  const l = (en: string, zh: string) => (language === 'zh' ? zh : en)
  const notify = useCallback((s: string) => {
    setToast(s)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3400)
  }, [])
  const p = usePlayer(tracks, notify)
  useEffect(() => {
    let live = true
    Promise.all([hydrateDemos(), loadLibrary(), loadGlobalVideo()])
      .then(([d, t, v]) => {
        if (live) {
          setTracks((prev) =>
            merge(
              merge(d, t),
              prev.filter((x) => !x.demo),
            ),
          )
          setGlobalVideo(v)
        }
      })
      .catch(() =>
        notify(
          language === 'zh'
            ? '无法读取本地曲库'
            : 'Could not read the saved library',
        ),
      )
    return () => {
      live = false
    }
  }, [notify])
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
    save('language', language)
  }, [language])
  useEffect(() => {
    save('view', view)
  }, [view])
  useEffect(() => {
    save('likes', likes)
  }, [likes])
  useEffect(() => {
    if (searching) searchField.current?.focus()
  }, [searching])
  useEffect(() => {
    if (!stage) return
    const back = () => {
      setStage(false)
      setCurtain(null)
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [stage])
  useEffect(
    () => () => {
      window.clearTimeout(transitionTimer.current)
      window.clearTimeout(toastTimer.current)
    },
    [],
  )
  const favorite = (id: string) =>
    setLikes((a) => (a.includes(id) ? a.filter((v) => v !== id) : [...a, id]))
  const likedIds = useMemo(() => new Set(likes), [likes])
  const trackNumbers = useMemo(
    () => new Map(tracks.map((track, index) => [track.id, index + 1])),
    [tracks],
  )
  const visible = useMemo(
    () => tracks.filter((t) => tab === 'library' || likedIds.has(t.id)),
    [tracks, tab, likedIds],
  )
  const currentId = p.track?.id
  useEffect(() => {
    const selected = visible.findIndex((t) => t.id === currentId)
    if (selected >= 0) setFocus(selected)
  }, [currentId, visible])
  const list = useMemo(() => {
    const q = query.toLocaleLowerCase().trim()
    const a = visible.filter((t) =>
      [t.title, t.artist, t.album].some((s) =>
        s.toLocaleLowerCase().includes(q),
      ),
    )
    return sort === 'added'
      ? a
      : a.sort((x, y) =>
          sort === 'duration'
            ? x.duration - y.duration
            : x[sort].localeCompare(y[sort]),
        )
  }, [visible, query, sort])
  const currentFocus = visible.length ? focus % visible.length : 0
  const wallTracks = visible
    .slice(currentFocus)
    .concat(visible.slice(0, currentFocus))
  const openStage = (fromMagazine = false) => {
    if (stage || straighten) return
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    const library = document.querySelector<HTMLElement>('.library-shell')
    const wall =
      !reduced && !fromMagazine && library
        ? {
            snapshot: library.cloneNode(true) as HTMLElement,
            scroll: window.scrollY,
          }
        : null
    const reveal = () => {
      setStraighten(false)
      setStage(true)
      setCurtain(wall)
      window.history.pushState({ foliaStage: true }, '', '#stage')
      transitionTimer.current = window.setTimeout(() => setCurtain(null), 880)
    }
    window.clearTimeout(transitionTimer.current)
    if (fromMagazine && !reduced) {
      setStraighten(true)
      transitionTimer.current = window.setTimeout(reveal, 350)
    } else reveal()
  }
  const exitStage = () => {
    setStage(false)
    setCurtain(null)
    if (window.history.state?.foliaStage) window.history.back()
  }
  const enter = (t: Track) => {
    p.select(t.id, true)
    openStage(view === 'magazine')
  }
  const selectTab = (v: typeof tab) => {
    setTab(v)
    setFocus(0)
    setQuery('')
    setSearching(false)
  }
  const toggleView = (v: View) => {
    setView(v)
    setFocus(0)
  }
  const importSelection = async (files: File[]) => {
    if (!files.length || loadLock.current) return
    loadLock.current = true
    setBusy(true)
    try {
      const added = await importFiles(files)
      if (!added.length) {
        notify(
          l(
            'No matching audio or lyrics found.',
            '没有找到可导入的音频或匹配的歌词。',
          ),
        )
        return
      }
      setTracks((prev) => merge(prev, added))
      selectTab('library')
      setModal(null)
      notify(
        l(
          added.length + ' tracks updated',
          '已更新 ' + added.length + ' 首曲目',
        ),
      )
    } catch {
      notify(
        l(
          'Import failed. Check the files and available storage.',
          '导入失败，请检查文件和可用存储空间。',
        ),
      )
    } finally {
      setBusy(false)
      loadLock.current = false
    }
  }
  const onLyrics = async (f: File) => {
    if (!p.track) return
    const updated = await bindLyrics(p.track, f)
    setTracks((prev) => merge(prev, [updated]))
  }
  const onVideo = async (f: File | null, global: boolean) => {
    const t = global ? null : p.track
    if (!global && !t) return
    const v = await bindVideo(t || null, f)
    if (global) setGlobalVideo(v)
    else if (t)
      setTracks((prev) =>
        prev.map((x) => (x.id === t.id ? { ...x, video: v } : x)),
      )
  }
  const touch = useRef<{ x: number; y: number } | null>(null)
  const counts = String(visible.length).padStart(2, '0')
  const textSort = {
    added: l('Date added', '添加顺序'),
    title: l('Title', '曲名'),
    artist: l('Artist', '艺人'),
    duration: l('Duration', '时长'),
  }
  return (
    <>
      <div className="library-shell" hidden={stage}>
        <header className="site-head">
          <div className="site-head-inner">
            <button
              className="brand-btn"
              aria-label={l('Folia library', 'Folia 曲库')}
              onClick={() => {
                selectTab('library')
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              <Wordmark />
            </button>
            <span className="nav-div" />
            <nav
              className="primary-nav"
              aria-label={l('Collection', '音乐收藏')}
            >
              <button
                className={tab === 'library' ? 'selected' : ''}
                onClick={() => selectTab('library')}
                aria-current={tab === 'library' ? 'page' : undefined}
              >
                <LibraryBig />
                {l('Library', '曲库')}
              </button>
              <button
                className={tab === 'favorites' ? 'selected' : ''}
                onClick={() => selectTab('favorites')}
                aria-current={tab === 'favorites' ? 'page' : undefined}
              >
                <Heart />
                {l('Favorites', '收藏')}
              </button>
            </nav>
            <div className="head-tools">
              <button
                className="import-button"
                onClick={() => setModal('import')}
              >
                <Plus size={17} />
                <span>{l('Import music', '导入音乐')}</span>
              </button>
              <IconButton
                className="settings-button"
                label={l('Settings', '设置')}
                onClick={() => setModal('settings')}
              >
                <SlidersHorizontal size={18} />
              </IconButton>
            </div>
          </div>
        </header>
        <main className="archive">
          <div className="archive-head">
            <div>
              <div className="archive-kicker">
                <b /> {l('LOCAL COLLECTION', '本地曲库')}
                <i /> <span lang="ja">音楽アーカイブ</span>
              </div>
              <div className="title-line">
                <h1>
                  {tab === 'library'
                    ? l('Sound Archive', '声音档案')
                    : l('Favorites', '我的收藏')}
                </h1>
                <span className="archive-count">[ {counts} ]</span>
              </div>
            </div>
            <div
              className="view-toggle"
              role="group"
              aria-label={l('Library view', '曲库视图')}
            >
              <button
                aria-pressed={view === 'mosaic'}
                onClick={() => toggleView('mosaic')}
              >
                <Grid2X2 />
                {l('Mosaic', '马赛克')}
              </button>
              <button
                aria-pressed={view === 'magazine'}
                onClick={() => toggleView('magazine')}
              >
                <LayoutPanelLeft />
                {l('Magazine', '杂志墙')}
              </button>
            </div>
          </div>
          {visible.length > 0 ? (
            <section
              className="wall-wrap"
              aria-label={l('Cover wall', '封面墙')}
              onTouchStart={(e) => {
                touch.current = {
                  x: e.touches[0].clientX,
                  y: e.touches[0].clientY,
                }
              }}
              onTouchEnd={(e) => {
                const g = touch.current
                touch.current = null
                if (!g || view !== 'mosaic') return
                const dx = e.changedTouches[0].clientX - g.x,
                  dy = e.changedTouches[0].clientY - g.y
                if (Math.abs(dx) > 72 && Math.abs(dx) > 2 * Math.abs(dy)) {
                  if (visible.length > 3)
                    setFocus(
                      (k) =>
                        (k + (dx < 0 ? 3 : -3) + visible.length) %
                        visible.length,
                    )
                  else toggleView('magazine')
                }
              }}
            >
              {view === 'mosaic' ? (
                <Mosaic
                  tracks={wallTracks}
                  allTracks={tracks}
                  language={language}
                  onPlay={enter}
                />
              ) : (
                <Magazine
                  opening={straighten}
                  tracks={visible}
                  allTracks={tracks}
                  language={language}
                  onPlay={enter}
                  focus={currentFocus}
                  onFocus={setFocus}
                />
              )}
            </section>
          ) : (
            <div className="empty-favorites">
              <Heart size={32} />
              <h2>{l('Your favorites live here', '收藏的歌曲会出现在这里')}</h2>
              <p>
                {l(
                  'Tap the heart beside a track to save it.',
                  '轻点曲目旁的爱心即可收藏。',
                )}
              </p>
              <button onClick={() => selectTab('library')}>
                {l('Back to library', '返回曲库')}
                <ArrowRight size={16} />
              </button>
            </div>
          )}
          {!!visible.length && (
            <section className="index-section">
              <div className="index-head">
                <div className="index-heading">
                  <span className="index-symbol" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <h2>{l('Track index', '曲目索引')}</h2>
                  <span className="index-num">/ {counts}</span>
                </div>
                <div className="index-tools">
                  {visible.length > 3 && view === 'mosaic' && (
                    <>
                      <IconButton
                        label={l('Previous covers', '上一组封面')}
                        onClick={() =>
                          setFocus(
                            (k) => (k - 3 + visible.length) % visible.length,
                          )
                        }
                      >
                        <ChevronLeft />
                      </IconButton>
                      <IconButton
                        label={l('Next covers', '下一组封面')}
                        onClick={() =>
                          setFocus((k) => (k + 3) % visible.length)
                        }
                      >
                        <ChevronRight />
                      </IconButton>
                    </>
                  )}
                  <IconButton
                    label={
                      searching
                        ? l('Close search', '关闭搜索')
                        : l('Search tracks', '搜索曲目')
                    }
                    className={searching ? 'active' : ''}
                    onClick={() => {
                      setSearching(!searching)
                      setQuery('')
                    }}
                  >
                    {searching ? <X /> : <Search />}
                  </IconButton>
                  <span className="tool-divider" />
                  <label className="sort-label">
                    <ListFilter size={16} />
                    <span>{textSort[sort]}</span>
                    <ChevronDown size={12} />
                    <select
                      aria-label={l('Sort tracks', '曲目排序')}
                      value={sort}
                      onChange={(e) => setSort(e.target.value as Sort)}
                    >
                      {Object.entries(textSort).map(([key, val]) => (
                        <option key={key} value={key}>
                          {val}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              {searching && (
                <div className="search-field">
                  <Search size={17} />
                  <input
                    ref={searchField}
                    placeholder={l(
                      'Search title, artist or album',
                      '搜索曲名、艺人或专辑',
                    )}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              )}
              <div
                className="track-table"
                role="table"
                aria-label={l('Tracks', '曲目')}
              >
                <div role="row" className="table-head">
                  <span role="columnheader">#</span>
                  <span role="columnheader">
                    {l('TRACK / ARTIST', '曲名 / 艺人')}
                  </span>
                  <span role="columnheader" className="album-cell">
                    {l('ALBUM', '专辑')}
                  </span>
                  <span role="columnheader" className="duration-cell">
                    <Timer size={13} />
                    {l('TIME', '时长')}
                  </span>
                  <span role="columnheader" className="sr-only">
                    {l('Favorite', '收藏')}
                  </span>
                </div>
                {list.map((t) => {
                  const selected = p.track?.id === t.id
                  const index = trackNumbers.get(t.id)!
                  const liked = likedIds.has(t.id)
                  return (
                    <div
                      className={
                        'track-row ' + (selected ? 'selected-row' : '')
                      }
                      role="row"
                      key={t.id}
                    >
                      <div role="cell" className="num-cell">
                        <IconButton
                          label={
                            (selected && p.playing
                              ? l('Pause', '暂停')
                              : l('Play', '播放')) +
                            ' ' +
                            t.title
                          }
                          onClick={() =>
                            selected ? p.toggle() : p.select(t.id, true)
                          }
                        >
                          {selected ? (
                            <AudioLines
                              className={p.playing ? 'eq-active' : ''}
                              size={17}
                            />
                          ) : (
                            <span>{String(index).padStart(2, '0')}</span>
                          )}
                        </IconButton>
                      </div>
                      <div role="cell" className="name-cell">
                        <button
                          className="track-name"
                          onClick={() =>
                            selected ? p.toggle() : p.select(t.id, true)
                          }
                        >
                          <img src={t.cover} alt="" loading="lazy" />
                          <span>
                            <strong>{t.title}</strong>
                            <small>{t.artist}</small>
                          </span>
                        </button>
                      </div>
                      <span role="cell" className="album-cell">
                        {t.album}
                      </span>
                      <time role="cell" className="duration-cell">
                        {formatTime(t.duration)}
                      </time>
                      <div role="cell">
                        <IconButton
                          className={'like ' + (liked ? 'liked' : '')}
                          label={
                            (liked
                              ? l('Remove favorite', '取消收藏')
                              : l('Favorite', '收藏')) +
                            ' ' +
                            t.title
                          }
                          aria-pressed={liked}
                          onClick={() => favorite(t.id)}
                        >
                          <Heart
                            size={15}
                            fill={liked ? 'currentColor' : 'none'}
                          />
                        </IconButton>
                      </div>
                    </div>
                  )
                })}
              </div>
              {!list.length && (
                <p className="no-results">
                  {l('No matching tracks.', '没有匹配的曲目。')}
                </p>
              )}
            </section>
          )}
        </main>
        <PlayerBar p={p} language={language} onOpen={openStage} />
      </div>
      <AnimatePresence>
        {stage && p.track && (
          <motion.div
            className="stage-frame"
            key="stage"
            initial={{ opacity: curtain ? 1 : 0, scale: curtain ? 1 : 1.02 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.955, y: 22 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <Stage
              track={p.track}
              playing={p.playing}
              audio={p.audio}
              globalVideo={globalVideo}
              language={language}
              onExit={exitStage}
              onToggle={p.toggle}
              onSkip={p.skip}
              onLyrics={onLyrics}
              onVideo={onVideo}
            />
          </motion.div>
        )}
      </AnimatePresence>
      {stage && curtain && <Curtain {...curtain} />}
      <input
        className="hidden-input"
        type="file"
        multiple
        ref={fileInput}
        accept=".mp3,.flac,.m4a,.ogg,.wav,.lrc,.yrc,.ttml,.mp4,.webm,audio/*"
        onChange={(e) => {
          void importSelection(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      <input
        className="hidden-input"
        type="file"
        multiple
        {...{ webkitdirectory: '', directory: '' }}
        ref={folderInput}
        onChange={(e) => {
          void importSelection(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      <input
        className="hidden-input"
        type="file"
        ref={videoInput}
        accept=".mp4,.webm"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f)
            void onVideo(f, true)
              .then(() =>
                notify(l('Global background saved', '已保存全局背景')),
              )
              .catch(() => notify(l('Could not save video', '视频保存失败')))
          e.target.value = ''
        }}
      />
      {modal === 'import' && (
        <Modal
          title={l('Import music', '导入音乐')}
          closeLabel={l('Close', '关闭')}
          onClose={() => {
            if (!busy) setModal(null)
          }}
        >
          <p className="modal-desc">
            {l(
              'Add local tracks, or select a folder to include matching lyrics and video.',
              '添加本地音轨，或选择文件夹以关联同名歌词和视频。',
            )}
          </p>
          <button
            className={'drop-zone ' + (dragging ? 'dragging' : '')}
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              void importSelection(Array.from(e.dataTransfer.files))
            }}
          >
            <Upload size={26} />
            <b>
              {busy
                ? l('Importing…', '正在导入…')
                : l('Choose audio files', '选择音频文件')}
            </b>
            <small>MP3 · FLAC · M4A · OGG · WAV</small>
          </button>
          <button
            className="modal-action"
            disabled={busy}
            onClick={() =>
              void chooseMusicFolder(
                folderInput.current,
                importSelection,
              ).catch(() =>
                notify(
                  l('Could not read this folder.', '无法读取所选文件夹。'),
                ),
              )
            }
          >
            <FolderOpen size={18} />
            {l('Import a folder', '导入文件夹')}
            <ArrowRight size={16} />
          </button>
        </Modal>
      )}
      {modal === 'settings' && (
        <Modal
          title={l('Player settings', '播放设置')}
          closeLabel={l('Close', '关闭')}
          onClose={() => setModal(null)}
        >
          <div className="setting-row">
            <span>{l('Interface language', '界面语言')}</span>
            <select
              aria-label="Interface language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
            >
              <option value="en">English</option>
              <option value="zh">简体中文</option>
            </select>
          </div>
          <div className="setting-row">
            <span>{l('Library view', '曲库视图')}</span>
            <select
              aria-label={l('Default view', '默认视图')}
              value={view}
              onChange={(e) => toggleView(e.target.value as View)}
            >
              <option value="mosaic">{l('Mosaic', '马赛克')}</option>
              <option value="magazine">{l('Magazine', '杂志墙')}</option>
            </select>
          </div>
          <div className="setting-row">
            <span>{l('Global stage video', '全局舞台视频')}</span>
            <button onClick={() => videoInput.current?.click()}>
              <Images size={16} />
              {globalVideo
                ? l('Replace', '替换')
                : l('Choose video', '选择视频')}
            </button>
          </div>
          {globalVideo && (
            <button
              className="modal-action"
              onClick={() =>
                void onVideo(null, true).catch(() =>
                  notify(l('Could not remove video', '移除失败')),
                )
              }
            >
              {l('Remove global video', '移除全局视频')}
              <X size={16} />
            </button>
          )}
        </Modal>
      )}
      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
export default App
