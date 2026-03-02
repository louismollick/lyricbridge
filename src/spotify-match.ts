import { SpotifyApi } from '@spotify/web-api-ts-sdk'
import type {
  SpotifyMatchCandidate,
  SpotifyMatchInput,
  SpotifyMatchResult,
} from './types.js'

const NORMALIZE_PATTERN = /[^\p{L}\p{N}]+/gu

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .replace(NORMALIZE_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(value: string) {
  return normalizeText(value)
    .split(' ')
    .map((item) => item.trim())
    .filter(Boolean)
}

function jaccardSimilarity(left: string, right: string) {
  const leftSet = new Set(tokenize(left))
  const rightSet = new Set(tokenize(right))
  if (leftSet.size === 0 || rightSet.size === 0) return 0

  let overlap = 0
  for (const token of leftSet) {
    if (rightSet.has(token)) overlap += 1
  }

  return overlap / (leftSet.size + rightSet.size - overlap)
}

function durationScore(sourceDurationSec: number | null, trackDurationMs: number) {
  if (!sourceDurationSec || trackDurationMs <= 0) return 0.5

  const diff = Math.abs(sourceDurationSec * 1000 - trackDurationMs)
  const maxDiff = 15000
  return Math.max(0, 1 - diff / maxDiff)
}

export function calculateCandidateScore(
  source: SpotifyMatchInput,
  candidate: Omit<SpotifyMatchCandidate, 'trackId'>,
) {
  const title = jaccardSimilarity(source.title, candidate.name)
  const artist = jaccardSimilarity(source.artist, candidate.artists.join(' '))
  const duration = durationScore(source.durationSec ?? null, candidate.durationMs)

  return Number((title * 0.55 + artist * 0.35 + duration * 0.1).toFixed(4))
}

export class SpotifyMatcher {
  private readonly client: SpotifyApi

  constructor(clientId: string, clientSecret: string) {
    this.client = SpotifyApi.withClientCredentials(clientId, clientSecret)
  }

  async matchTrack(
    source: SpotifyMatchInput,
    minimumScore: number,
  ): Promise<SpotifyMatchResult> {
    const query = [source.title, source.artist].filter(Boolean).join(' ').trim()
    if (!query) {
      return {
        spotifyTrackId: null,
        bestScore: 0,
        candidateCount: 0,
      }
    }

    const searchResult = await this.client.search(query, ['track'], undefined, 10)
    const candidates = searchResult.tracks.items
      .map((track) => {
        const raw = {
          name: track.name,
          artists: track.artists.map((artist) => artist.name),
          durationMs: track.duration_ms,
          album: track.album.name,
        }

        return {
          trackId: track.id,
          score: calculateCandidateScore(source, raw),
        }
      })
      .sort((left, right) => right.score - left.score)

    const best = candidates[0]

    return {
      spotifyTrackId: best && best.score >= minimumScore ? best.trackId : null,
      bestScore: best?.score ?? 0,
      candidateCount: candidates.length,
    }
  }
}
