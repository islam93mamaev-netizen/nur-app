// Построение расписания уведомлений — чистая функция без React Native,
// чтобы её можно было проверять тестами (scripts/test.js).
// Ставит в систему расписание notificationScheduler.js.

// iOS хранит не больше 64 запланированных уведомлений на приложение.
// Оставляем запас: 1 место под еженедельное напоминание о «Аль-Кахф».
export const MAX_DATED = 62;
export const DAYS_AHEAD = 7;

export const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

// Когда заканчивается время намаза (для напоминания «не пропустили?»).
// У Иши конец — Фаджр следующего дня, ночное напоминание никому не нужно: не ставим.
const PRAYER_END = { fajr: 'sunrise', dhuhr: 'asr', asr: 'maghrib', maghrib: 'isha' };

export const CHECK_BEFORE_MIN = 30;

export const DEFAULT_NOTIF_SETTINGS = {
  ayat: { enabled: true, hour: 11, minute: 0 },
  hadith: { enabled: true, hour: 13, minute: 0 },
  kahf: { enabled: true, hour: 12, minute: 0 },
  prayers: {
    enabled: true,
    // какие намазы напоминать в момент наступления
    which: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
    // «Не пропустили?» — за 30 минут до конца времени намаза (по умолчанию выключено,
    // пользователь включает сам в «Уведомлениях»)
    check: false,
  },
};

// Слияние сохранённых настроек с дефолтами (новые поля появляются сами)
export function mergeNotifSettings(saved) {
  const d = DEFAULT_NOTIF_SETTINGS;
  const s = saved && typeof saved === 'object' ? saved : {};
  const pick = (key) => ({ ...d[key], ...(s[key] || {}) });
  return {
    ayat: pick('ayat'),
    hadith: pick('hadith'),
    kahf: pick('kahf'),
    prayers: {
      ...d.prayers,
      ...(s.prayers || {}),
      which: { ...d.prayers.which, ...((s.prayers && s.prayers.which) || {}) },
    },
  };
}

function truncate(text, n = 140) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

function atTime(day, hour, minute) {
  const d = new Date(day);
  d.setHours(hour, minute, 0, 0);
  return d;
}

// deps:
//   getTimesForDate(date) → { fajr, sunrise, dhuhr, asr, maghrib, isha } (Date)
//   getAyat(date) → { ru, ref }
//   getHadith(date) → { id, title, text }
//   formatTime(date) → 'HH:MM'
//   prayerNames — { fajr: 'Фаджр', ... , sunrise: 'Восход' }
//   city — строка для текста уведомления
// Возвращает { dated: [...], weekly: [...] }, dated отсортированы и обрезаны до MAX_DATED.
export function buildNotificationPlan({ now = new Date(), settings, deps }) {
  const s = mergeNotifSettings(settings);
  const { getTimesForDate, getAyat, getHadith, formatTime, prayerNames, city } = deps;
  const items = [];

  for (let i = 0; i < DAYS_AHEAD; i++) {
    const day = new Date(now);
    day.setDate(day.getDate() + i);
    day.setHours(12, 0, 0, 0); // полдень — безопасно для смены дат и часовых поясов

    if (s.ayat.enabled && getAyat) {
      const a = getAyat(day);
      items.push({
        id: `ayat-${i}`,
        date: atTime(day, s.ayat.hour, s.ayat.minute),
        title: 'Аят дня',
        body: truncate(`${a.ru}${a.ref ? ` (${a.ref})` : ''}`),
        data: { type: 'ayat' },
      });
    }

    if (s.hadith.enabled && getHadith) {
      const h = getHadith(day);
      items.push({
        id: `hadith-${i}`,
        date: atTime(day, s.hadith.hour, s.hadith.minute),
        title: `Хадис дня: ${h.title}`,
        body: truncate(h.text),
        data: { type: 'hadith', hadithId: h.id },
      });
    }

    if (s.prayers.enabled && getTimesForDate) {
      let t = null;
      try { t = getTimesForDate(day); } catch { t = null; }
      if (t) {
        for (const key of PRAYER_KEYS) {
          if (!s.prayers.which[key] || !(t[key] instanceof Date)) continue;
          const where = city ? ` · ${city}` : '';
          items.push({
            id: `prayer-${key}-${i}`,
            date: t[key],
            title: `Время намаза: ${prayerNames[key]}`,
            body: `${formatTime(t[key])}${where}`,
            data: { type: 'prayer', key },
          });
          const endKey = PRAYER_END[key];
          if (s.prayers.check && endKey && t[endKey] instanceof Date) {
            const at = new Date(t[endKey].getTime() - CHECK_BEFORE_MIN * 60000);
            if (at > t[key]) {
              items.push({
                id: `check-${key}-${i}`,
                date: at,
                title: `Не пропустили ${prayerNames[key]}?`,
                body: endKey === 'sunrise'
                  ? `Через ${CHECK_BEFORE_MIN} минут восход — время Фаджра заканчивается.`
                  : `Через ${CHECK_BEFORE_MIN} минут наступит ${prayerNames[endKey]}.`,
                data: { type: 'prayer-check', key },
              });
            }
          }
        }
      }
    }
  }

  const dated = items
    .filter((it) => it.date instanceof Date && !isNaN(it.date) && it.date > now)
    .sort((a, b) => a.date - b.date)
    .slice(0, MAX_DATED);

  const weekly = [];
  if (s.kahf.enabled) {
    weekly.push({
      id: 'kahf-weekly',
      weekday: 6, // expo-notifications: 1 — воскресенье … 6 — пятница
      hour: s.kahf.hour,
      minute: s.kahf.minute,
      title: 'Пятница — сура «Аль-Кахф»',
      body: 'Сунна — читать суру «Аль-Кахф» в пятницу. Нажмите, чтобы открыть.',
      data: { type: 'surah', surahId: 18 },
    });
  }

  return { dated, weekly };
}

// Куда вести по нажатию на уведомление: { route, params } или null
export function routeForNotification(data) {
  if (!data || typeof data !== 'object') return null;
  switch (data.type) {
    case 'hadith':
      return data.hadithId != null ? { route: 'HadithDetail', params: { hadithId: data.hadithId } } : null;
    case 'surah':
      return { route: 'Surah', params: { surahId: data.surahId || 18 } };
    case 'prayer':
    case 'prayer-check':
      return { route: 'PrayerTimes', params: undefined };
    case 'ayat':
      return { route: 'Main', params: { screen: 'Home' } };
    default:
      return null;
  }
}
