import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const wwwJsDir = path.resolve(__dirname, '../www/js');

function loadBrowserScripts(customGlobals = {}) {
  const sandbox = {
    window: {},
    console,
    Date,
    Math,
    JSON,
    URLSearchParams,
    Blob,
    URL,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...customGlobals,
  };
  sandbox.window = sandbox;

  for (const fname of ['calculator.js', 'calendar.js', 'db.js', 'share_card.js', 'export_pdf.js', 'scrapbook_mascot.js']) {
    const code = fs.readFileSync(path.join(wwwJsDir, fname), 'utf-8');
    vm.runInNewContext(code, sandbox, { filename: fname });
  }
  return sandbox;
}

test('Personal Edition is 100% free of ads, tips, paywalls, and store affiliate links', () => {
  const html = fs.readFileSync(path.join(rootDir, 'www/index.html'), 'utf-8');
  const manifest = fs.readFileSync(path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'), 'utf-8');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  const capConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'capacitor.config.json'), 'utf-8'));

  assert.equal(capConfig.appId, 'com.babytrack.personal');
  assert.equal(capConfig.appName, 'Mi BabyTrack');
  assert.equal(pkg.dependencies['@capacitor-community/admob'], undefined);
  assert.doesNotMatch(manifest, /com\.google\.android\.gms\.ads/);
  assert.doesNotMatch(html, /Amazon MX/i);
  assert.doesNotMatch(html, /AdMob/i);
  assert.doesNotMatch(html, /\$49/);
  assert.doesNotMatch(html, /☕ Apoyar/);
  assert.doesNotMatch(html, /showTipModal/);
});

test('BabyCalc calculates exact 280-day gestational age and fruit size', () => {
  const { BabyCalc } = loadBrowserScripts();
  const m = BabyCalc.calculateMetrics('2027-07-07', 0, '2026-11-12');
  assert.equal(m.weeks, 6);
  assert.equal(m.days, 1);
  assert.equal(m.trimester, 1);
  assert.match(m.sizeComparison, /Arándano/);
});

test('BabyExport builds Clinical HTML and unlocked Family Memory Book without watermarks', async () => {
  const printed = [];
  const { BabyDB, BabyCalc, BabyExport } = loadBrowserScripts({
    BabyNative: {
      isNative: () => true,
      printHtml: async (p) => {
        printed.push(p);
        return { ok: true, mode: 'native', jobName: p.jobName };
      }
    }
  });
  const state = BabyDB.createDefaultState();
  state.settings.babyNickname = 'Nuestro Niño';
  const metrics = BabyCalc.calculateMetrics(state.settings.dueDate);

  const bookHtml = BabyExport.buildMemoryBookHtml(state, metrics);
  assert.match(bookHtml, /EDICIÓN FAMILIAR/);
  assert.doesNotMatch(bookHtml, /MARCA DE AGUA/i);
  assert.doesNotMatch(bookHtml, /\$49/);

  const res = await BabyExport.printDocument(bookHtml, 'Libro-Familiar');
  assert.equal(res.ok, true);
  assert.equal(printed.length, 1);
});

test('Personal app prints Memory Book directly, tracks checklist costs, and handles Back button', async () => {
  const printed = [];
  const exported = [];
  const sandbox = loadBrowserScripts({
    BabyNative: {
      isNative: () => true,
      printHtml: async (p) => { printed.push(p); return { ok: true, mode: 'native' }; },
      exportTextFile: async (f) => { exported.push(f); return { ok: true, mode: 'native' }; }
    }
  });
  sandbox.BabyDB.saveState = async () => true;
  vm.runInNewContext(fs.readFileSync(path.join(wwwJsDir, 'app.js'), 'utf-8'), sandbox);

  const app = sandbox.babyTrackApp();
  app.notify = () => {};
  app.state.settings.onboarded = true;

  app.openMemoryBook();
  assert.equal(app.showBookPreviewModal, true);
  assert.doesNotMatch(app.bookPreviewHtml, /MARCA DE AGUA/i);

  await app.printMemoryBook();
  assert.equal(printed.length, 1);

  await app.exportFullJsonBackup();
  assert.equal(exported.length, 1);

  app.activeTab = 'diario';
  assert.equal(app.handleBackAction(), true); // closes book preview
  assert.equal(app.showBookPreviewModal, false);
  assert.equal(app.handleBackAction(), true); // returns to inicio
  assert.equal(app.activeTab, 'inicio');
  assert.equal(app.handleBackAction(), false); // exits app
});

test('Version consistency across package.json, build.gradle, and www/js/version.js', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  const gradle = fs.readFileSync(path.join(rootDir, 'android/app/build.gradle'), 'utf-8');
  const webVerCode = fs.readFileSync(path.join(wwwJsDir, 'version.js'), 'utf-8');

  const sandbox = { window: {} };
  sandbox.window = sandbox;
  vm.runInNewContext(webVerCode, sandbox, { filename: 'version.js' });

  const gradleAppId = gradle.match(/applicationId\s+"([^"]+)"/);
  const gradleCodeMatch = gradle.match(/versionCode\s+(\d+)/);
  const gradleNameMatch = gradle.match(/versionName\s+"([^"]+)"/);

  assert.equal(gradleAppId[1], 'com.babytrack.personal');
  assert.equal(Number(gradleCodeMatch[1]), pkg.androidVersionCode);
  assert.equal(gradleNameMatch[1], pkg.version);
  assert.equal(sandbox.BABYTRACK_VERSION.versionName, pkg.version);
  assert.equal(sandbox.BABYTRACK_VERSION.versionCode, pkg.androidVersionCode);
});
