// The iPhone app's keys follow Hush's theme (list item 81). The app's Keyboard plugin decides the keys' colour for the whole
// app (it replaces WebKit's own choice, which would follow the page's color-scheme), and without a style it follows the
// iPhone's own setting. So applyTheme (app/ui.js) also tells the plugin: DARK for Hush dark, LIGHT for Hush light, DEFAULT
// (the iPhone's own) for Auto. It runs at line 274, before appOnly()/natOk() exist, so the check is its own and guarded: a
// browser, or an app build without the plugin, gets no native call and no error. The style sheet's color-scheme rules are
// pinned by skin-d.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../../app/ui.js', import.meta.url), 'utf8');
const lift = (from, to) => { const a = ui.indexOf(from), b = ui.indexOf(to, a); assert.ok(a > 0 && b > a, `${from} … ${to} in app/ui.js`); return ui.slice(a, b); };
const THEME = lift('function applyTheme(){', '\napplyTheme();');

const KB = [{ name: 'Keyboard', methods: [{ name: 'setStyle' }] }];
// A page with a stored theme and a recording stand-in for the app. `Capacitor: null` is a browser.
const run = ({ theme, Capacitor } = {}) => {
  const calls = [], store = new Map(theme === undefined ? [] : [['hush:theme', theme]]);
  const C = Capacitor !== undefined ? Capacitor : { isNativePlatform: () => true, PluginHeaders: KB, nativePromise(p, m, o) { calls.push([p, m, o]); return Promise.resolve({}); } };
  const ls = { get: (k, d) => (store.has(k) ? store.get(k) : d), set: (k, v) => store.set(k, v) };
  const document = { documentElement: { dataset: {} } };
  const applyTheme = new Function('ls', 'document', 'window', THEME + '\nreturn applyTheme')(ls, document, C === null ? {} : { Capacitor: C });
  return { applyTheme, ls, calls, attr: () => document.documentElement.dataset.theme };
};

test('Hush dark, light and Auto each tell the app\'s keys: DARK, LIGHT, and the iPhone\'s own (DEFAULT)', () => {
  for (const [theme, attr, style] of [['dark', 'dark', 'DARK'], ['light', 'light', 'LIGHT'], ['system', undefined, 'DEFAULT'], [undefined, 'light', 'LIGHT'], ['blue', undefined, 'DEFAULT']]) {
    const t = run({ theme }); t.applyTheme();
    assert.equal(t.attr(), attr, `data-theme for ${theme}`);
    assert.deepEqual(t.calls, [['Keyboard', 'setStyle', { style }]], `the keys for ${theme}`);
  }
});

test('one call per apply: a change in Settings sends exactly one more, with the new style', () => {
  const t = run({ theme: 'light' }); t.applyTheme();
  t.ls.set('hush:theme', 'dark'); t.applyTheme();
  t.ls.set('hush:theme', 'system'); t.applyTheme();
  assert.deepEqual(t.calls.map((c) => c[2].style), ['LIGHT', 'DARK', 'DEFAULT']);
  assert.equal(t.attr(), undefined, 'Auto: no attribute, the style sheet follows the device');
});

test('a browser, or an app build without the plugin, gets no native call and no error; a plugin that throws or refuses is caught', async () => {
  const none = [];
  const rec = (o) => ({ nativePromise(p, m, a) { none.push([p, m, a]); return Promise.resolve({}); }, ...o });
  for (const [what, Capacitor] of [['a browser', null], ['Capacitor without isNativePlatform', rec({ PluginHeaders: KB })],
    ['the web build of Capacitor', rec({ isNativePlatform: () => false, PluginHeaders: KB })],
    ['an app build without the Keyboard plugin', rec({ isNativePlatform: () => true, PluginHeaders: [{ name: 'Haptics', methods: [] }] })],
    ['an app with no plugin list', rec({ isNativePlatform: () => true })]]) {
    const t = run({ theme: 'dark', Capacitor }); t.applyTheme();
    assert.equal(t.attr(), 'dark', what); assert.deepEqual(none, [], what);
  }
  const thrown = run({ theme: 'dark', Capacitor: { isNativePlatform: () => true, PluginHeaders: KB, nativePromise() { throw new Error('no bridge'); } } });
  thrown.applyTheme(); assert.equal(thrown.attr(), 'dark', 'the throw is caught: the page still boots at line 274');
  let unhandled = 0; const on = () => { unhandled++; };
  process.on('unhandledRejection', on);
  const refused = run({ theme: 'light', Capacitor: { isNativePlatform: () => true, PluginHeaders: KB, nativePromise: () => Promise.reject(new Error('not implemented')) } });
  refused.applyTheme(); await new Promise((r) => setTimeout(r, 20));
  process.off('unhandledRejection', on);
  assert.equal(refused.attr(), 'light'); assert.equal(unhandled, 0, 'a refusal is swallowed');
});

test('the source: the statement at line 274 and the Settings call are as they were; nothing declared later is used; the style is always named', () => {
  const lines = ui.split('\n'), at = lines.findIndex((l) => l.startsWith('function applyTheme(){'));
  assert.equal(at, 272, 'applyTheme is line 273');
  assert.equal(lines[273], 'applyTheme();', 'the frozen statement, line 274, byte for byte');
  assert.ok(ui.includes("segControl([['system','Auto'],['light','Light'],['dark','Dark']],ls.get('hush:theme','light'),v=>{ls.set('hush:theme',v);applyTheme()})"), 'the Appearance control');
  assert.equal(ui.split('applyTheme(').length - 1, 3, 'three mentions: the function, line 274, Settings');
  assert.doesNotMatch(THEME.split(' // ')[0], /appOnly|natOk/, 'the code, without its comment: both are consts declared far below line 274: a call there would stop the page');
  assert.match(THEME, /nativePromise\('Keyboard','setStyle',\{style:t==='dark'\?'DARK':t==='light'\?'LIGHT':'DEFAULT'\}\)\.catch\(/, 'an explicit style every time: the plugin takes a missing one as LIGHT');
  assert.match(THEME, /try\{[^\n]*isNativePlatform\(\)[^\n]*PluginHeaders[^\n]*p\.name==='Keyboard'[^\n]*\}catch\{\}\}(?: \/\/[^\n]*)?$/, 'guarded and caught');
  assert.equal(THEME.split('\n').length, 1, 'still one line, so line 274 stays line 274');
});
