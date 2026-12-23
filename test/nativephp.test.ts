import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import { exec, sleep, type ExecResult } from '../service/device/exec.ts';
import type { Toolchain } from '../service/device/toolchain.ts';
import { findApps } from '../service/nativephp/apps.ts';
import { createBuilder, usefulLines, type RunLong } from '../service/nativephp/build.ts';
import { readDotenv } from '../service/nativephp/dotenv.ts';
import { createHotReload } from '../service/nativephp/hot-reload.ts';
import { createCrashReader, readEvent, readableTail } from '../service/nativephp/logs.ts';
import { createPrerequisites } from '../service/nativephp/prerequisites.ts';
import { buildInputs, compareFiles, snapshotFiles, watchFiles } from '../service/nativephp/project-files.ts';
import { folder } from './folder.ts';

const write = (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
};
const COMPOSER = JSON.stringify({ require: { 'nativephp/mobile': '~4.6.0' } });
const toolchain: Toolchain = { sdk: '/sdk', adb: '/sdk/adb', emulator: '/sdk/emulator', image: { platform: 'android-35', tag: 'google_apis' }, jdk: '/jdk', libraries: '/libs', hasXcbLibrary: true, hasKvm: true };
const success: ExecResult = { code: 0, stdout: Buffer.alloc(0), stderr: '' };

describe('finding apps', () => {
  test('in apps/, from any folder of the repository, with its branch', () => {
    const root = write(folder(), { '.git/HEAD': 'ref: refs/heads/feature/x\n', 'apps/mobile/composer.json': COMPOSER, 'apps/mobile/.env': 'APP_NAME="Boutique"\n', 'apps/web/composer.json': '{}', 'apps/web/src/a.php': '' });
    assert.deepEqual(findApps(join(root, 'apps/web/src')), [{ path: join(root, 'apps/mobile'), name: 'Boutique', branch: 'feature/x', hasAndroidProject: false }]);
  });
  test('at the root, then in apps/, then one level down; packages of vendor are not apps', () => {
    const root = write(folder(), { '.git/HEAD': 'abcdef1234', 'composer.json': COMPOSER, 'mobile/composer.json': COMPOSER, 'apps/b/composer.json': COMPOSER, 'vendor/x/composer.json': COMPOSER });
    const apps = findApps(root);
    assert.deepEqual(apps.map(({ path }) => path), [root, join(root, 'apps/b'), join(root, 'mobile')]);
    assert.equal(apps[0]!.branch, 'abcdef1');
  });
  test('a worktree has its own branch and the name of the main repository', () => {
    const main = write(folder(), { 'blog/.git/worktrees/w/HEAD': 'ref: refs/heads/fix\n' });
    const tree = write(folder(), { '.git': `gitdir: ${main}/blog/.git/worktrees/w\n`, 'composer.json': COMPOSER, '.env': 'APP_NAME=Laravel\n' });
    const [app] = findApps(tree);
    assert.deepEqual([app?.name, app?.branch], ['blog', 'fix']);
  });
  test('nothing in a missing or unrelated folder', () => {
    assert.deepEqual([findApps('/nowhere/at/all'), findApps(write(folder(), { 'composer.json': '{broken' }))], [[], []]);
  });
});

test('.env values: quotes, comments, empty', () => {
  const app = write(folder(), { '.env': 'A="x y" # note\nB=plain # note\nC=\n#D=no\nexport E=\'z\'\n' });
  assert.deepEqual(['A', 'B', 'C', 'D', 'E'].map((key) => readDotenv(app, key)), ['x y', 'plain', null, null, 'z']);
});

