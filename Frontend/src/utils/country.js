/** The viewer's country (from the phone's region) for the X-Country header. A country set in
 * Feed Location settings wins on the server. */
import { NativeModules, Platform } from 'react-native';

let cached;

function regionOf(locale) {
  const m = /[-_]([A-Z]{2})(?:\b|[-_@.])/.exec(locale || '');
  return m ? m[1] : null;
}

export function deviceCountry() {
  if (cached !== undefined) return cached;
  let code = null;
  try {
    const native = Platform.OS === 'ios'
      ? NativeModules.SettingsManager?.settings?.AppleLocale
        || NativeModules.SettingsManager?.settings?.AppleLanguages?.[0]
      : NativeModules.I18nManager?.localeIdentifier;
    code = regionOf(native) || regionOf(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    code = null;
  }
  cached = code;
  return code;
}

export const countryHeader = () => {
  const c = deviceCountry();
  return c ? { 'X-Country': c } : {};
};

/** Country plus the phone's time zone, so the feed knows the viewer's hour (backend utils/ranker.py). */
export const placeHeaders = () => {
  let tz = null;
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { /* older engines */ }
  return { ...countryHeader(), ...(tz ? { 'X-Tz': tz } : {}) };
};
