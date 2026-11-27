# Mixroom

## Import a YouTube playlist

Playlist imports use the YouTube Data API v3 and currently support public or unlisted playlists.

1. Enable **YouTube Data API v3** in Google Cloud and create an API key.
2. Restrict the key to YouTube Data API v3 and the app's allowed HTTP referrers.
3. Copy `.env.example` to `.env.local` and set `VITE_YOUTUBE_API_KEY`.
4. For Cloudflare Pages, set `VITE_YOUTUBE_API_KEY` as a build environment variable and redeploy.

Cloudflare Pages build command: `npm run build`; output directory: `dist`.

The Vite `VITE_` variable is included in the browser bundle, so the API key must be restricted. Private playlists and account-wide playlist access require Google OAuth and are not supported.
