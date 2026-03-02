import { createHash } from 'node:crypto'
import { access, mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import path from 'node:path'
import chokidar, { type FSWatcher } from 'chokidar'
import {
  buildRemoteRelativePath,
  getAdjacentFilePath,
  isSupportedAudioPath,
  toRcloneTarget,
} from './file-rules.js'
import { createLogger } from './logger.js'
import { fetchLyricsLrc } from './lyrics.js'
import { extractTrackMetadata } from './metadata.js'
import { copyToRemote, ensureRemoteDirectory, inspectRemoteFile } from './rclone.js'
import { SpotifyMatcher } from './spotify-match.js'
import type { JobResult, LyricBridgeConfig } from './types.js'

class RetryableJobError extends Error {
  readonly kind = 'retryable'

  constructor(
    readonly step: string,
    message: string,
  ) {
    super(message)
  }
}

class TerminalJobError extends Error {
  readonly kind = 'terminal'

  constructor(
    readonly step: string,
    message: string,
  ) {
    super(message)
  }
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

export class LyricBridgeDaemon {
  private readonly logger = createLogger()
  private readonly spotifyMatcher: SpotifyMatcher
  private watcher: FSWatcher | null = null
  private readonly queue: string[] = []
  private readonly queued = new Set<string>()
  private readonly attempts = new Map<string, number>()
  private readonly retryTimers = new Map<string, NodeJS.Timeout>()
  private isProcessing = false
  private activePath: string | null = null
  private isShuttingDown = false
  private stopPromise: Promise<void> | null = null
  private resolveStopped: (() => void) | null = null

  constructor(private readonly config: LyricBridgeConfig) {
    this.spotifyMatcher = new SpotifyMatcher(
      config.spotifyClientId,
      config.spotifyClientSecret,
    )
  }

  async start() {
    await mkdir(this.config.inboxPath, { recursive: true })
    this.stopPromise = new Promise<void>((resolve) => {
      this.resolveStopped = resolve
    })

    this.watcher = chokidar.watch(this.config.inboxPath, {
      persistent: true,
      ignoreInitial: false,
      depth: 0,
      atomic: true,
      awaitWriteFinish: {
        stabilityThreshold: this.config.stabilityThresholdMs,
        pollInterval: this.config.pollIntervalMs,
      },
    })

    this.watcher.on('add', (filePath) => {
      void this.onCandidate(filePath)
    })
    this.watcher.on('change', (filePath) => {
      void this.onCandidate(filePath)
    })
    this.watcher.on('error', (error) => {
      this.logger.error('watcher_error', errorMessage(error))
    })

    process.once('SIGINT', () => {
      void this.stop('SIGINT')
    })
    process.once('SIGTERM', () => {
      void this.stop('SIGTERM')
    })

    await new Promise<void>((resolve, reject) => {
      if (!this.watcher) {
        reject(new Error('Watcher failed to initialize'))
        return
      }

      const onReady = () => {
        resolve()
      }

      const onError = (error: unknown) => {
        reject(error)
      }

      this.watcher.once('ready', onReady)
      this.watcher.once('error', onError)
    })

    this.logger.info('watching', `Watching ${this.config.inboxPath}`)
    return this.stopPromise
  }

  async stop(signal: string) {
    if (this.isShuttingDown) {
      return this.stopPromise ?? Promise.resolve()
    }

    this.isShuttingDown = true
    this.logger.info('shutdown', `Received ${signal}, finishing active work`)

    for (const timer of this.retryTimers.values()) {
      clearTimeout(timer)
    }
    this.retryTimers.clear()

    if (this.watcher) {
      await this.watcher.close()
      this.watcher = null
    }

    if (!this.isProcessing) {
      this.finishShutdown()
    }

    return this.stopPromise ?? Promise.resolve()
  }

  private finishShutdown() {
    if (!this.resolveStopped) return

    this.logger.info('shutdown', 'Stopped cleanly')
    const resolve = this.resolveStopped
    this.resolveStopped = null
    resolve()
  }

  private async onCandidate(filePath: string) {
    if (this.isShuttingDown) return
    if (!isSupportedAudioPath(filePath, this.config.supportedExtensions)) return
    try {
      await access(filePath, fsConstants.R_OK)
    } catch {
      return
    }
    this.enqueue(filePath)
  }

  private enqueue(filePath: string) {
    if (this.queued.has(filePath) || this.activePath === filePath || this.isShuttingDown) {
      return
    }

    this.queue.push(filePath)
    this.queued.add(filePath)
    this.logger.info('queued', `Queued ${path.basename(filePath)}`)
    void this.processNext()
  }

  private scheduleRetry(filePath: string, attempt: number, reason: string) {
    if (this.isShuttingDown) {
      this.logger.warn('retry_skipped', `Skipping retry during shutdown: ${reason}`)
      return
    }

    const delayMs = this.config.baseRetryDelayMs * 2 ** (attempt - 1)
    this.logger.warn(
      'retry_scheduled',
      `Retrying ${path.basename(filePath)} in ${delayMs}ms (${reason})`,
    )

    const timer = setTimeout(() => {
      this.retryTimers.delete(filePath)
      this.enqueue(filePath)
    }, delayMs)

    this.retryTimers.set(filePath, timer)
  }

  private async processNext() {
    if (this.isProcessing) return

    const nextPath = this.queue.shift()
    if (!nextPath) {
      if (this.isShuttingDown) {
        this.finishShutdown()
      }
      return
    }

    this.isProcessing = true
    this.activePath = nextPath
    this.queued.delete(nextPath)

    const attempt = (this.attempts.get(nextPath) ?? 0) + 1
    this.attempts.set(nextPath, attempt)
    const jobId = this.createJobId(nextPath)
    const logger = createLogger(jobId)

    logger.info(
      'processing',
      `Processing ${path.basename(nextPath)} (attempt ${attempt}/${this.config.maxRetries})`,
    )

    try {
      const result = await this.processTrack(nextPath, logger)
      this.attempts.delete(nextPath)
      logger.info('completed', result)
    } catch (error) {
      if (error instanceof RetryableJobError) {
        if (attempt >= this.config.maxRetries) {
          this.attempts.delete(nextPath)
          logger.error(
            'failed_terminal',
            `Max retries reached at ${error.step}: ${error.message}`,
          )
        } else {
          logger.warn('failed_retryable', `${error.step} ${error.message}`)
          this.scheduleRetry(nextPath, attempt, error.message)
        }
      } else if (error instanceof TerminalJobError) {
        this.attempts.delete(nextPath)
        logger.error('failed_terminal', `${error.step} ${error.message}`)
      } else {
        this.attempts.delete(nextPath)
        logger.error('failed_terminal', `unexpected ${errorMessage(error)}`)
      }
    } finally {
      this.isProcessing = false
      this.activePath = null

      if (this.queue.length > 0) {
        void this.processNext()
      } else if (this.isShuttingDown) {
        this.finishShutdown()
      }
    }
  }

  private async processTrack(
    filePath: string,
    logger: ReturnType<typeof createLogger>,
  ): Promise<JobResult> {
    if (!isSupportedAudioPath(filePath, this.config.supportedExtensions)) {
      throw new TerminalJobError('validation', 'Unsupported file extension')
    }

    try {
      await access(filePath, fsConstants.R_OK)
    } catch {
      throw new TerminalJobError('validation', 'Unreadable audio file')
    }

    const audioStats = await stat(filePath)
    if (!audioStats.isFile() || audioStats.size <= 0) {
      throw new TerminalJobError('validation', 'Audio file is empty or invalid')
    }

    const metadata = await extractTrackMetadata(filePath)
    const lrcPath = getAdjacentFilePath(filePath, '.lrc')

    let hasLyrics = false
    try {
      const lrcStats = await stat(lrcPath)
      hasLyrics = lrcStats.isFile() && lrcStats.size > 0
      if (!hasLyrics && lrcStats.isFile()) {
        logger.warn('lyrics_skipped', 'Adjacent .lrc exists but is empty, skipping lyric upload')
      }
    } catch {
      hasLyrics = false
    }

    if (!hasLyrics && this.config.lyricsFetchEnabled) {
      const match = await this.tryMatchLyrics(metadata, logger)
      if (match) {
        const lyrics = await this.tryFetchLyrics(match, logger)
        if (lyrics) {
          await writeFile(lrcPath, lyrics, 'utf8')
          hasLyrics = true
          logger.info('lyrics_written', `Wrote ${path.basename(lrcPath)}`)
        }
      }
    }

    const remoteAudioPath = buildRemoteRelativePath(
      this.config.remoteMusicRoot,
      metadata,
      filePath,
    )
    const remoteAudioTarget = toRcloneTarget(this.config.rcloneRemote, remoteAudioPath)

    if (hasLyrics) {
      const remoteLyricsPath = buildRemoteRelativePath(
        this.config.remoteMusicRoot,
        metadata,
        filePath,
        '.lrc',
      )
      const remoteLyricsTarget = toRcloneTarget(this.config.rcloneRemote, remoteLyricsPath)
      await this.ensureRemoteFile(
        lrcPath,
        remoteLyricsTarget,
        'uploading_lyrics',
        logger,
      )
    }

    await this.ensureRemoteFile(filePath, remoteAudioTarget, 'uploading_audio', logger)
    await this.deleteLocalFiles(filePath, hasLyrics ? lrcPath : null, logger)

    return hasLyrics ? 'completed_with_lyrics' : 'completed_without_lyrics'
  }

  private async tryMatchLyrics(
    metadata: Awaited<ReturnType<typeof extractTrackMetadata>>,
    logger: ReturnType<typeof createLogger>,
  ) {
    try {
      const result = await this.spotifyMatcher.matchTrack(
        {
          title: metadata.title,
          artist: metadata.artist,
          durationSec: metadata.durationSec,
        },
        this.config.autoAcceptMatchScore,
      )

      logger.info(
        'spotify_match',
        `Best score ${result.bestScore.toFixed(4)} across ${result.candidateCount} candidates`,
      )

      return result.spotifyTrackId
    } catch (error) {
      logger.warn('spotify_match', `Skipping lyrics lookup: ${errorMessage(error)}`)
      return null
    }
  }

  private async tryFetchLyrics(
    spotifyTrackId: string,
    logger: ReturnType<typeof createLogger>,
  ) {
    try {
      const lyrics = await fetchLyricsLrc(spotifyTrackId, this.config.lyricsApiBaseUrl)
      if (!lyrics) {
        logger.warn('lyrics_fetch', 'Lyrics API returned no synced lyrics')
        return null
      }

      return lyrics
    } catch (error) {
      logger.warn('lyrics_fetch', `Skipping lyrics fetch: ${errorMessage(error)}`)
      return null
    }
  }

  private async ensureRemoteFile(
    localPath: string,
    remoteTarget: string,
    step: string,
    logger: ReturnType<typeof createLogger>,
  ) {
    const localStats = await stat(localPath)
    if (localStats.size <= 0) {
      throw new TerminalJobError(step, `${path.basename(localPath)} is empty`)
    }

    try {
      const existing = await inspectRemoteFile(remoteTarget)
      if (existing.exists && existing.size === localStats.size && existing.size > 0) {
        logger.info(step, `Verified existing remote copy for ${path.basename(localPath)}`)
        return
      }
    } catch (error) {
      throw new RetryableJobError(step, `Remote verification failed: ${errorMessage(error)}`)
    }

    logger.info(step, `Uploading ${path.basename(localPath)}`)

    try {
      await ensureRemoteDirectory(remoteTarget)
      await copyToRemote(localPath, remoteTarget)
    } catch (error) {
      throw new RetryableJobError(step, `rclone copy failed: ${errorMessage(error)}`)
    }

    try {
      const verified = await inspectRemoteFile(remoteTarget)
      if (!verified.exists || verified.size !== localStats.size || verified.size <= 0) {
        throw new Error('Remote file missing or size mismatch')
      }
    } catch (error) {
      throw new RetryableJobError(step, `Post-upload verification failed: ${errorMessage(error)}`)
    }
  }

  private async deleteLocalFiles(
    audioPath: string,
    lyricsPath: string | null,
    logger: ReturnType<typeof createLogger>,
  ) {
    if (lyricsPath) {
      try {
        await unlink(lyricsPath)
        logger.info('cleanup', `Deleted ${path.basename(lyricsPath)}`)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw new RetryableJobError(
            'cleanup',
            `Failed to delete ${path.basename(lyricsPath)}: ${errorMessage(error)}`,
          )
        }
      }
    }

    try {
      await unlink(audioPath)
      logger.info('cleanup', `Deleted ${path.basename(audioPath)}`)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new RetryableJobError(
          'cleanup',
          `Failed to delete ${path.basename(audioPath)}: ${errorMessage(error)}`,
        )
      }
    }
  }

  private createJobId(filePath: string) {
    return createHash('sha1').update(filePath).digest('hex').slice(0, 8)
  }
}
