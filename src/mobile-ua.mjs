export const DESKTOP_RULE_ID = 1001;
const FALLBACK_CHROME_VERSION = '136.0.0.0';

export function isMobileUserAgent(ua = '', uaData = null) {
  if (uaData && uaData.mobile === true) return true;
  return /Android|Mobile/i.test(String(ua || ''));
}

export function buildDesktopUaInfo(ua = '') {
  const match = String(ua || '').match(/Chrome\/(\d+(?:\.\d+)*)/);
  const chromeVersion = match ? match[1] : FALLBACK_CHROME_VERSION;
  const major = chromeVersion.split('.')[0];
  return {
    userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`,
    platform: 'Linux',
    navigatorPlatform: 'Linux x86_64',
    mobile: false,
    chromeVersion,
    major,
    secChUa: `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not.A/Brand";v="99"`,
  };
}

export function buildDesktopDnrRule(ua = '') {
  const info = buildDesktopUaInfo(ua);
  return {
    id: DESKTOP_RULE_ID,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { header: 'User-Agent', operation: 'set', value: info.userAgent },
        { header: 'Sec-CH-UA-Mobile', operation: 'set', value: '?0' },
        { header: 'Sec-CH-UA-Platform', operation: 'set', value: `"${info.platform}"` },
        { header: 'Sec-CH-UA', operation: 'set', value: info.secChUa },
      ],
    },
    condition: {
      urlFilter: '||gemini.google.com/',
      resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest'],
    },
  };
}
