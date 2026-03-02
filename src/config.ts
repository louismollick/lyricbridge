import os from 'node:os'
import path from 'node:path'
import { config as loadDotEnv } from 'dotenv'
import type { LyricBridgeConfig } from './types.js'

const DEFAULT_SUPPORTED_EXTENSIONS = [
  '.mp3',
  '.m4a',
  '.flac',
  '.aac',
  '.ogg',
  '.opus',
  '.wav',
  '.alac',
]

const DEFAULT_STABILITY_THRESHOLD_MS = 30000
const DEFAULT_POLL_INTERVAL_MS = 500
const DEFAULT_MAX_RETRIES = 5
const DEFAULT_BASE_RETRY_DELAY_MS = 5000
const DEFAULT_AUTO_ACCEPT_MATCH_SCORE = 0.55
const DEFAULT_LYRICS_FETCH_ENABLED = true

function expandHome(value: string) {
  if (value === '~') return os.homedir()
  if (value.startsWith('~/')) {
    return path.join(os.homedir(), value.slice(2))
  }

  return value
}

function requireEnv(name: string) {
  const value = process.env[name]
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`)
  }

  return value.trim()
}

export function loadConfig(): LyricBridgeConfig {
  loadDotEnv()

  const inboxPath = path.resolve(expandHome(requireEnv('INBOX_PATH')))
  const rcloneRemote = requireEnv('RCLONE_REMOTE')
  const remoteMusicRoot = requireEnv('REMOTE_MUSIC_ROOT')
  const lyricsApiBaseUrl = requireEnv('LYRICS_API_BASE_URL')
  const spotifyClientId = requireEnv('SPOTIFY_CLIENT_ID')
  const spotifyClientSecret = requireEnv('SPOTIFY_CLIENT_SECRET')

  return {
    inboxPath,
    rcloneRemote,
    remoteMusicRoot,
    lyricsApiBaseUrl,
    lyricsFetchEnabled: DEFAULT_LYRICS_FETCH_ENABLED,
    spotifyClientId,
    spotifyClientSecret,
    supportedExtensions: DEFAULT_SUPPORTED_EXTENSIONS,
    stabilityThresholdMs: DEFAULT_STABILITY_THRESHOLD_MS,
    pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
    maxRetries: DEFAULT_MAX_RETRIES,
    baseRetryDelayMs: DEFAULT_BASE_RETRY_DELAY_MS,
    autoAcceptMatchScore: DEFAULT_AUTO_ACCEPT_MATCH_SCORE,
  }
}
