import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

interface YouTubePlayer {
  destroy(): void
  getCurrentTime(): number
  getDuration(): number
  pauseVideo(): void
  playVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  setVolume(volume: number): void
}

interface YouTubePlayerEvent {
  data: number
  target: YouTubePlayer
}

interface YouTubeApi {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string
      playerVars: { controls: 1; playsinline: 1; rel: 0; origin: string }
      events: {
        onReady: (event: YouTubePlayerEvent) => void
        onStateChange: (event: YouTubePlayerEvent) => void
        onError: (event: YouTubePlayerEvent) => void
      }
    },
  ) => YouTubePlayer
  PlayerState: { ENDED: number; PLAYING: number }
}

declare global {
  interface Window {
    YT?: YouTubeApi
    onYouTubeIframeAPIReady?: () => void
  }
}

export interface YouTubePlayerHandle {
  pauseVideo(): void
  playVideo(): void
  seekTo(seconds: number): void
}

interface YouTubePlayerProps {
  videoId: string
  title: string
  active: boolean
  isPlaying: boolean
  volume: number
  onPlayingChange: (isPlaying: boolean) => void
  onProgress: (seconds: number) => void
  onDuration: (seconds: number) => void
  onEnded: () => void
  onError: (message: string) => void
}

let youtubeApiPromise: Promise<YouTubeApi> | undefined

function loadYouTubeApi() {
  if (window.YT) return Promise.resolve(window.YT)
  if (!youtubeApiPromise) {
    youtubeApiPromise = new Promise<YouTubeApi>((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => {
        if (window.YT) resolve(window.YT)
        else reject(new Error('YouTube 플레이어 API를 불러오지 못했습니다.'))
      }

      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = () => {
        youtubeApiPromise = undefined
        reject(new Error('YouTube 플레이어 API에 연결할 수 없습니다.'))
      }
      document.head.appendChild(script)
    })
  }
  return youtubeApiPromise
}

function playbackErrorMessage(code: number) {
  if (code === 2) return 'YouTube 영상 주소가 올바르지 않습니다.'
  if (code === 5) return '이 브라우저에서 YouTube 영상을 재생할 수 없습니다.'
  if (code === 100) return '영상이 삭제되었거나 비공개 상태입니다.'
  if (code === 101 || code === 150) return '영상 소유자가 외부 사이트 재생을 허용하지 않았습니다.'
  if (code === 153) return '브라우저가 재생 정보를 제공하지 않아 YouTube에서 재생을 거부했습니다.'
  return `YouTube 재생에 실패했습니다. (오류 ${code})`
}

