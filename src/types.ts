export interface LyricBridgeConfig {
  inboxPath: string
  rcloneRemote: string
  remoteMusicRoot: string
  lyricsApiBaseUrl: string
  lyricsFetchEnabled: boolean
  spotifyClientId: string
  spotifyClientSecret: string
  supportedExtensions: string[]
  stabilityThresholdMs: number
  pollIntervalMs: number
  maxRetries: number
  baseRetryDelayMs: number
  autoAcceptMatchScore: number
}

export interface TrackMetadata {
  title: string
  artist: string
  album: string
  durationSec: number | null
  sourceUrl: string | null
}

export interface SpotifyMatchInput {
  title: string
  artist: string
  durationSec: number | null
}

export interface SpotifyMatchCandidate {
  trackId: string
  name: string
  artists: string[]
  durationMs: number
  album: string
}

export interface SpotifyMatchResult {
  spotifyTrackId: string | null
  bestScore: number
  candidateCount: number
}

export type JobResult =
  | 'completed_with_lyrics'
  | 'completed_without_lyrics'
  | 'failed_retryable'
  | 'failed_terminal'
