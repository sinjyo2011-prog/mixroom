export type MusicPlatform = 'youtube'

export interface Track {
  id: string
  platform: MusicPlatform
  platformTrackId: string
  title: string
  artist: string
  thumbnailUrl: string
  duration: number
}

export interface Playlist {
  id: string
  name: string
  tracks: Track[]
}
