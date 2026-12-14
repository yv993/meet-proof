// Records the Playwright story with FILM=1 (slower, with pauses) and composes one 1920x768 film:
// Ani (A) | Boris (B) | Moderator, on one clock, with a title card and an end card. Output: film/meet-proof.mp4
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';

const FONT = 'C\\:/Windows/Fonts/segoeui.ttf';
const FONT_B = 'C\\:/Windows/Fonts/segoeuib.ttf';
const composeOnly = process.argv.includes('--compose-only');
if (!composeOnly) {
if (existsSync('film/raw')) rmSync('film/raw', { recursive: true, force: true });
mkdirSync('film/raw', { recursive: true });

execSync('npx playwright test', {
  stdio: 'inherit',
  env: { ...process.env, FILM: '1', PW_CHANNEL: process.env.PW_CHANNEL ?? 'msedge', PLAYWRIGHT_BROWSERS_PATH: 'E:/data/ms-playwright' },
});
}
const esc = (t) => t.replace(/\\/g, '').replace(/:/g, '\\:').replace(/'/g, '');

const times = Object.fromEntries(readFileSync('film/raw/timeline.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.label, r.t]));
const video = (label) => `film/raw/${label}/${readdirSync(`film/raw/${label}`).find((f) => f.endsWith('.webm'))}`;
const t0 = times.a;
const modOffset = ((times.mod - t0) / 1000).toFixed(2);

const label = (text) => `pad=640:768:0:48:color=0x15171a,drawtext=fontfile='${FONT_B}':text='${esc(text)}':x=16:y=13:fontsize=21:fontcolor=white`;
const card = (lines, secs, out) => {
  const draw = lines.map((l, i) => `drawtext=fontfile='${i === 0 ? FONT_B : FONT}':text='${esc(l)}':x=(w-text_w)/2:y=${270 + i * 64}:fontsize=${i === 0 ? 54 : 28}:fontcolor=0x15171a`).join(',');
  execSync(`ffmpeg -v error -y -f lavfi -i color=c=0xf4f4f1:s=1920x768:r=25:d=${secs} -vf "${draw}" -c:v libx264 -pix_fmt yuv420p ${out}`);
};

card(['Meet: a social app where the database decides who sees what', 'Next.js 16 + Supabase. Two real users, one stranger, one moderator.', 'Every step below is an automated Playwright test.'], 5, 'film/raw/title.mp4');
card(['All green', '76 pgTAP row-security tests  ·  9 Playwright steps  ·  14 unit tests', '5 of 5 planted security bugs caught  ·  CI run in a fresh clone'], 5, 'film/raw/end.mp4');

execSync(
  `ffmpeg -v error -y -i ${video('a')} -i ${video('b')} -i ${video('mod')} -filter_complex ` +
  `"[0:v]fps=25,${label('Ani (user A)')}[a];` +
  `[1:v]fps=25,${label('Boris (user B)')}[b];` +
  `[2:v]fps=25,tpad=start_duration=${modOffset}:color=0xe4e4df,${label('Moderator')}[m];` +
  `[a][b][m]hstack=inputs=3:shortest=0[v]" ` +
  `-map "[v]" -c:v libx264 -pix_fmt yuv420p -crf 23 film/raw/story.mp4`,
);
execSync(`ffmpeg -v error -y -i film/raw/title.mp4 -i film/raw/story.mp4 -i film/raw/end.mp4 -filter_complex "[0:v][1:v][2:v]concat=n=3:v=1[v]" -map "[v]" -c:v libx264 -pix_fmt yuv420p -crf 23 -movflags +faststart film/meet-proof.mp4`);
const dur = execSync('ffprobe -v error -show_entries format=duration -of csv=p=0 film/meet-proof.mp4').toString().trim();
console.log(`film/meet-proof.mp4 written, ${Number(dur).toFixed(1)} s`);
