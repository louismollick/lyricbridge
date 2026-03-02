import path from 'node:path'
import { execa } from 'execa'

interface RcloneEntry {
  Path?: string
  Name?: string
  Size?: number
  IsDir?: boolean
}

export async function copyToRemote(localPath: string, remoteTarget: string) {
  await execa('rclone', ['copyto', localPath, remoteTarget])
}

function isMissingRemoteError(message: string) {
  const normalized = message.toLowerCase()
  return (
    normalized.includes('directory not found') ||
    normalized.includes('object not found') ||
    normalized.includes('file not found') ||
    normalized.includes('not found')
  )
}

function getRemoteDirectoryTarget(remoteTarget: string) {
  const separatorIndex = remoteTarget.indexOf(':')
  if (separatorIndex <= 0) {
    throw new Error(`Invalid rclone target: ${remoteTarget}`)
  }

  const remoteName = remoteTarget.slice(0, separatorIndex)
  const remotePath = remoteTarget.slice(separatorIndex + 1)
  const directoryPath = path.posix.dirname(remotePath)

  if (directoryPath === '.' || directoryPath === '') {
    return `${remoteName}:`
  }

  return `${remoteName}:${directoryPath}`
}

export async function ensureRemoteDirectory(remoteTarget: string) {
  const directoryTarget = getRemoteDirectoryTarget(remoteTarget)
  await execa('rclone', ['mkdir', directoryTarget])
}

export async function inspectRemoteFile(remoteTarget: string) {
  let stdout: string

  try {
    const result = await execa('rclone', ['lsjson', remoteTarget])
    stdout = result.stdout
  } catch (error) {
    const stderr =
      typeof (error as { stderr?: unknown }).stderr === 'string'
        ? (error as { stderr: string }).stderr
        : ''

    if (isMissingRemoteError(stderr)) {
      return {
        exists: false,
        size: null,
      }
    }

    throw error
  }

  const payload = JSON.parse(stdout) as RcloneEntry[]

  if (payload.length !== 1) {
    return {
      exists: false,
      size: null,
    }
  }

  const [entry] = payload
  if (!entry || entry.IsDir) {
    return {
      exists: false,
      size: null,
    }
  }

  return {
    exists: true,
    size: typeof entry.Size === 'number' ? entry.Size : null,
  }
}
