import path from 'node:path'
import type { TrackMetadata } from './types.js'

const TEMP_EXTENSIONS = new Set(['.part', '.temp', '.download'])

export function isTemporaryArtifact(filePath: string) {
  const parsed = path.parse(filePath)
  const basename = parsed.base.toLowerCase()

  return (
    basename.startsWith('.') ||
    TEMP_EXTENSIONS.has(parsed.ext.toLowerCase()) ||
    basename.endsWith('.partial')
  )
}

export function isSupportedAudioPath(
  filePath: string,
  supportedExtensions: string[],
) {
  const extension = path.extname(filePath).toLowerCase()
  return supportedExtensions.includes(extension) && !isTemporaryArtifact(filePath)
}

export function getAdjacentFilePath(filePath: string, extension: string) {
  const parsed = path.parse(filePath)
  return path.join(parsed.dir, `${parsed.name}${extension}`)
}

export function sanitizePathSegment(value: string, fallback: string) {
  const sanitized = value
    .trim()
    .replace(/[/:]/g, '_')
    .replace(/\s+/g, ' ')

  return sanitized || fallback
}

export function buildRemoteRelativePath(
  remoteMusicRoot: string,
  metadata: TrackMetadata,
  audioPath: string,
  extensionOverride?: string,
) {
  const parsed = path.parse(audioPath)
  const artist = sanitizePathSegment(metadata.artist, '_Unknown Artist')
  const album = sanitizePathSegment(metadata.album, '_Singles')
  const basename = sanitizePathSegment(parsed.name, '_Untitled')
  const extension = extensionOverride ?? parsed.ext

  return path.posix.join(remoteMusicRoot, artist, album, `${basename}${extension}`)
}

export function toRcloneTarget(remoteName: string, remoteRelativePath: string) {
  const normalizedPath = remoteRelativePath.replace(/^\/+/, '')
  return `${remoteName}:${normalizedPath}`
}
