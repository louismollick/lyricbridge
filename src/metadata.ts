import { access, readFile } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import path from 'node:path'
import { parseFile } from 'music-metadata'
import { getAdjacentFilePath } from './file-rules.js'
import type { TrackMetadata } from './types.js'

interface YtDlpSidecar {
  track?: unknown
  title?: unknown
  artist?: unknown
  album_artist?: unknown
  creator?: unknown
  uploader?: unknown
  channel?: unknown
  album?: unknown
  duration?: unknown
  webpage_url?: unknown
  original_url?: unknown
  url?: unknown
}

function pickString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim()
    }
  }

  return null
}

function pickNumber(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return value
    }

    if (typeof value === 'string') {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed
      }
    }
  }

  return null
}

function parseFilenameFallback(audioPath: string) {
  const basename = path.parse(audioPath).name.trim()
  const separatorIndex = basename.indexOf(' - ')

  if (separatorIndex > 0) {
    const artist = basename.slice(0, separatorIndex).trim()
    const title = basename.slice(separatorIndex + 3).trim()
    if (artist && title) {
      return {
        title,
        artist,
        album: '',
      }
    }
  }

  return {
    title: basename || '_Untitled',
    artist: '',
    album: '',
  }
}

async function readSidecarMetadata(audioPath: string) {
  const infoPath = getAdjacentFilePath(audioPath, '.info.json')

  try {
    await access(infoPath, fsConstants.R_OK)
    const raw = await readFile(infoPath, 'utf8')
    const parsed = JSON.parse(raw) as YtDlpSidecar

    return {
      title: pickString(parsed.track, parsed.title),
      artist: pickString(
        parsed.artist,
        parsed.album_artist,
        parsed.creator,
        parsed.uploader,
        parsed.channel,
      ),
      album: pickString(parsed.album),
      durationSec: pickNumber(parsed.duration),
      sourceUrl: pickString(parsed.webpage_url, parsed.original_url, parsed.url),
    }
  } catch {
    return {
      title: null,
      artist: null,
      album: null,
      durationSec: null,
      sourceUrl: null,
    }
  }
}

async function readAudioTagMetadata(audioPath: string) {
  try {
    const parsed = await parseFile(audioPath)

    return {
      title: pickString(parsed.common.title),
      artist: pickString(parsed.common.artist, parsed.common.albumartist),
      album: pickString(parsed.common.album),
      durationSec: pickNumber(parsed.format.duration),
    }
  } catch {
    return {
      title: null,
      artist: null,
      album: null,
      durationSec: null,
    }
  }
}

export async function extractTrackMetadata(audioPath: string): Promise<TrackMetadata> {
  const sidecar = await readSidecarMetadata(audioPath)
  const tags = await readAudioTagMetadata(audioPath)
  const fallback = parseFilenameFallback(audioPath)

  return {
    title: sidecar.title ?? tags.title ?? fallback.title,
    artist: sidecar.artist ?? tags.artist ?? fallback.artist,
    album: sidecar.album ?? tags.album ?? fallback.album,
    durationSec: sidecar.durationSec ?? tags.durationSec ?? null,
    sourceUrl: sidecar.sourceUrl ?? null,
  }
}
