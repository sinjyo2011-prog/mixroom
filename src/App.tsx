import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Music2,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  X,
  Youtube,
} from 'lucide-react'
import type { Playlist, Track } from './types/music'
import YouTubePlayer from './components/YouTubePlayer'
import type { YouTubePlayerHandle } from './components/YouTubePlayer'

const initialPlaylists: Playlist[] = []

const playlistStorageKey = 'mixroom-playlists-v1'

interface StoredAppState {
  version: 4
  playlists: Playlist[]
  selectedId: string
  playbackPlaylistId: string
  currentTrackId: string
  volume?: number
  viewerOpen?: boolean
  viewerPosition?: ViewerPosition | null
}

interface ViewerPosition {
  left: number
  top: number
}

interface LoadedAppState {
  playlists: Playlist[]
  selectedId: string
  playbackPlaylistId: string
  currentTrackId: string
  volume: number
  viewerOpen: boolean
  viewerPosition: ViewerPosition | null
  warning?: string
  info?: string
}

interface LegacyPlaylist {
  id: string
  name: string
  tracks: unknown[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isTrack(value: unknown): value is Track {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && value.platform === 'youtube'
    && typeof value.platformTrackId === 'string'
    && typeof value.title === 'string'
    && typeof value.artist === 'string'
    && typeof value.thumbnailUrl === 'string'
    && typeof value.duration === 'number'
    && Number.isFinite(value.duration)
    && value.duration >= 0
}

function isLegacyPlaylist(value: unknown): value is LegacyPlaylist {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && Array.isArray(value.tracks)
}

function isPlaylist(value: unknown): value is Playlist {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && Array.isArray(value.tracks)
    && value.tracks.every(isTrack)
}

function isPlaylistArray(value: unknown): value is Playlist[] {
  return Array.isArray(value) && value.every(isPlaylist)
}

function isLegacyPlaylistArray(value: unknown): value is LegacyPlaylist[] {
  return Array.isArray(value) && value.every(isLegacyPlaylist)
}

function isViewerPosition(value: unknown): value is ViewerPosition {
  return isRecord(value)
    && typeof value.left === 'number'
    && Number.isFinite(value.left)
    && typeof value.top === 'number'
    && Number.isFinite(value.top)
}

function readStoredAppState(): LoadedAppState {
  const fallback = {
    playlists: initialPlaylists,
    selectedId: '',
    playbackPlaylistId: '',
    currentTrackId: '',
    volume: 72,
    viewerOpen: false,
    viewerPosition: null,
  }

  let stored: string | null
  try {
    stored = window.localStorage.getItem(playlistStorageKey)
  } catch {
    return { ...fallback, warning: '브라우저 저장소에 접근하지 못해 변경 사항을 저장할 수 없어요.' }
  }
  if (!stored) return fallback

  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return { ...fallback, warning: '저장된 플레이리스트 데이터가 손상되어 기본 목록을 불러왔어요.' }
  }
  if (!isRecord(parsed)) {
    return { ...fallback, warning: '저장된 플레이리스트를 읽지 못해 기본 목록을 불러왔어요.' }
  }

  let playlists: Playlist[]
  let didClearLegacyLibrary = false
  if (parsed.version === 1 && isLegacyPlaylistArray(parsed.playlists)) {
    playlists = []
    didClearLegacyLibrary = true
  } else if ((parsed.version === 2 || parsed.version === 3) && isPlaylistArray(parsed.playlists)) {
    playlists = []
    didClearLegacyLibrary = true
  } else if (parsed.version === 4 && isPlaylistArray(parsed.playlists)) {
    playlists = parsed.playlists
  } else {
    return { ...fallback, warning: '저장된 플레이리스트를 읽지 못해 기본 목록을 불러왔어요.' }
  }

  const savedSelected = typeof parsed.selectedId === 'string'
    ? playlists.find((playlist) => playlist.id === parsed.selectedId)
    : undefined
  const selectedId = savedSelected?.id ?? playlists[0]?.id ?? ''
  const savedPlaybackPlaylist = typeof parsed.playbackPlaylistId === 'string'
    ? playlists.find((playlist) => playlist.id === parsed.playbackPlaylistId)
    : undefined
  const playbackPlaylistId = savedPlaybackPlaylist?.id ?? selectedId
  const playbackPlaylist = playlists.find((playlist) => playlist.id === playbackPlaylistId)
  const savedTrack = typeof parsed.currentTrackId === 'string'
    ? playbackPlaylist?.tracks.find((track) => track.id === parsed.currentTrackId)
    : undefined
  const currentTrackId = savedTrack?.id ?? playbackPlaylist?.tracks[0]?.id ?? ''

  return {
    playlists,
    selectedId,
    playbackPlaylistId,
    currentTrackId,
    volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
      ? Math.max(0, Math.min(100, parsed.volume))
      : fallback.volume,
    viewerOpen: typeof parsed.viewerOpen === 'boolean' ? parsed.viewerOpen : fallback.viewerOpen,
    viewerPosition: isViewerPosition(parsed.viewerPosition) ? parsed.viewerPosition : fallback.viewerPosition,
    ...(didClearLegacyLibrary ? { info: '저장된 플레이리스트와 곡을 모두 비웠어요.' } : {}),
  }
}

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

interface TrackSource {
  id: string
  url: string
}

interface YouTubeMetadata {
  title?: string
  author_name?: string
  thumbnail_url?: string
}

function parseTrackSource(value: string): TrackSource {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('YouTube 영상 링크를 붙여넣어 주세요.')
  }