describe('prerequisites', () => {
  const app = (path: string) => ({ path, name: 'x', branch: null, hasAndroidProject: true });
  const bin = () => { const path = folder(); for (const name of ['php', 'composer']) writeFileSync(join(path, name), '', { mode: 0o755 }); return path; };
  const missing = async (tools: Toolchain, path: string) => (await createPrerequisites({ env: { PATH: bin() }, phpVersion: async () => '8.5' })(tools, app(path))).filter(({ ok }) => !ok);

  test('all there', async () => {
    assert.deepEqual(await missing(toolchain, write(folder(), { 'vendor/autoload.php': '', '.env': '', 'nativephp.lock': '{"php":{"version":"8.5.11"}}' })), []);
  });
  test('each missing piece comes with a button or a command', async () => {
    const path = write(folder(), { 'nativephp.lock': '{"php":{"version":"8.4.27"}}' });
    const list = await missing({ ...toolchain, hasKvm: false, hasXcbLibrary: false, image: null }, path);
    assert.deepEqual(list.map(({ id }) => id), ['kvm', 'image', 'xcb', 'phpVersion', 'dependencies', 'env']);
    const byId = new Map(list.map((need) => [need.id, need]));
    assert.deepEqual(byId.get('xcb'), { id: 'xcb', ok: false, params: {}, fix: { kind: 'download' } });
    assert.deepEqual(byId.get('phpVersion')?.ok === false && byId.get('phpVersion'), { ...byId.get('phpVersion'), params: { locked: '8.4', installed: '8.5' } });
    assert.match(JSON.stringify(byId.get('env')), /cp \.env\.example \.env && php artisan key:generate/);
  });
});

describe('build', () => {
  const app = (json: boolean) => write(folder(), { 'vendor/nativephp/mobile/src/Commands/RunCommand.php': json ? '{--json : x}' : '', 'nativephp/android-build.log': '' });
  const builder = (run: RunLong) => createBuilder({ dataDir: folder(), env: { PATH: '/usr/bin' }, exec: async () => ({ ...success, stdout: Buffer.from('  nativephp.app_id ........ app.boutique\n') }), run, sweep: async () => undefined });
  const build = (path: string, run: RunLong) => builder(run).build(path, '/usr/bin/php', toolchain, 'emulator-5554', new AbortController().signal);

  test('passes --json only to versions that know it, never a daemon, always a DEBUG version', async () => {
    const seen: { args: string[]; env: Record<string, string | undefined> }[] = [];
    const run: RunLong = async (_command, args, { cwd, env }) => { seen.push({ args, env }); writeFileSync(join(cwd, 'nativephp/android-build.log'), '[x] App launched on device\n'); return 0; };
    assert.deepEqual([await build(app(false), run), (await build(app(true), run)).ok], [{ ok: true }, true]);
    assert.deepEqual(seen.map(({ args }) => args.includes('--json')), [false, true]);
    assert.match(seen[0]!.env.GRADLE_OPTS!, /daemon=false/);
    assert.equal(seen[0]!.env.NATIVEPHP_APP_VERSION, 'DEBUG');
  });
  test('an exit code of 0 without a launch is a failure', async () => {
    const result = await build(app(false), async (_c, _a, { cwd }) => { writeFileSync(join(cwd, 'nativephp/android-build.log'), '[2026-01-01 10:00:00] ERROR: Gradle build failed with exit code: 1\n'); return 0; });
    assert.equal(result.ok, false);
    assert.match(result.ok ? '' : result.lines.join(), /Gradle build failed/);
  });
  test('the report of --json gives the reason and the hint', async () => {
    const result = await build(app(true), async (_c, _a, { onOutput }) => { onOutput('INFO x\n{"ok":false,"stage":"validate","error":"No lock.","hint":"Run it."}\n'); return 1; });
    assert.equal(result.ok ? '' : result.message, 'No lock. Run it.');
  });
  test('an app opened but not running yet is left to the wait for its screen', async () => {
    const run: RunLong = async (_c, _a, { cwd, onOutput }) => { writeFileSync(join(cwd, 'nativephp/android-build.log'), 'App launched on device\n'); onOutput('{"ok":false,"stage":"verify","error":"app_not_running"}'); return 1; };
    assert.deepEqual(await build(app(true), run), { ok: true });
  });
  test('useful lines start at the first error, without stack traces', () => {
    const log = [...Array<string>(20).fill('> Task :a'), 'e: file:///x/Broken.kt:2:21 Type mismatch', '\tat org.gradle.X', '\u001b[31m* What went wrong:\u001b[39m', 'Execution failed', ...Array<string>(9).fill('more'), '* Try:', ''].join('\n');
    assert.deepEqual(usefulLines(log), ['e: file:///x/Broken.kt:2:21 Type mismatch', '* What went wrong:', 'Execution failed', ...Array<string>(9).fill('more')]);
  });
  test('an error named last keeps the lines that explain it', () => {
    const log = 'In PathDownloader.php line 51:\n\n  Source path "../../packages/domain" is not found\n\n[2026-01-01 10:00:00] ERROR: composer install failed with exit code 1\n';
    assert.match(usefulLines(log).join('\n'), /Source path/);
    assert.match(usefulLines(`${'x\n'.repeat(50)}cause\nERROR: failed\n`).join('\n'), /cause/);
  });
  test('the app identifier comes from .env, else from the app, and has a safe form', async () => {
    const read = (env: string) => builder(async () => 0).readAppId(write(folder(), { '.env': env }), '/usr/bin/php', toolchain);
    assert.deepEqual([await read('NATIVEPHP_APP_ID=com.a.b'), await read("NATIVEPHP_APP_ID='a.b; rm -rf /'"), await read('')], ['com.a.b', 'app.boutique', 'app.boutique']);
  });
});

