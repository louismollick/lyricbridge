import { describe, expect, it } from 'vitest'
import {
  buildRemoteRelativePath,
  isSupportedAudioPath,
  sanitizePathSegment,
} from '../src/file-rules.ts'
import { calculateCandidateScore } from '../src/spotify-match.ts'

describe('file rules', () => {
  it('sanitizes remote path segments without transliterating unicode', () => {
    expect(sanitizePathSegment('  YOASOBI / Idol: Live  ', '_')).toBe(
      'YOASOBI _ Idol_ Live',
    )
    expect(sanitizePathSegment('アイドル', '_')).toBe('アイドル')
  })

  it('builds deterministic remote paths with metadata fallbacks', () => {
    const remotePath = buildRemoteRelativePath(
      'louismollick-server/music',
      {
        title: 'アイドル',
        artist: 'YOASOBI',
        album: '',
        durationSec: null,
        sourceUrl: null,
      },
      '/tmp/アイドル.flac',
    )

    expect(remotePath).toBe('louismollick-server/music/YOASOBI/_Singles/アイドル.flac')
  })

  it('filters supported audio files and rejects temp artifacts', () => {
    const supported = ['.flac', '.mp3']

    expect(isSupportedAudioPath('/tmp/song.FLAC', supported)).toBe(true)
    expect(isSupportedAudioPath('/tmp/song.part', supported)).toBe(false)
    expect(isSupportedAudioPath('/tmp/.hidden.mp3', supported)).toBe(false)
  })
})

describe('spotify score', () => {
  it('prefers close title, artist, and duration matches', () => {
    const best = calculateCandidateScore(
      {
        title: 'Idol',
        artist: 'YOASOBI',
        durationSec: 214,
      },
      {
        name: 'Idol',
        artists: ['YOASOBI'],
        durationMs: 214000,
        album: 'Idol',
      },
    )

    const weak = calculateCandidateScore(
      {
        title: 'Idol',
        artist: 'YOASOBI',
        durationSec: 214,
      },
      {
        name: 'Completely Different Song',
        artists: ['Another Artist'],
        durationMs: 100000,
        album: 'Elsewhere',
      },
    )

    expect(best).toBeGreaterThanOrEqual(0.9)
    expect(weak).toBeLessThan(best)
  })
})