  const hostname = url.hostname.toLowerCase()
  if (hostname === 'youtu.be' || hostname.endsWith('.youtube.com') || hostname === 'youtube.com') {
    const id = hostname === 'youtu.be'
      ? url.pathname.split('/').filter(Boolean)[0]
      : url.searchParams.get('v')
        ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})/)?.[1]
    if (id && /^[\w-]{11}$/.test(id)) {
      return { id, url: `https://www.youtube.com/watch?v=${id}` }
    }
    throw new Error('YouTube 영상 주소에서 유효한 영상 ID를 찾지 못했습니다.')
  }

  throw new Error('YouTube 영상 링크만 추가할 수 있습니다.')
}

async function fetchTrackMetadata(source: TrackSource) {
  const response = await fetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(source.url)}&format=json`,
  )
  if (!response.ok) {
    throw new Error('YouTube에서 영상 정보를 가져오지 못했습니다. 영상 공개 설정을 확인해 주세요.')
  }
  const metadata = await response.json() as YouTubeMetadata
  if (!metadata.title) throw new Error('YouTube에서 영상 제목을 확인할 수 없습니다.')
  return {
    title: metadata.title,
    artist: metadata.author_name ?? 'YouTube',
    thumbnailUrl: metadata.thumbnail_url ?? `https://i.ytimg.com/vi/${source.id}/hqdefault.jpg`,
  }
}

function trackDuration(seconds: number) {
  return seconds > 0 ? formatTime(seconds) : '--:--'
}

