// npm run setup: download yt-dlp and check ffmpeg before the first start.
import { resolveTools } from './tools.js';

try {
  const t = await resolveTools();
  console.log(`yt-dlp : ${t.ytdlpVersion} (${t.ytdlp})`);
  console.log(`ffmpeg : ${t.ffmpegVersion || 'NOT FOUND - install ffmpeg (winget install Gyan.FFmpeg) and restart'}`);
  process.exit(t.ffmpeg ? 0 : 1);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
