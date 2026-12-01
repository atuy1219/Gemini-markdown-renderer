import { DESKTOP_RULE_ID, buildDesktopDnrRule, isMobileUserAgent } from './mobile-ua.mjs';

let syncChain = Promise.resolve();

async function isMobilePlatform() {
  try {
    const info = await chrome.runtime.getPlatformInfo();
    if (info?.os === 'android') return true;
  } catch {
    // Fall back to UA inspection when getPlatformInfo is unavailable.
  }
  return isMobileUserAgent(navigator.userAgent, navigator.userAgentData);
}

function syncDesktopUaRule() {
  syncChain = syncChain.then(async () => {
    if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
    const mobile = await isMobilePlatform();
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [DESKTOP_RULE_ID],
      addRules: mobile ? [buildDesktopDnrRule(navigator.userAgent)] : [],
    });
  }).catch(err => {
    console.warn('[GMR] Failed to sync desktop UA rule:', err);
  });
  return syncChain;
}

chrome.runtime.onInstalled.addListener(() => {
  syncDesktopUaRule();
});

chrome.runtime.onStartup.addListener(() => {
  syncDesktopUaRule();
});

syncDesktopUaRule();