describe('project files', () => {
  test('pictures are watched, and what the app does not need is not', () => {
    const root = write(folder(), { 'app/A.php': '', 'public/logo.png': '', 'lang/fr.json': '', 'resources/v.mp4': '', 'public/vendor/x.js': '', 'public/hot': '', 'public/android-hot': '', 'app/.git/x': '', 'app/a.swp': '', 'database/database.sqlite': '', 'tests/T.php': '' });
    assert.deepEqual([...snapshotFiles(root).keys()].sort(), ['app/A.php', 'lang/fr.json', 'public/logo.png']);
  });
  test('changes and removals', () => {
    assert.deepEqual(compareFiles(new Map([['a', '1'], ['b', '1'], ['c', '1']]), new Map([['a', '1'], ['b', '2'], ['d', '1']])), { changed: ['b', 'd'], removed: ['c'] });
  });
  test('.env counts by content: writing it as it was is no change', () => {
    const root = write(folder(), { '.env': 'A=1' });
    const before = buildInputs(root);
    utimesSync(join(root, '.env'), 1, 1);
    assert.deepEqual(buildInputs(root), before);
    writeFileSync(join(root, '.env'), 'A=2');
    assert.notDeepEqual(buildInputs(root), before);
  });
  test('the watcher groups events and follows new folders', async () => {
    const root = write(folder(), { 'app/A.php': '' });
    let calls = 0;
    const stop = watchFiles(root, () => { calls += 1; });
    write(root, { 'app/New/B.php': '1', 'app/A.php': '2' });
    await sleep(400);
    assert.equal(calls, 1);
    write(root, { 'app/New/B.php': '22' });
    await sleep(400);
    assert.equal(calls, 2);
    stop();
  });
});

