export type LogLevel = 'INFO' | 'WARN' | 'ERROR'

function emit(level: LogLevel, jobId: string, step: string, message: string) {
  const timestamp = new Date().toISOString()
  console.log(`${timestamp} ${level} [job ${jobId}] ${step} ${message}`)
}

export function createLogger(jobId = 'system') {
  return {
    info(step: string, message: string) {
      emit('INFO', jobId, step, message)
    },
    warn(step: string, message: string) {
      emit('WARN', jobId, step, message)
    },
    error(step: string, message: string) {
      emit('ERROR', jobId, step, message)
    },
  }
}
