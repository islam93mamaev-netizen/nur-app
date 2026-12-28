// Локальное вычисление времён намазов через библиотеку adhan.
// adhan-js — официальный JS-порт классических астрономических алгоритмов
// (Umm al-Qura, Muslim World League, ISNA, Egyptian и др.).
// https://github.com/batoulapps/adhan-js

import { CalculationMethod, Coordinates, PrayerTimes, Madhab, HighLatitudeRule } from 'adhan';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const METHODS = {
  MuslimWorldLeague: 'Muslim World League',
  Egyptian: 'Egyptian',
  Karachi: 'Karachi',
  UmmAlQura: 'Umm al-Qura',
  Dubai: 'Dubai',
  MoonsightingCommittee: 'Moonsighting Committee',
  NorthAmerica: 'North America (ISNA)',
  Kuwait: 'Kuwait',
  Qatar: 'Qatar',
  Singapore: 'Singapore',
  Tehran: 'Tehran',
  Turkey: 'Turkey',
};

function getMethodFn(name) {
  switch (name) {
    case 'Egyptian': return CalculationMethod.Egyptian();
    case 'Karachi': return CalculationMethod.Karachi();
    case 'UmmAlQura': return CalculationMethod.UmmAlQura();
    case 'Dubai': return CalculationMethod.Dubai();
    case 'MoonsightingCommittee': return CalculationMethod.MoonsightingCommittee();
    case 'NorthAmerica': return CalculationMethod.NorthAmerica();
    case 'Kuwait': return CalculationMethod.Kuwait();
    case 'Qatar': return CalculationMethod.Qatar();
    case 'Singapore': return CalculationMethod.Singapore();
    case 'Tehran': return CalculationMethod.Tehran();
    case 'Turkey': return CalculationMethod.Turkey();
    case 'MuslimWorldLeague':
    default: return CalculationMethod.MuslimWorldLeague();
  }
}

// ── Ручные поправки времени (минуты, −30…+30) ────────────────────────────────
// Подгонка под расписание местной мечети. Хранятся в модуле, поэтому применяются
// ВЕЗДЕ, где считается время (экран намазов, главная, Рамадан, уведомления),
// без передачи через каждый вызов. Загружаются при старте (loadPrayerOffsets в App.js).
export const OFFSET_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const OFFSET_LIMIT = 30;
const ZERO_OFFSETS = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
let prayerOffsets = { ...ZERO_OFFSETS };

function sanitizeOffsets(o) {
  const out = { ...ZERO_OFFSETS };
  for (const k of OFFSET_KEYS) {
    const n = Math.round(Number(o?.[k]) || 0);
    out[k] = Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, n));
  }
  return out;
}

export function getPrayerOffsets() {
  return { ...prayerOffsets };
}

export async function loadPrayerOffsets() {
  try {
    const raw = await AsyncStorage.getItem(PRAYER_STORAGE.OFFSETS);
    prayerOffsets = sanitizeOffsets(raw ? JSON.parse(raw) : null);
  } catch {
    prayerOffsets = { ...ZERO_OFFSETS };
  }
  return getPrayerOffsets();
}

export async function setPrayerOffsets(next) {
  prayerOffsets = sanitizeOffsets(next);
  try {
    await AsyncStorage.setItem(PRAYER_STORAGE.OFFSETS, JSON.stringify(prayerOffsets));
  } catch { /* ignore */ }
  return getPrayerOffsets();
}

// Возвращает объект с временами намазов на указанную дату.
// offsets — поправки в минутах; по умолчанию сохранённые пользователем.
export function getPrayerTimes({
  latitude,
  longitude,
  date = new Date(),
  method = 'MuslimWorldLeague',
  madhab = 'Shafi', // 'Shafi' | 'Hanafi'
  offsets = prayerOffsets,
}) {
  const coords = new Coordinates(latitude, longitude);
  const params = getMethodFn(method);
  params.madhab = madhab === 'Hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  params.highLatitudeRule = HighLatitudeRule.MiddleOfTheNight;
  params.adjustments = sanitizeOffsets(offsets);

  const times = new PrayerTimes(coords, date, params);

  return {
    fajr: times.fajr,
    sunrise: times.sunrise,
    dhuhr: times.dhuhr,
    asr: times.asr,
    maghrib: times.maghrib,
    isha: times.isha,
    nextPrayer: () => {
      const now = new Date();
      const order = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
      for (const k of order) {
        if (times[k] > now) return { name: k, time: times[k] };
      }
      return null;
    },
  };
}

