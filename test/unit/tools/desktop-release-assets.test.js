// The desktop release's file names and its updater manifest (desktop/scripts/release-assets.mjs,
// plan #4024 slice D4). Every installed copy reads latest.json, so a wrong key or URL strands it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPT = path.join(ROOT, 'desktop', 'scripts', 'release-assets.mjs');
const load = () => import(SCRIPT);
const BASE = 'https://github.com/Laticent/feybon/releases/download/feybon-studio-desktop-v1.2.3';

test('a staged name keeps no space, and the macOS bundle gains its version', async () => {
	const { stagedName } = await load();
	assert.equal(stagedName('/t/nsis/Feybon Studio_1.2.3_x64-setup.exe', '1.2.3'), 'Feybon-Studio_1.2.3_x64-setup.exe');
	assert.equal(stagedName('Feybon Studio_1.2.3_x64_en-US.msi.sig', '1.2.3'), 'Feybon-Studio_1.2.3_x64_en-US.msi.sig');
	assert.equal(stagedName('/t/macos/Feybon Studio.app.tar.gz', '1.2.3'), 'Feybon-Studio_1.2.3_universal.app.tar.gz');
	assert.equal(stagedName('/t/macos/Feybon Studio.app.tar.gz.sig', '1.2.3'), 'Feybon-Studio_1.2.3_universal.app.tar.gz.sig');
	assert.equal(stagedName('Feybon Studio-1.2.3-1.x86_64.rpm', '1.2.3'), 'Feybon-Studio-1.2.3-1.x86_64.rpm');
});

const FULL = {
	'Feybon-Studio_1.2.3_universal.app.tar.gz': 'sig-mac\n',
	'Feybon-Studio_1.2.3_universal.dmg': null,
	'Feybon-Studio_1.2.3_x64-setup.exe': 'sig-nsis',
	'Feybon-Studio_1.2.3_x64_en-US.msi': 'sig-msi',
	'Feybon-Studio_1.2.3_amd64.AppImage': 'sig-appimage',
	'Feybon-Studio_1.2.3_amd64.deb': null,
};

test('the manifest serves each installed kind the bundle it can install', async () => {
	const { buildManifest } = await load();
	const { manifest, problems } = buildManifest({ version: '1.2.3', pubDate: '2026-12-26T00:00:00Z', baseUrl: `${BASE}/`, files: FULL });
	assert.deepEqual(problems, []);
	assert.equal(manifest.version, '1.2.3');
	assert.equal(manifest.pub_date, '2026-12-26T00:00:00Z');
	const p = manifest.platforms;
	// The universal app asks with the running slice's arch, never "universal".
	for (const key of ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app']) {
		assert.deepEqual(p[key], { signature: 'sig-mac', url: `${BASE}/Feybon-Studio_1.2.3_universal.app.tar.gz` }, key);
	}
	assert.equal(p['darwin-universal'], undefined);
	assert.equal(p['windows-x86_64'].url, `${BASE}/Feybon-Studio_1.2.3_x64-setup.exe`);
	assert.equal(p['windows-x86_64-nsis'].signature, 'sig-nsis');
	assert.equal(p['windows-x86_64-msi'].url, `${BASE}/Feybon-Studio_1.2.3_x64_en-US.msi`);
	assert.equal(p['linux-x86_64'].url, `${BASE}/Feybon-Studio_1.2.3_amd64.AppImage`);
	assert.equal(p['linux-x86_64-appimage'].signature, 'sig-appimage');
	assert.equal(Object.keys(p).length, 9);
});

test('a missing bundle or signature is named, not skipped in silence', async () => {
	const { buildManifest } = await load();
	const files = { ...FULL, 'Feybon-Studio_1.2.3_x64_en-US.msi': '  ' };
	delete files['Feybon-Studio_1.2.3_amd64.AppImage'];
	const { manifest, problems } = buildManifest({ version: '1.2.3', pubDate: 'x', baseUrl: BASE, files });
	assert.equal(problems.length, 2);
	assert.match(problems.join('\n'), /no Linux updater bundle/);
	assert.match(problems.join('\n'), /x64_en-US\.msi has no \.sig/);
	assert.equal(manifest.platforms['windows-x86_64-msi'], undefined);
	assert.equal(manifest.platforms['linux-x86_64'], undefined);
});

test('the CLI stages, then refuses an incomplete manifest under --require-all', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-assets-'));
	try {
		const built = path.join(dir, 'built');
		fs.mkdirSync(built);
		const write = (name, text) => fs.writeFileSync(path.join(built, name), text);
		write('Feybon Studio.app.tar.gz', 'tar');
		write('Feybon Studio.app.tar.gz.sig', 'sig-mac');
		write('Feybon Studio_1.2.3_universal.dmg', 'dmg');
		const out = path.join(dir, 'out');
		execFileSync(process.execPath, [SCRIPT, 'stage', out, '1.2.3', ...fs.readdirSync(built).map((f) => path.join(built, f))]);
		assert.deepEqual(fs.readdirSync(out).sort(), [
			'Feybon-Studio_1.2.3_universal.app.tar.gz',
			'Feybon-Studio_1.2.3_universal.app.tar.gz.sig',
			'Feybon-Studio_1.2.3_universal.dmg',
		]);

		const json = path.join(dir, 'latest.json');
		const args = [SCRIPT, 'manifest', out, '--version', '1.2.3', '--base-url', BASE, '--out', json];
		// Without --require-all (the dry run) it writes what it has and names the gaps.
		execFileSync(process.execPath, args, { stdio: 'pipe' });
		assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(json, 'utf8')).platforms).sort(), [
			'darwin-aarch64', 'darwin-aarch64-app', 'darwin-x86_64', 'darwin-x86_64-app',
		]);
		fs.rmSync(json);
		// With it (a release) it writes nothing and exits 1.
		assert.throws(() => execFileSync(process.execPath, [...args, '--require-all'], { stdio: 'pipe' }), (e) => e.status === 1 && /no Windows updater bundle/.test(e.stderr));
		assert.equal(fs.existsSync(json), false);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
