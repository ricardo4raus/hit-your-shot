/**
 * Plays the game on the PC, so day-to-day testing does not need the phone. Two ways:
 *
 *   npm run pc                      an Android emulator with Expo Go, sized like an iPhone (393 x 852 points). Starts the emulator if
 *                                   none is running, then the dev server, which opens the game in Expo Go. Saving a file reloads it.
 *   npm run pc -- --avd Pixel_8     another emulator made in Android Studio's Device Manager
 *   npm run pc -- --web             the web build in the browser instead: fastest to start, but no sound and no haptics
 *   npm run pc -- --shot <name>     save the emulator's screen as screenshots/<name>.png and exit (for PRs and for AI agents)
 *
 * The first run creates the emulator HYS_iPhone from the newest system image Android Studio installed. Needs Android Studio with its SDK
 * and one system image (Device Manager installs one with the first virtual device). The phone stays the judge for frame rate and
 * anything iOS-only; see "Testing on the PC" in docs/dev-notes.md.
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(__dirname, '..');
const isWindows = process.platform === 'win32';
const exe = isWindows ? '.exe' : '';

/** The emulator the first run creates: 1179 x 2556 pixels at 480 dpi is 393 x 852 points, an iPhone 15 or 16. */
const DEFAULT_AVD = 'HYS_iPhone';
const IPHONE = { width: 1179, height: 2556, density: 480 };
const BOOT_TIMEOUT_MS = 240_000;

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? '') : undefined;
}

function sdkRoot(): string {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    isWindows && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : undefined,
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ];
  for (const c of candidates) if (c && existsSync(join(c, 'platform-tools'))) return c;
  throw new Error('Android SDK not found. Install Android Studio, open it once, or set ANDROID_HOME.');
}

const sdk = sdkRoot();
const adbPath = join(sdk, 'platform-tools', `adb${exe}`);
const emulatorPath = join(sdk, 'emulator', `emulator${exe}`);
const avdHome = process.env.ANDROID_AVD_HOME ?? join(homedir(), '.android', 'avd');