const YouTubePlayerView = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(function YouTubePlayerView({
  videoId,
  title,
  active,
  isPlaying,
  volume,
  onPlayingChange,
  onProgress,
  onDuration,
  onEnded,
  onError,
}, ref) {
  const mountRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YouTubePlayer | null>(null)
  const playerReadyRef = useRef(false)
  const playbackTimeoutRef = useRef<number | null>(null)
  const callbacksRef = useRef({ onPlayingChange, onProgress, onDuration, onEnded, onError })
  const activeRef = useRef(active)
  const isPlayingRef = useRef(isPlaying)
  const volumeRef = useRef(volume)
  callbacksRef.current = { onPlayingChange, onProgress, onDuration, onEnded, onError }
  activeRef.current = active
  isPlayingRef.current = isPlaying
  volumeRef.current = volume

  function clearPlaybackTimeout() {
    if (playbackTimeoutRef.current === null) return
    window.clearTimeout(playbackTimeoutRef.current)
    playbackTimeoutRef.current = null
  }

  function waitForPlayback() {
    clearPlaybackTimeout()
    playbackTimeoutRef.current = window.setTimeout(() => {
      playbackTimeoutRef.current = null
      if (!activeRef.current || !isPlayingRef.current) return
      callbacksRef.current.onPlayingChange(false)
      callbacksRef.current.onError(
        'YouTube 영상이 재생을 시작하지 못했습니다. 영상 공개 범위, 외부 재생 허용 여부 또는 브라우저 제한을 확인해 주세요.',
      )
    }, 12000)
  }

  useImperativeHandle(
    ref,
    () => ({
      pauseVideo: () => {
        if (playerReadyRef.current) playerRef.current?.pauseVideo()
      },
      playVideo: () => {
        if (playerReadyRef.current) playerRef.current?.playVideo()
      },
      seekTo: (seconds) => {
        if (playerReadyRef.current) playerRef.current?.seekTo(seconds, true)
      },
    }),
  )

  useEffect(() => {
    if (!active || !videoId) {
      if (playerReadyRef.current) playerRef.current?.pauseVideo()
      return
    }

    let disposed = false
    let createdPlayer: YouTubePlayer | null = null
    playerReadyRef.current = false
    if (isPlayingRef.current) waitForPlayback()

    loadYouTubeApi()
      .then((api) => {
        const mount = mountRef.current
        if (disposed || !mount) return

        createdPlayer = new api.Player(mount, {
          videoId,
          playerVars: { controls: 1, playsinline: 1, rel: 0, origin: window.location.origin },
          events: {
            onReady: (event) => {
              if (disposed) return
              playerReadyRef.current = true
              event.target.setVolume(volumeRef.current)
              const duration = event.target.getDuration()
              if (duration > 0) callbacksRef.current.onDuration(duration)
              if (activeRef.current && isPlayingRef.current) {
                event.target.playVideo()
                waitForPlayback()
              }
            },
            onStateChange: (event) => {
              if (disposed || !activeRef.current) return
              if (event.data === api.PlayerState.PLAYING) {
                clearPlaybackTimeout()
                callbacksRef.current.onPlayingChange(true)
                const duration = event.target.getDuration()
                if (duration > 0) callbacksRef.current.onDuration(duration)
              } else if (event.data === api.PlayerState.ENDED) {
                clearPlaybackTimeout()
                callbacksRef.current.onEnded()
              } else if (event.data === 2) {
                clearPlaybackTimeout()
                callbacksRef.current.onPlayingChange(false)
              }
            },
            onError: (event) => {
              if (disposed || !activeRef.current) return
              clearPlaybackTimeout()
              callbacksRef.current.onPlayingChange(false)
              callbacksRef.current.onError(playbackErrorMessage(event.data))
            },
          },
        })
        playerRef.current = createdPlayer
      })
      .catch((error: unknown) => {
        if (!disposed) {
          clearPlaybackTimeout()
          callbacksRef.current.onError(
            error instanceof Error ? error.message : 'YouTube 플레이어를 불러오지 못했습니다.',
          )
        }
      })

    return () => {
      disposed = true
      clearPlaybackTimeout()
      playerReadyRef.current = false
      createdPlayer?.destroy()
      if (playerRef.current === createdPlayer) playerRef.current = null
    }
  }, [videoId, active])

  useEffect(() => {
    if (!playerRef.current || !playerReadyRef.current) return
    if (isPlaying) {
      playerRef.current.playVideo()
      waitForPlayback()
    } else {
      clearPlaybackTimeout()
      playerRef.current.pauseVideo()
    }
  }, [isPlaying])

  useEffect(() => {
    if (playerReadyRef.current) playerRef.current?.setVolume(volume)
  }, [volume])

  useEffect(() => {
    if (!isPlaying) return
    const timer = window.setInterval(() => {
      const player = playerRef.current
      if (!player || !playerReadyRef.current) return
      const duration = player.getDuration()
      if (duration > 0) callbacksRef.current.onDuration(duration)
      callbacksRef.current.onProgress(player.getCurrentTime())
    }, 500)
    return () => window.clearInterval(timer)
  }, [isPlaying])

  return (
    <div className="youtube-player-frame" title={title}>
      <div ref={mountRef} className="youtube-player-mount" />
    </div>
  )
})

export default YouTubePlayerView
