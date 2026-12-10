export interface TimedWord {
  start: number
  end: number
  text: string
}
export interface LyricLine {
  start: number
  end: number
  text: string
  translation?: string
  words: TimedWord[]
}
export interface Track {
  id: string
  title: string
  artist: string
  album: string
  cover: string
  src: string
  duration: number
  lyrics: LyricLine[]
  video?: string
  demo?: boolean
}
export type Language = 'en' | 'zh'