export const PRAYER_NAMES_RU = {
  fajr: 'Фаджр',
  sunrise: 'Восход',
  dhuhr: 'Зухр',
  asr: 'Аср',
  maghrib: 'Магриб',
  isha: 'Иша',
};

// tz (необязательно) — часовой пояс IANA выбранного вручную города:
// время показывается по местному времени города, а не телефона.
// Если движок не знает этот пояс — показываем по времени устройства.
export function formatTime(date, tz) {
  if (!date) return '';
  const opts = { hour: '2-digit', minute: '2-digit' };
  if (tz) {
    try {
      return date.toLocaleTimeString('ru-RU', { ...opts, timeZone: tz });
    } catch { /* неизвестный пояс — fallback ниже */ }
  }
  return date.toLocaleTimeString('ru-RU', opts);
}

// Общие ключи AsyncStorage — используются экраном «Намазы» и виджетом на главной,
// чтобы настройки и последние координаты были едиными во всём приложении.
export const PRAYER_STORAGE = {
  // JSON: { latitude, longitude, city, tz?, cityId? } — tz/cityId есть у ручного выбора
  COORDS: '@nur_app/prayer_coords_v1',
  METHOD: '@nur_app/prayer_method_v1',   // строка из METHODS
  MADHAB: '@nur_app/prayer_madhab_v1',   // 'Shafi' | 'Hanafi'
  // 'auto' — по GPS (по умолчанию), 'manual' — город выбран вручную
  LOCATION_MODE: '@nur_app/prayer_location_mode_v1',
  // JSON: { fajr, sunrise, dhuhr, asr, maghrib, isha } — поправки в минутах
  OFFSETS: '@nur_app/prayer_offsets_v1',
};

// Все настройки расчёта из хранилища одним вызовом (для уведомлений и т.п.).
// Без сохранённых координат — Мекка.
export async function loadPrayerContext() {
  let saved = null;
  let method = 'MuslimWorldLeague';
  let madhab = 'Shafi';
  try {
    const [c, m, mz] = await Promise.all([
      AsyncStorage.getItem(PRAYER_STORAGE.COORDS),
      AsyncStorage.getItem(PRAYER_STORAGE.METHOD),
      AsyncStorage.getItem(PRAYER_STORAGE.MADHAB),
    ]);
    try { saved = c ? JSON.parse(c) : null; } catch { /* ignore */ }
    if (m && METHODS[m]) method = m;
    if (mz === 'Shafi' || mz === 'Hanafi') madhab = mz;
  } catch { /* ignore */ }
  const ok = saved && Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude);
  return {
    latitude: ok ? saved.latitude : MECCA_COORDS.latitude,
    longitude: ok ? saved.longitude : MECCA_COORDS.longitude,
    city: ok ? saved.city || '' : 'Мекка',
    tz: ok ? saved.tz : undefined,
    method,
    madhab,
  };
}

// Мекка — запасные координаты, когда геолокация недоступна.
export const MECCA_COORDS = { latitude: 21.4225, longitude: 39.8262 };

// Следующий намаз (без восхода — он не является намазом).
// Если все намазы сегодня прошли — возвращает завтрашний фаджр.
export function getNextPrayer({ latitude, longitude, method, madhab }) {
  const now = new Date();
  const today = getPrayerTimes({ latitude, longitude, method, madhab });
  const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  for (const k of order) {
    if (today[k] > now) return { name: k, time: today[k] };
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const t = getPrayerTimes({ latitude, longitude, date: tomorrow, method, madhab });
  return { name: 'fajr', time: t.fajr };
}