function adb(args: string[]): string {
  try {
    return execFileSync(adbPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/**
 * Serial of a running emulator, or undefined. Only lines in the "device" state count: other programs that listen on the emulator ports
 * (5555 to 5585) show up as "emulator-NNNN offline".
 */
function runningEmulator(): string | undefined {
  for (const line of adb(['devices']).split(/\r?\n/)) {
    const [serial, state] = line.trim().split(/\s+/);
    if (serial?.startsWith('emulator-') && state === 'device') return serial;
  }
  return undefined;
}

/** The newest installed system image for this machine's CPU, Google Play images first. Returns the path relative to the SDK. */
function newestSystemImage(): { rel: string; target: string; tag: string; abi: string } {
  const abi = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';
  const imagesDir = join(sdk, 'system-images');
  const tags = ['google_apis_playstore', 'google_apis', 'default'];
  const levels = existsSync(imagesDir) ? readdirSync(imagesDir) : [];
  levels.sort((a, b) => parseFloat(b.replace(/^android-/, '')) - parseFloat(a.replace(/^android-/, '')));
  for (const level of levels) {
    for (const tag of tags) {
      if (existsSync(join(imagesDir, level, tag, abi, 'system.img'))) {
        return { rel: ['system-images', level, tag, abi, ''].join(isWindows ? '\\' : '/'), target: level, tag, abi };
      }
    }
  }
  throw new Error(`No ${abi} system image in ${imagesDir}. Android Studio > Device Manager > create any device to install one.`);
}

/** Creates the iPhone-sized emulator if it does not exist yet. Plain files, the same ones Android Studio writes. */
function ensureAvd(name: string): void {
  if (existsSync(join(avdHome, `${name}.ini`))) return;
  if (name !== DEFAULT_AVD) throw new Error(`No emulator named ${name} in ${avdHome}.`);
  const image = newestSystemImage();
  const dir = join(avdHome, `${name}.avd`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(avdHome, `${name}.ini`),
    [`avd.ini.encoding=UTF-8`, `path=${dir}`, `path.rel=avd/${name}.avd`, `target=${image.target}`, ''].join('\n'),
  );
  writeFileSync(
    join(dir, 'config.ini'),
    [
      `AvdId=${name}`,
      `avd.ini.displayname=Hit Your Shot iPhone size`,
      `avd.ini.encoding=UTF-8`,
      `PlayStore.enabled=${image.tag === 'google_apis_playstore'}`,
      `abi.type=${image.abi}`,
      `hw.cpu.arch=${image.abi === 'arm64-v8a' ? 'arm64' : 'x86_64'}`,
      `hw.cpu.ncore=4`,
      `hw.ramSize=4096`,
      `vm.heapSize=512`,
      `disk.dataPartition.size=6G`,
      `hw.lcd.width=${IPHONE.width}`,
      `hw.lcd.height=${IPHONE.height}`,
      `hw.lcd.density=${IPHONE.density}`,
      `hw.initialOrientation=portrait`,
      `hw.gpu.enabled=yes`,
      `hw.gpu.mode=auto`,
      `hw.keyboard=yes`,
      `hw.mainKeys=no`,
      `hw.audioOutput=yes`,
      `hw.audioInput=no`,
      `showDeviceFrame=no`,
      `skin.dynamic=yes`,
      `skin.name=${IPHONE.width}x${IPHONE.height}`,
      `fastboot.forceFastBoot=yes`,
      `image.sysdir.1=${image.rel}`,
      `tag.id=${image.tag}`,
      `target=${image.target}`,
      '',
    ].join('\n'),
  );
  console.log(`Created the emulator ${name} (${IPHONE.width} x ${IPHONE.height}, ${image.target}, ${image.tag}).`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function startEmulator(name: string): Promise<string> {
  const running = runningEmulator();
  if (running) {
    const avd = adb(['-s', running, 'emu', 'avd', 'name']).split(/\r?\n/)[0]?.trim();
    console.log(`Using the running emulator ${avd || running}.`);
    if (avd && avd !== name) console.log(`To use ${name} instead, close ${avd} first.`);
    return running;
  }
  ensureAvd(name);
  console.log(`Starting the emulator ${name}. The first boot takes a minute; later boots resume from a snapshot.`);
  const child = spawn(emulatorPath, ['-avd', name, '-no-boot-anim'], { detached: true, stdio: 'ignore' });
  child.unref();
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const serial = runningEmulator();
    if (serial && adb(['-s', serial, 'shell', 'getprop', 'sys.boot_completed']).trim() === '1') return serial;
    await sleep(2000);
  }
  throw new Error(`The emulator did not finish booting in ${BOOT_TIMEOUT_MS / 1000} s. Start it from Android Studio to see why.`);
}

function saveScreen(serial: string, name: string): void {
  const png = execFileSync(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
  const dir = join(root, 'screenshots');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name.replace(/[^\w-]/g, '_') || 'emulator'}.png`);
  writeFileSync(file, png);
  console.log(`Saved ${file}`);
}

/** The web build loads Skia's CanvasKit from the site root. */
function copyCanvasKit(): void {
  mkdirSync(join(root, 'public'), { recursive: true });
  copyFileSync(join(root, 'node_modules/canvaskit-wasm/bin/full/canvaskit.wasm'), join(root, 'public/canvaskit.wasm'));
}

/** Runs the project's own Expo CLI with Node directly (no shell, no npx), so the keys in its terminal (r reload, j debugger) work. */
function expo(args: string[]): void {
  const cli = join(root, 'node_modules', 'expo', 'bin', 'cli');
  const child = spawn(process.execPath, [cli, 'start', ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ANDROID_HOME: sdk },
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

async function main(): Promise<void> {
  if (option('web') !== undefined) {
    copyCanvasKit();
    expo(['--web']);
    return;
  }
  const shot = option('shot');
  if (shot !== undefined) {
    const serial = runningEmulator();
    if (!serial) throw new Error('No emulator is running. Start one with npm run pc.');
    saveScreen(serial, shot);
    return;
  }
  const serial = await startEmulator(option('avd') || DEFAULT_AVD);
  // Expo Go may still hold an old bundle (from a snapshot boot or an earlier branch). Opening the same URL only brings it to the front,
  // so close it first: the dev server then opens it cold, with the current code.
  adb(['-s', serial, 'shell', 'am', 'force-stop', 'host.exp.exponent']);
  expo(['--android']);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
