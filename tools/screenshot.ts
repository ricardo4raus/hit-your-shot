/**
 * Screenshots of the game for pull requests, taken from the web build in a headless Chrome (the lead works on Windows without a phone
 * simulator). Exports the web bundle, serves it from a local port, opens it at phone size and saves PNGs of the screen between rounds,
 * during a round, and a strip of frames of the character shooting.
 *
 * Run from the repository root (needs Google Chrome installed):
 *     npm run screenshot                      writes screenshots/*.png
 *     npx tsx tools/screenshot.ts --skip-export   reuse the last dist/ export
 *     npx tsx tools/screenshot.ts --chrome "C:/path/to/chrome.exe"
 *     npx tsx tools/screenshot.ts --dist dist-a --out shots-a --port 8801   parallel runs (one per agent) must not share these
 *     npx tsx tools/screenshot.ts --catch      the portal round (the catch is on in balance.json)
 *
 * Nothing here is part of the app. The export goes to dist/ (ignored), CanvasKit is copied into public/ (ignored).
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function option(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const root = resolve(__dirname, '..');
const dist = join(root, option('dist', 'dist'));
const out = join(root, option('out', 'screenshots'));
const PORT = Number(option('port', '8799'));
const WIDTH = 375;
const HEIGHT = 812;

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

function findChrome(): string {
  const given = option('chrome', '');
  if (given) return given;
  for (const c of CHROME_CANDIDATES) if (existsSync(c)) return c;
  throw new Error('Google Chrome not found; pass --chrome <path>');
}

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function serve(dir: string, port: number): Server {
  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    let file = join(dir, decodeURIComponent(url));
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
    try {
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(port);
  return server;
}

async function main(): Promise<void> {
  mkdirSync(join(root, 'public'), { recursive: true });
  copyFileSync(join(root, 'node_modules/canvaskit-wasm/bin/full/canvaskit.wasm'), join(root, 'public/canvaskit.wasm'));
  if (!flag('skip-export')) {
    console.log('exporting web bundle…');
    execSync(`npx expo export --platform web --output-dir ${option('dist', 'dist')}`, { cwd: root, stdio: 'inherit', env: { ...process.env, CI: '1' } });
  }
  mkdirSync(out, { recursive: true });
  const server = serve(dist, PORT);
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on('pageerror', (e) => console.log('page error:', e instanceof Error ? e.message : String(e)));
    page.on('console', (m) => {
      const type = m.type();
      if (type === 'error' || type === 'warn') console.log(`console ${type}:`, m.text());
    });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load', timeout: 90_000 });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 800));
    if (flag('catch')) {
      await catchRounds(page);
      console.log(`written: ${out}`);
      return;
    }
    await page.screenshot({ path: join(out, '01-idle.png') });

    // Aim a little to the right, then press Play.
    await page.touchscreen.tap(WIDTH * 0.6, HEIGHT * 0.3);
    await new Promise((r) => setTimeout(r, 200));
    await page.screenshot({ path: join(out, '02-aimed.png') });
    const play = await page.$('[aria-label="Play"], [aria-label="Play again"]');
    if (!play) throw new Error('play button not found');
    await play.tap();
    // A strip of frames through the first shots.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 90));
      await page.screenshot({ path: join(out, `03-round-${i}.png`), clip: { x: 0, y: HEIGHT * 0.35, width: WIDTH * 0.6, height: HEIGHT * 0.55 } });
    }
    await new Promise((r) => setTimeout(r, 2500));
    await page.screenshot({ path: join(out, '04-midround.png') });
    await new Promise((r) => setTimeout(r, 7000));
    await page.screenshot({ path: join(out, '05-result.png') });

    // The boost offer popped in on the left after the round: take it twice (the fake ad takes 0.8 s), so the timer shows 20 minutes.
    for (let i = 0; i < 2; i++) {
      const offer = await page.$('[aria-label^="Watch an ad: ×2"]');
      if (!offer) throw new Error('boost offer not found');
      await offer.tap();
      await new Promise((r) => setTimeout(r, 1400));
    }
    await page.screenshot({ path: join(out, '06-boost.png') });

    // Two offers stacked: a pending offline double in the save, then a reload (the welcome-back panel is not shown for it).
    await page.evaluate(() => {
      const key = 'hit-your-shot/save';
      const file = JSON.parse(localStorage.getItem(key) ?? '{}');
      file.state.offline.pendingDouble = 48;
      localStorage.setItem(key, JSON.stringify(file));
      // The app saves again when the page goes away; keep this edited save for the reload.
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k !== key) setItem.call(this, k, v);
      };
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: join(out, '07-offers.png') });
    console.log(`written: ${out}`);
  } finally {
    await browser.close();
    server.close();
  }
}

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof puppeteer.launch>>['newPage']>>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The portal round (`--catch`; the catch is on in balance/balance.json since 2026-12-09): the portal hoop, a strip of frames through
 * the swoosh with the finger sweeping the basket, the first catch's hint, the result; then again with a save of eight arms and high
 * upgrades for a dense rain. Times come from balance.json; the portal opens a little after the shoot.
 */
