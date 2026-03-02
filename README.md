# lyricbridge

`lyricbridge` is a foreground TypeScript CLI that watches a local inbox folder, fetches synced `.lrc` lyrics when possible, uploads audio and lyrics to a remote music library with `rclone`, verifies the upload, and only then deletes local files.

## Quick Start

1. Install and configure `rclone`.
2. Copy `.env.example` to `.env` and fill in your real Spotify credentials plus any machine-specific paths.
3. Install dependencies with `pnpm install`.
4. Start the watcher in development with `pnpm dev`.

For a production build:

```sh
pnpm build
pnpm start
```

## Basic rclone Setup

Install `rclone` on macOS:

```sh
brew install rclone
```

Create your SFTP remote:

```sh
rclone config
```

In the interactive prompt:

1. Choose `n` for a new remote.
2. Name it something like `vps`.
3. Choose `sftp` as the storage type.
4. Enter your server host, SSH username, and port.
5. Set `key_file` to your SSH private key path if you use a key file.

Test that the remote works:

```sh
rclone lsd vps:
rclone copyto /tmp/lyricbridge-test.txt vps:music/lyricbridge-test.txt
rclone lsjson vps:music/lyricbridge-test.txt
```

Before running the copy test, create the local test file:

```sh
echo "test" > /tmp/lyricbridge-test.txt
```

## Environment Variables

`lyricbridge` reads runtime configuration from `.env` in the project root:

- `INBOX_PATH`: Local folder to watch for incoming audio files.
- `RCLONE_REMOTE`: Your configured `rclone` remote name.
- `REMOTE_MUSIC_ROOT`: Remote path relative to the remote home directory.
- `LYRICS_API_BASE_URL`: Base URL for the lyrics API.
- `SPOTIFY_CLIENT_ID`: Spotify app client ID.
- `SPOTIFY_CLIENT_SECRET`: Spotify app client secret.

## Built-in Defaults

These operational settings are compiled into the code:

- Supported extensions: `.mp3`, `.m4a`, `.flac`, `.aac`, `.ogg`, `.opus`, `.wav`, `.alac`
- Stability threshold: `30000ms`
- Poll interval: `500ms`
- Max retries: `5`
- Base retry delay: `5000ms`
- Auto-accept Spotify match score: `0.55`
- Lyrics fetch enabled: `true`

## Commands

- `pnpm dev`: Run the watcher directly from TypeScript.
- `pnpm build`: Compile to `dist/`.
- `pnpm start`: Run the compiled CLI.
- `pnpm test`: Run the test suite.
