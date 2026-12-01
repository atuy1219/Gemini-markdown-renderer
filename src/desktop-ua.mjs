import { buildDesktopUaInfo, isMobileUserAgent } from './mobile-ua.mjs';

(() => {
  if (!isMobileUserAgent(navigator.userAgent, navigator.userAgentData)) return;

  const info = buildDesktopUaInfo(navigator.userAgent);
  const defineNavProp = (prop, value) => {
    try {
      Object.defineProperty(Navigator.prototype, prop, {
        configurable: true,
        enumerable: true,
        get: () => value,
      });
    } catch {
      try {
        Object.defineProperty(navigator, prop, {
          configurable: true,
          enumerable: true,
          get: () => value,
        });
      } catch {
        // Ignore read-only environments.
      }
    }
  };

  defineNavProp('userAgent', info.userAgent);
  defineNavProp('platform', info.navigatorPlatform);

  const origUaData = navigator.userAgentData;
  if (origUaData) {
    const brands = Array.isArray(origUaData.brands)
      ? origUaData.brands
      : [
          { brand: 'Chromium', version: info.major },
          { brand: 'Google Chrome', version: info.major },
          { brand: 'Not.A/Brand', version: '99' },
        ];
    const patchedUaData = {
      brands,
      mobile: false,
      platform: info.platform,
      getHighEntropyValues: async (hints) => {
        const base = typeof origUaData.getHighEntropyValues === 'function'
          ? await origUaData.getHighEntropyValues(hints).catch(() => ({}))
          : {};
        return {
          ...base,
          brands,
          mobile: false,
          platform: info.platform,
        };
      },
      toJSON: () => ({ brands, mobile: false, platform: info.platform }),
    };
    defineNavProp('userAgentData', patchedUaData);
  }
})();