async function catchRounds(page: Page): Promise<void> {
  const bal = JSON.parse(readFileSync(join(root, 'balance/balance.json'), 'utf8')) as {
    shootSeconds: number;
    catch: {
      enabled: boolean;
      portalDelaySec: number;
      swooshSec: number;
      maxSeconds: number;
      fallSec: number;
      firstDropDelaySec: number;
    };
  };
  if (!bal.catch.enabled) throw new Error('--catch needs the catch on ("enabled": true in the catch block of balance/balance.json)');
  const shootMs = bal.shootSeconds * 1000;
  const catchMs = (bal.catch.firstDropDelaySec + bal.catch.maxSeconds + bal.catch.fallSec + 1.5) * 1000;
  let fingerX = WIDTH / 2;
  const fingerY = HEIGHT * 0.8;

  /** Sweeps the pointer to x over a few moves (the basket follows the finger's x). Mouse events: the web build's gesture handler takes
   * pointer events, and puppeteer's touch events did not reach it. */
  async function sweep(to: number): Promise<void> {
    await page.mouse.move(to, fingerY, { steps: 4 });
    fingerX = to;
  }

  /** `touchAt`: when the finger goes down (ms after Play) and starts sweeping. */
  async function round(tag: string, frames: { at: number; name: string }[], touchAt: number): Promise<void> {
    const play = await page.$('[aria-label="Play"], [aria-label="Play again"]');
    if (!play) throw new Error('play button not found');
    await play.tap();
    const start = Date.now();
    let touching = false;
    for (const f of frames) {
      const due = start + f.at;
      // While waiting, from touchAt on, the finger sweeps left and right.
      while (Date.now() < due - 120) {
        if (Date.now() - start > touchAt) {
          if (!touching) {
            await page.mouse.move(fingerX, fingerY);
            await page.mouse.down();
            touching = true;
          }
          // Small sweeps around the middle, where accurate balls fall: some caught, some dropped.
          await sweep(fingerX < WIDTH / 2 ? WIDTH * 0.6 : WIDTH * 0.4);
        }
        await wait(60);
      }
      await wait(Math.max(0, due - Date.now()));
      await page.screenshot({ path: join(out, `${tag}-${f.name}.png`) });
    }
    if (touching) await page.mouse.up();
  }

  // A first round that scores: some accuracy, still a new player (the first catch shows its hint).
  await seedSave(page, { accuracy: 12 });
  await page.screenshot({ path: join(out, 'c01-idle.png') });
  const swooshAt = shootMs + bal.catch.portalDelaySec * 1000;
  const frames: { at: number; name: string }[] = [
    { at: shootMs * 0.5, name: 'shoot' },
    { at: shootMs * 0.85, name: 'shoot2' },
  ];
  // The swoosh in: the portal opens after the later of the shoot's end and the last hit, so a strip of frames around it.
  for (let i = 0; i < 12; i++)
    frames.push({
      at: swooshAt + i * 120,
      name: `swoosh-${String(i).padStart(2, '0')}`,
    });
  for (let i = 0; i < 6; i++) frames.push({ at: swooshAt + 1600 + i * 500, name: `rain-${i}` });
  frames.push({ at: swooshAt + catchMs + 400, name: 'back' });
  frames.push({ at: swooshAt + catchMs + 1600, name: 'result' });
  // The finger comes down after the first rain frame, so that frame shows the hint (it stays until the first touch).
  await round('c02', frames, swooshAt + 1800);

  // A dense rain: eight arms, high accuracy and fire rate.
  await seedSave(page, { accuracy: 30, fireRate: 30, limbs: 8 });
  const dense: { at: number; name: string }[] = [{ at: shootMs * 0.7, name: 'shoot' }];
  for (let i = 0; i < 10; i++)
    dense.push({
      at: swooshAt + 900 + i * 400,
      name: `rain-${String(i).padStart(2, '0')}`,
    });
  dense.push({ at: swooshAt + catchMs + 1600, name: 'result' });
  // Here the finger is down from the end of the shoot, through the swoosh: the basket must follow it from the catch's start.
  await round('c03', dense, shootMs + 600);
}

/** Edits the basketball sport in the saved game (upgrade levels, arms), then reloads so the game starts from it. */
async function seedSave(page: Page, seed: { accuracy?: number; fireRate?: number; limbs?: number }): Promise<void> {
  await page.evaluate((sd: { accuracy?: number; fireRate?: number; limbs?: number }) => {
    const key = 'hit-your-shot/save';
    const file = JSON.parse(localStorage.getItem(key) ?? '{}');
    const s = file.state.sports.basketball;
    if (sd.limbs) {
      s.limbs = sd.limbs;
      s.limbBalls = new Array(sd.limbs).fill(s.limbBalls[0]);
    }
    if (sd.accuracy !== undefined) s.upgrades.accuracy = sd.accuracy;
    if (sd.fireRate !== undefined) s.upgrades.fireRate = sd.fireRate;
    localStorage.setItem(key, JSON.stringify(file));
    // The app saves again when the page goes away; keep this edited save for the reload.
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k !== key) setItem.call(this, k, v);
    };
  }, seed);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 60_000 });
  await wait(1500);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