describe('hot reload', () => {
  /** A device whose `run-as` folder is a local folder, so the real archive and command run. */
  const setup = (files: Record<string, string>, timeoutMs = 2000) => {
    const appPath = write(folder(), files);
    const device = write(folder(), { 'app_storage/laravel/storage/framework/keep': '', 'app_storage/laravel/app/Old.php': 'old', 'outside.txt': 'safe' });
    const log: string[] = [];
    const commands: string[] = [];
    let onPush: () => void = () => undefined;
    const reload = createHotReload({
      exec, appPath, appId: 'app.test', built: snapshotFiles(appPath), timeoutMs,
      adb: {
        env: process.env,
        shell: async (command, options) => {
          commands.push(command);
          const result = await exec('sh', ['-c', command.replace('run-as app.test ', '').replace('-xmof', '-xmf')], { ...options, cwd: device, env: process.env });
          onPush();
          return result;
        },
      },
      onReloading: () => log.push('reloading'), onDone: () => log.push('done'), onFailed: (message) => log.push(`failed ${message}`),
    });
    return { appPath, device: join(device, 'app_storage/laravel'), log, commands, reload, whenPushed: (listener: () => void) => { onPush = listener; } };
  };

  test('sends changes with awkward names, removes files, and writes the signal', async () => {
    const { appPath, device, log, commands, reload, whenPushed } = setup({ 'app/Old.php': 'old' });
    whenPushed(() => reload.heard('done'));
    const name = "public/it's $(touch pwned) \"x\"\n.txt";
    write(appPath, { [name]: 'odd', 'app/-rf.php': 'dash' });
    rmSync(join(appPath, 'app/Old.php'));
    await reload.check();
    assert.deepEqual(log, ['reloading', 'done']);
    assert.equal(readFileSync(join(device, name), 'utf8'), 'odd');
    assert.equal(readFileSync(join(device, 'app/-rf.php'), 'utf8'), 'dash');
    assert.ok(!existsSync(join(device, 'app/Old.php')) && !existsSync(join(device, 'pwned')));
    assert.equal(JSON.parse(readFileSync(join(device, 'storage/framework/reload_signal.json'), 'utf8')).reload_type, 'hot_reload');
    assert.ok(commands.every((command) => !command.includes('pwned') && !command.includes('Old.php')));
  });
  test('changes made during a reload go together in the next one', async () => {
    const { appPath, log, commands, reload, whenPushed } = setup({ 'app/A.php': '1' });
    let pushes = 0;
    whenPushed(() => {
      pushes += 1;
      if (pushes === 1) { write(appPath, { 'app/B.php': '1', 'app/C.php': '1' }); void reload.check(); void reload.check(); }
      reload.heard('done');
    });
    write(appPath, { 'app/A.php': '22' });
    await reload.check();
    assert.equal(commands.length, 2);
    assert.deepEqual(log, ['reloading', 'reloading', 'done']);
  });
  test('a signal dropped by the app is sent again', async () => {
    const { appPath, log, commands, reload, whenPushed } = setup({}, 5000);
    whenPushed(() => reload.heard(commands.length === 1 ? 'skipped' : 'done'));
    write(appPath, { 'app/A.php': '1' });
    await reload.check();
    assert.deepEqual([commands.length, log.at(-1)], [2, 'done']);
  });
  test('an app that does not answer is an error, and the next change tries again', async () => {
    const { appPath, log, reload, whenPushed } = setup({}, 800);
    write(appPath, { 'app/A.php': '1' });
    await reload.check();
    assert.deepEqual(log, ['reloading', 'failed ']);
    whenPushed(() => reload.heard('done'));
    await reload.check();
    assert.equal(log.at(-1), 'done');
  });
  test('nothing changed, nothing sent; after the app unpacked its build again, all is sent', async () => {
    const { appPath, commands, reload, whenPushed } = setup({ 'app/A.php': '1' });
    whenPushed(() => reload.heard('done'));
    await reload.check();
    assert.equal(commands.length, 0);
    write(appPath, { 'app/A.php': '22' });
    await reload.check();
    reload.reset();
    await reload.check();
    assert.equal(commands.length, 2);
  });
});

describe('device log', () => {
  const line = (tag: string, text: string, level = 'D') => `12-23 18:41:23.548  4395  4570 ${level} ${tag}: ${text}`;
  test('known lines become events', () => {
    assert.deepEqual([
      line('HotReload', 'HMR#4 executing PHP for /register'), line('HotReload', '▶ reload_signal fired (mod=1) — SKIPPED, reload already in flight'),
      line('MainActivity', '🎨 First content (native)'), line('LaravelEnvironment', '📦 Extracting Laravel bundle — current: none'), line('HotReload', 'HMR#4 reboot complete in 3ms'),
    ].map(readEvent), ['reloadDone', 'reloadSkipped', 'firstContent', 'extracting', null]);
  });
  test('laravel.log keeps its messages, not their stack frames', () => {
    const frames = Array.from({ length: 60 }, (_, index) => `#${index} /vendor/x.php(1): f()`).join('\n');
    const log = `[2026-01-01 10:00:00] local.ERROR: Undefined variable $x {"exception":"[object]\n[stacktrace]\n${frames}\n"} \n`;
    assert.deepEqual(readableTail(log, 40), ['[2026-01-01 10:00:00] local.ERROR: Undefined variable $x {"exception":"[object]']);
  });
  test('only the crashes of this app count', () => {
    const read = createCrashReader('app.test');
    const crash = (id: string) => [line('AndroidRuntime', 'FATAL EXCEPTION: main', 'E'), line('AndroidRuntime', `Process: ${id}, PID: 1`, 'E')].map(read).at(-1);
    assert.deepEqual([crash('app.testing'), crash('app.test')], [null, ['FATAL EXCEPTION: main', 'Process: app.test, PID: 1']]);
  });
});

