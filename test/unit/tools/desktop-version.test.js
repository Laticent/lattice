// The desktop app's version comes from its release tag (desktop/scripts/version.mjs, plan
// #4024 slice D1). Every installer must accept it, and the MSI is the strictest.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPT = path.join(ROOT, 'desktop', 'scripts', 'version.mjs');
const load = () => import(SCRIPT);

test('a release tag gives its version', async () => {
	const { versionFromTag } = await load();
	assert.equal(versionFromTag('feybon-studio-desktop-v1.2.3'), '1.2.3');
	assert.equal(versionFromTag('feybon-studio-desktop-v0.1.0'), '0.1.0');
	assert.equal(versionFromTag('feybon-studio-desktop-v255.255.65535'), '255.255.65535');
});

test('a tag every installer cannot take is refused before the build', async () => {
	const { versionFromTag } = await load();
	for (const [tag, why] of [
		['v1.2.3', /must start with feybon-studio-desktop-v/],
		['feybon-studio-desktop-1.2.3', /must start with/],
		['feybon-studio-desktop-v1.2', /not X\.Y\.Z/],
		['feybon-studio-desktop-v1.2.3-beta', /no pre-release or build part/],
		['feybon-studio-desktop-v1.2.3-4', /no pre-release or build part/],
		['feybon-studio-desktop-v01.2.3', /not X\.Y\.Z/],
		['feybon-studio-desktop-v1.2.3+build', /not X\.Y\.Z/],
		['feybon-studio-desktop-v256.0.0', /major and minor up to 255/],
		['feybon-studio-desktop-v1.256.0', /major and minor up to 255/],
		['feybon-studio-desktop-v1.0.65536', /patch up to 65535/],
	]) {
		const got = versionFromTag(tag);
		assert.ok(got instanceof Error, `${tag} was accepted as ${got}`);
		assert.match(got.message, why, tag);
	}
});

test('the script stamps desktop/package.json, which tauri.conf.json reads', () => {
	const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop/src-tauri/tauri.conf.json'), 'utf8'));
	assert.equal(conf.version, '../package.json', 'tauri.conf.json must read its version from desktop/package.json');

	// Run a copy so the real package.json is never touched.
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-version-'));
	try {
		fs.mkdirSync(path.join(dir, 'scripts'));
		fs.mkdirSync(path.join(dir, 'src-tauri'));
		fs.copyFileSync(SCRIPT, path.join(dir, 'scripts', 'version.mjs'));
		fs.copyFileSync(path.join(path.dirname(SCRIPT), 'run-main.mjs'), path.join(dir, 'scripts', 'run-main.mjs'));
		const conf = path.join(dir, 'src-tauri', 'tauri.conf.json');
		const withKey = (pubkey) => fs.writeFileSync(conf, JSON.stringify({ plugins: { updater: { pubkey } } }));
		withKey('dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk=');
		const pkg = path.join(dir, 'package.json');
		fs.writeFileSync(pkg, '{\n  "name": "x",\n  "version": "0.1.0",\n  "private": true\n}\n');
		const run = (...args) => execFileSync(process.execPath, [path.join(dir, 'scripts', 'version.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GITHUB_REF_NAME: '' } });

		run('feybon-studio-desktop-v1.4.2');
		assert.equal(fs.readFileSync(pkg, 'utf8'), '{\n  "name": "x",\n  "version": "1.4.2",\n  "private": true\n}\n');
		run('--check', 'feybon-studio-desktop-v1.4.2');
		assert.throws(() => run('--check', 'feybon-studio-desktop-v1.4.3'), /the app is at 1\.4\.2, the tag names 1\.4\.3/);
		assert.throws(() => run('feybon-studio-desktop-v1.4.2-rc'), /no pre-release/);
		assert.equal(JSON.parse(fs.readFileSync(pkg, 'utf8')).version, '1.4.2', 'a refused tag writes nothing');
		execFileSync(process.execPath, [path.join(dir, 'scripts', 'version.mjs')], { stdio: 'pipe', env: { ...process.env, GITHUB_REF_NAME: 'feybon-studio-desktop-v1.5.0' } });
		assert.equal(JSON.parse(fs.readFileSync(pkg, 'utf8')).version, '1.5.0', 'GITHUB_REF_NAME is the tag in CI');

		// A release never starts with the placeholder key: its installs could not verify an update.
		withKey('OWNER_PUBLIC_KEY_PENDING');
		assert.throws(() => run('feybon-studio-desktop-v1.5.1'), /placeholder updater key/);
		assert.equal(JSON.parse(fs.readFileSync(pkg, 'utf8')).version, '1.5.0', 'a refused key writes nothing');
		run('--check', 'feybon-studio-desktop-v1.5.0');
		withKey('dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk=');

		// Run through a symlinked path (macOS's /var, a symlinked checkout): it must still stamp,
		// and still refuse, rather than skip its work and exit 0.
		const link = `${dir}-link`;
		fs.symlinkSync(dir, link, 'dir');
		try {
			execFileSync(process.execPath, [path.join(link, 'scripts', 'version.mjs'), 'feybon-studio-desktop-v1.6.0'], { stdio: 'pipe' });
			assert.equal(JSON.parse(fs.readFileSync(pkg, 'utf8')).version, '1.6.0', 'a symlinked path still stamps');
			assert.throws(() => execFileSync(process.execPath, [path.join(link, 'scripts', 'version.mjs'), 'feybon-studio-desktop-v1.6.0-beta'], { stdio: 'pipe' }), /no pre-release/);
		} finally {
			fs.rmSync(link, { force: true });
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('tauri.conf.json names the fixed release feed, never the repo-wide latest', async () => {
	// The repo's "latest" GitHub Release is the npm package; the app reads a fixed release.
	const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop/src-tauri/tauri.conf.json'), 'utf8'));
	assert.deepEqual(conf.plugins.updater.endpoints, ['https://github.com/Laticent/feybon/releases/download/feybon-studio-desktop-latest/latest.json']);
	const { updaterKeyProblem } = await load();
	assert.match(updaterKeyProblem({}), /no plugins\.updater\.pubkey/);
	assert.equal(updaterKeyProblem({ plugins: { updater: { pubkey: 'abc' } } }), null);
});
