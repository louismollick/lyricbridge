import process from 'node:process'
import { loadConfig } from './config.js'
import { LyricBridgeDaemon } from './job-runner.js'
import { createLogger } from './logger.js'

async function main() {
  const logger = createLogger()
  const config = loadConfig()

  logger.info('startup', `Loaded config from ${process.cwd()}/.env`)

  const daemon = new LyricBridgeDaemon(config)
  await daemon.start()
}

main().catch((error) => {
  const logger = createLogger()
  const message = error instanceof Error ? error.message : String(error)
  logger.error('startup', message)
  process.exitCode = 1
})