export default function App() {
  const [initialState] = useState(readStoredAppState)
  const [playlists, setPlaylists] = useState(initialState.playlists)
  const [selectedId, setSelectedId] = useState(initialState.selectedId)
  const [playbackPlaylistId, setPlaybackPlaylistId] = useState(initialState.playbackPlaylistId)
  const [currentTrackId, setCurrentTrackId] = useState(initialState.currentTrackId)
  const [isPlaying, setIsPlaying] = useState(false)
  const [query, setQuery] = useState('')
  const [progress, setProgress] = useState(0)
  const [volume, setVolume] = useState(initialState.volume)
  const [viewerOpen, setViewerOpen] = useState(initialState.viewerOpen)
  const [notice, setNotice] = useState(initialState.warning ?? initialState.info ?? '')
  const [noticeIsError, setNoticeIsError] = useState(Boolean(initialState.warning))
  const [addError, setAddError] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [viewerPosition, setViewerPosition] = useState<ViewerPosition | null>(initialState.viewerPosition)
  const youtubePlayerRef = useRef<YouTubePlayerHandle>(null)
  const miniViewerRef = useRef<HTMLDivElement>(null)
  const viewerDragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)

  const selectedPlaylist = playlists.find((playlist) => playlist.id === selectedId)
  const playbackPlaylist = playlists.find((playlist) => playlist.id === playbackPlaylistId)
    ?? selectedPlaylist
  const currentTrack = playbackPlaylist?.tracks.find((track) => track.id === currentTrackId)

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const storedState: StoredAppState = {
      version: 4,
      playlists,
      selectedId,
      playbackPlaylistId,
      currentTrackId,
      volume,
      viewerOpen,
      viewerPosition,
    }
    try {
      window.localStorage.setItem(playlistStorageKey, JSON.stringify(storedState))
    } catch {
      showNotice('플레이리스트를 이 브라우저에 저장하지 못했어요.', true)
    }
  }, [playlists, selectedId, playbackPlaylistId, currentTrackId, volume, viewerOpen, viewerPosition])

  useEffect(() => {
    function keepViewerInBounds() {
      const viewer = miniViewerRef.current
      if (!viewer || !viewerPosition) return
      const { width, height } = viewer.getBoundingClientRect()
      setViewerPosition((position) => {
        if (!position) return position
        const left = Math.max(0, Math.min(position.left, window.innerWidth - width))
        const top = Math.max(0, Math.min(position.top, window.innerHeight - height))
        return left === position.left && top === position.top ? position : { left, top }
      })
    }

    window.addEventListener('resize', keepViewerInBounds)
    keepViewerInBounds()
    return () => window.removeEventListener('resize', keepViewerInBounds)
  }, [viewerOpen, viewerPosition])

  function startViewerDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (
      event.button !== 0
      || (event.target instanceof HTMLElement && event.target.closest('button'))
      || !miniViewerRef.current
    ) return
    const rect = miniViewerRef.current.getBoundingClientRect()
    viewerDragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveViewer(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = viewerDragRef.current
    const viewer = miniViewerRef.current
    if (!drag || drag.pointerId !== event.pointerId || !viewer) return
    const { width, height } = viewer.getBoundingClientRect()
    setViewerPosition({
      left: Math.max(0, Math.min(event.clientX - drag.offsetX, window.innerWidth - width)),
      top: Math.max(0, Math.min(event.clientY - drag.offsetY, window.innerHeight - height)),
    })
  }

  function stopViewerDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (viewerDragRef.current?.pointerId === event.pointerId) viewerDragRef.current = null
  }

  function showNotice(message: string, isError = false) {
    setNoticeIsError(isError)
    setNotice(message)
  }

  function choosePlaylist(id: string) {
    setSelectedId(id)
  }

  function selectTrack(track: Track, play = true, playlistId = selectedId) {
    setPlaybackPlaylistId(playlistId)
    setCurrentTrackId(track.id)
    setProgress(0)
    setIsPlaying(play)
    setViewerOpen(true)
  }

  function moveTrack(index: number, direction: -1 | 1) {
    if (!selectedPlaylist) return
    const destination = index + direction
    if (destination < 0 || destination >= selectedPlaylist.tracks.length) return
    setPlaylists((current) => current.map((playlist) => {
      if (playlist.id !== selectedId) return playlist
      const tracks = [...playlist.tracks]
      ;[tracks[index], tracks[destination]] = [tracks[destination], tracks[index]]
      return { ...playlist, tracks }
    }))
  }

  async function addTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedPlaylist) return
    const value = query.trim()
    if (!value) return

    setIsAdding(true)
    setAddError('')
    try {
      const source = parseTrackSource(value)
      const metadata = await fetchTrackMetadata(source)
      const track: Track = {
        id: `track-${crypto.randomUUID()}`,
        platform: 'youtube',
        platformTrackId: source.id,
        ...metadata,
        duration: 0,
      }

      setPlaylists((current) => current.map((playlist) => (
        playlist.id === selectedId ? { ...playlist, tracks: [...playlist.tracks, track] } : playlist
      )))
      setPlaybackPlaylistId(selectedId)
      setCurrentTrackId(track.id)
      setProgress(0)
      setIsPlaying(false)
      setViewerOpen(true)
      setQuery('')
      showNotice('YouTube 영상 정보를 가져왔어요. 미니 플레이어에서 재생해 보세요.')
    } catch (error) {
      setAddError(error instanceof Error ? error.message : '곡을 추가하지 못했습니다.')
    } finally {
      setIsAdding(false)
    }
  }

  function createPlaylist() {
    const baseName = '새 플레이리스트'
    let name = baseName
    let suffix = 2
    while (playlists.some((playlist) => playlist.name === name)) {
      name = `${baseName} ${suffix}`
      suffix += 1
    }
    const playlist = { id: `playlist-${crypto.randomUUID()}`, name, tracks: [] }
    setPlaylists((current) => [...current, playlist])
    choosePlaylist(playlist.id)
    setPlaybackPlaylistId(playlist.id)
    setCurrentTrackId('')
    setIsPlaying(false)
    setProgress(0)
  }

  function removeTrack(trackId: string) {
    if (!selectedPlaylist) return
    const updatedTracks = selectedPlaylist.tracks.filter((track) => track.id !== trackId)
    setPlaylists((current) => current.map((playlist) => (
      playlist.id === selectedId ? { ...playlist, tracks: updatedTracks } : playlist
    )))
    if (playbackPlaylistId === selectedId && currentTrackId === trackId) {
      setCurrentTrackId(updatedTracks[0]?.id ?? '')
      setProgress(0)
      setIsPlaying(false)
    }
  }

  function skipTrack(direction: -1 | 1) {
    if (!playbackPlaylist) return
    const tracks = playbackPlaylist.tracks
    if (!tracks.length) return
    const currentIndex = tracks.findIndex((track) => track.id === currentTrack?.id)
    const nextIndex = currentIndex < 0
      ? 0
      : (currentIndex + direction + tracks.length) % tracks.length
    selectTrack(tracks[nextIndex], true, playbackPlaylist.id)
  }

  function togglePlay() {
    if (!currentTrack) {
      const firstTrack = selectedPlaylist?.tracks[0]
      if (firstTrack) selectTrack(firstTrack)
      return
    }
    const nextPlaying = !isPlaying
    setIsPlaying(nextPlaying)
    if (nextPlaying) setViewerOpen(true)
  }

  function updateTrack(trackId: string, updates: Partial<Track>) {
    setPlaylists((current) => current.map((playlist) => ({
      ...playlist,
      tracks: playlist.tracks.map((track) => (
        track.id === trackId ? { ...track, ...updates } : track
      )),
    })))
  }

  function handleTrackEnd() {
    skipTrack(1)
  }

  return (
    <div className="app-shell">
      <div className="app-layout">
        <aside className="sidebar">
          <a className="brand" href="#" aria-label="Mixroom 홈">
            <span className="brand-icon"><Music2 size={18} /></span>
            <span>mixroom</span>
          </a>
          {playlists.length > 0 && (
            <div className="sidebar-section">
              <nav className="playlist-nav" aria-label="내 플레이리스트">
                {playlists.map((playlist) => (
                  <button
                    className={`playlist-link ${playlist.id === selectedId ? 'active' : ''}`}
                    key={playlist.id}
                    onClick={() => choosePlaylist(playlist.id)}
                  >
                    <span className="playlist-link-copy">{playlist.name}</span>
                    <span className="playlist-count">{playlist.tracks.length}</span>
                  </button>
                ))}
              </nav>
              <button className="new-playlist" onClick={createPlaylist} aria-label="새 플레이리스트">
                <Plus size={16} />
                <span>새 플레이리스트</span>
              </button>
            </div>
          )}
        </aside>

        <main className={`main-content ${playlists.length === 0 ? 'no-playlists' : ''}`}>
          <header className="topbar">
            <span>{selectedPlaylist?.name ?? 'Mixroom'}</span>
            {playbackPlaylistId !== selectedId && playbackPlaylist && <small>재생 중: {playbackPlaylist.name}</small>}
          </header>

          <div className="content-scroll">
            {selectedPlaylist ? (
              <>
                <section className="playlist-heading">
                  <div>
                    <h1>{selectedPlaylist.name}</h1>
                    <p>{selectedPlaylist.tracks.length}곡</p>
                  </div>
                </section>

                <section className="add-section" aria-label="YouTube 영상 추가">
                  <form className="add-track-form" onSubmit={addTrack}>
                    <Youtube size={17} aria-hidden="true" />
                    <input
                      aria-label="YouTube 영상 링크"
                      placeholder="YouTube 영상 링크 붙여넣기"
                      value={query}
                      onChange={(event) => {
                        setQuery(event.target.value)
                        setAddError('')
                      }}
                    />
                    <button className="add-button" type="submit" disabled={isAdding || !query.trim()} aria-label="곡 추가">
                      {isAdding ? '확인 중' : <Plus size={18} />}
                    </button>
                  </form>
                  {addError && <p className="add-error" role="alert">{addError}</p>}
                </section>

                <section className="tracks-section" aria-label="플레이리스트 곡">
                  {selectedPlaylist.tracks.length ? (
                    <div className="track-list">
                      {selectedPlaylist.tracks.map((track, index) => {
                        const active = track.id === currentTrack?.id
                        return (
                          <div
                            className={`track-row ${active ? 'is-current' : ''}`}
                            key={track.id}
                          >
                            <button
                              className="track-select"
                              aria-label={`${active && isPlaying ? '일시정지' : '재생'}: ${track.title}`}
                              aria-pressed={active}
                              onClick={() => {
                                if (active) togglePlay()
                                else selectTrack(track)
                              }}
                            >
                              <span className="track-index">{String(index + 1).padStart(2, '0')}</span>
                              <img src={track.thumbnailUrl} alt="" className="track-art" />
                              <span className="track-copy">
                                <strong>{track.title}</strong>
                                <small>{track.artist}</small>
                              </span>
                            </button>
                            <span className="track-duration">{trackDuration(track.duration)}</span>
                            <span className="row-controls">
                              <button className="row-icon" aria-label="위로 이동" onClick={() => moveTrack(index, -1)} disabled={index === 0}><ArrowUp size={14} /></button>
                              <button className="row-icon" aria-label="아래로 이동" onClick={() => moveTrack(index, 1)} disabled={index === selectedPlaylist.tracks.length - 1}><ArrowDown size={14} /></button>
                              <button className="row-icon delete-icon" aria-label="곡 삭제" onClick={() => removeTrack(track.id)}><Trash2 size={14} /></button>
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <Music2 size={20} aria-hidden="true" />
                      <p>아직 곡이 없어요</p>
                    </div>
                  )}
                </section>
              </>
            ) : (
              <section className="empty-library">
                <Music2 size={24} aria-hidden="true" />
                <h1>플레이리스트가 없어요</h1>
                <p>새 플레이리스트를 만들어 시작해 보세요.</p>
                <button className="create-playlist-primary" onClick={createPlaylist}>
                  <Plus size={17} />
                  플레이리스트 만들기
                </button>
              </section>
            )}
          </div>
        </main>
      </div>

      {selectedPlaylist && <footer className="player-bar">
        <div className="now-playing">
          {currentTrack ? (
            <>
              <img src={currentTrack.thumbnailUrl} alt="" className="now-art" />
              <div className="now-copy"><strong>{currentTrack.title}</strong><span>{currentTrack.artist}</span></div>
            </>
          ) : (
            <><div className="now-art placeholder-art"><Music2 size={18} /></div><div className="now-copy"><strong>재생할 곡을 선택하세요</strong><span>플레이리스트가 비어 있어요</span></div></>
          )}
        </div>

        <div className="player-center">
          <div className="player-controls">
            <button className="player-icon" aria-label="이전 곡" onClick={() => skipTrack(-1)} disabled={!currentTrack}><SkipBack size={17} /></button>
            <button
              className="play-toggle"
              aria-label={isPlaying ? '일시정지' : '재생'}
              onClick={togglePlay}
              disabled={!currentTrack && selectedPlaylist.tracks.length === 0}
            >
              {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <button className="player-icon" aria-label="다음 곡" onClick={() => skipTrack(1)} disabled={!currentTrack}><SkipForward size={17} /></button>
          </div>
          <div className="progress-row">
            <span>{formatTime(progress)}</span>
            <input
              aria-label="재생 위치"
              type="range"
              min="0"
              max={currentTrack?.duration ?? 100}
              value={Math.min(progress, currentTrack?.duration ?? 100)}
              disabled={!currentTrack || currentTrack.duration <= 0}
              onChange={(event) => {
                if (!currentTrack) return
                const position = Number(event.target.value)
                setProgress(position)
                youtubePlayerRef.current?.seekTo(position)
              }}
            />
            <span>{trackDuration(currentTrack?.duration ?? 0)}</span>
          </div>
        </div>

        <div className="player-right">
          <Volume2 size={15} aria-hidden="true" />
          <input
            aria-label="볼륨"
            className="volume-range"
            type="range"
            min="0"
            max="100"
            value={volume}
            disabled={!currentTrack}
            onChange={(event) => setVolume(Number(event.target.value))}
          />
          <button
            className={`viewer-toggle ${viewerOpen ? 'viewer-active' : ''}`}
            onClick={() => setViewerOpen((value) => !value)}
            aria-label={viewerOpen ? '미니 플레이어 숨기기' : '미니 플레이어 표시'}
            disabled={!currentTrack}
          >
            <Youtube size={16} />
          </button>
        </div>
      </footer>}

      {currentTrack && viewerOpen && (
        <div
          ref={miniViewerRef}
          className="mini-viewer"
          style={viewerPosition ? {
            left: viewerPosition.left,
            top: viewerPosition.top,
            right: 'auto',
            bottom: 'auto',
          } : undefined}
        >
          <div
            className="mini-viewer-top"
            title="드래그하여 미니 플레이어 이동"
            onPointerDown={startViewerDrag}
            onPointerMove={moveViewer}
            onPointerUp={stopViewerDrag}
            onPointerCancel={stopViewerDrag}
          >
            <span>
              <GripVertical size={12} className="viewer-grip" aria-hidden="true" />
              <span>미니 플레이어</span>
            </span>
            <button
              aria-label="미니 플레이어 숨기기"
              onClick={() => setViewerOpen(false)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="mini-viewer-content">
            <YouTubePlayer
              key={currentTrack.id}
              ref={youtubePlayerRef}
              videoId={currentTrack.platformTrackId}
              title={currentTrack.title}
              active
              isPlaying={isPlaying}
              volume={volume}
              onPlayingChange={setIsPlaying}
              onProgress={(seconds) => setProgress(Math.floor(seconds))}
              onDuration={(seconds) => {
                const duration = Math.floor(seconds)
                if (duration > 0 && currentTrack.duration !== duration) {
                  updateTrack(currentTrack.id, { duration })
                }
              }}
              onEnded={handleTrackEnd}
              onError={(message) => {
                setIsPlaying(false)
                showNotice(message, true)
              }}
            />
          </div>
        </div>
      )}
      {notice && (
        <div className={`toast ${noticeIsError ? 'toast-error' : ''}`}>
          {noticeIsError ? <X size={15} /> : <Check size={15} />}
          {notice}
        </div>
      )}
    </div>
  )
}
