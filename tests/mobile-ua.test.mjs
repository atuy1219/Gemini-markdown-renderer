import test from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_RULE_ID, buildDesktopDnrRule, buildDesktopUaInfo, isMobileUserAgent } from '../src/mobile-ua.mjs';

test('isMobileUserAgent detects Android / Mobile UA and userAgentData.mobile', () => {
  const androidUa = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.7049.38 Mobile Safari/537.36';
  const desktopUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';
  assert.equal(isMobileUserAgent(androidUa), true);
  assert.equal(isMobileUserAgent(desktopUa), false);
  assert.equal(isMobileUserAgent(desktopUa, { mobile: true }), true);
  assert.equal(isMobileUserAgent(desktopUa, { mobile: false }), false);
});

test('buildDesktopUaInfo preserves Chrome version and strips mobile tokens', () => {
  const androidUa = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.7151.40 Mobile Safari/537.36';
  const info = buildDesktopUaInfo(androidUa);
  assert.equal(info.chromeVersion, '137.0.7151.40');
  assert.equal(info.major, '137');
  assert.equal(info.mobile, false);
  assert.equal(info.platform, 'Linux');
  assert.match(info.userAgent, /X11; Linux x86_64/);
  assert.match(info.userAgent, /Chrome\/137\.0\.7151\.40/);
  assert.doesNotMatch(info.userAgent, /Android|Mobile/);
});

test('buildDesktopUaInfo falls back when Chrome version is absent', () => {
  const info = buildDesktopUaInfo('CustomMobileAgent/1.0 Mobile');
  assert.match(info.chromeVersion, /^\d+\.\d+\.\d+\.\d+$/);
  assert.match(info.secChUa, /"Chromium";v="/);
});

test('buildDesktopDnrRule targets only gemini.google.com and sets desktop headers', () => {
  const rule = buildDesktopDnrRule('Mozilla/5.0 (Linux; Android 15) Chrome/135.0.0.0 Mobile Safari/537.36');
  assert.equal(rule.id, DESKTOP_RULE_ID);
  assert.equal(rule.action.type, 'modifyHeaders');
  assert.equal(rule.condition.urlFilter, '||gemini.google.com/');
  assert.deepEqual(rule.condition.resourceTypes, ['main_frame', 'sub_frame', 'xmlhttprequest']);
  const headers = Object.fromEntries(rule.action.requestHeaders.map(h => [h.header, h.value]));
  assert.equal(headers['Sec-CH-UA-Mobile'], '?0');
  assert.equal(headers['Sec-CH-UA-Platform'], '"Linux"');
  assert.match(headers['User-Agent'], /X11; Linux x86_64.*Chrome\/135\.0\.0\.0/);
});
