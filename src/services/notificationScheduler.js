// Планировщик всех локальных уведомлений приложения.
// Единая точка: аят дня, хадис дня, пятница («Аль-Кахф»), время намаза, «Не пропустили?».
// Расписание строит чистая функция notificationPlan.js; здесь — работа с expo-notifications.
//
// Уведомления расписываются на несколько дней вперёд (лимит iOS — 64), поэтому
// rescheduleAll() вызывается при каждом запуске, при возврате в приложение и при
// смене настроек (уведомлений, города, метода, поправок времени).

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildNotificationPlan, mergeNotifSettings } from './notificationPlan';
import { getPrayerTimes, loadPrayerContext, formatTime, PRAYER_NAMES_RU } from './prayerService';
import { getDailyAyat } from '../data/quran';
import { getDailyHadith } from '../data/hadiths';

export const NOTIF_SETTINGS_KEY = '@nur_app/notif_settings_v1';
const ANDROID_CHANNEL = 'reminders';
const isWeb = Platform.OS === 'web';

if (!isWeb) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function loadNotifSettings() {
  try {
    const raw = await AsyncStorage.getItem(NOTIF_SETTINGS_KEY);
    return mergeNotifSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return mergeNotifSettings(null);
  }
}

export async function saveNotifSettings(next) {
  const merged = mergeNotifSettings(next);
  try {
    await AsyncStorage.setItem(NOTIF_SETTINGS_KEY, JSON.stringify(merged));
  } catch { /* ignore */ }
  return merged;
}

export async function getPermissionStatus() {
  if (isWeb) return 'unsupported';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
    return p.canAskAgain === false ? 'blocked' : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

export async function requestPermission() {
  if (isWeb) return false;
  const status = await getPermissionStatus();
  if (status === 'granted') return true;
  try {
    const req = await Notifications.requestPermissionsAsync();
    return !!req.granted;
  } catch {
    return false;
  }
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
      name: 'Напоминания',
      importance: Notifications.AndroidImportance.HIGH,
    });
  } catch { /* ignore */ }
}

async function doReschedule() {
  if ((await getPermissionStatus()) !== 'granted') return { scheduled: 0 };
  await ensureAndroidChannel();

  const [settings, ctx] = await Promise.all([loadNotifSettings(), loadPrayerContext()]);
  const { dated, weekly } = buildNotificationPlan({
    now: new Date(),
    settings,
    deps: {
      getTimesForDate: (date) => getPrayerTimes({
        latitude: ctx.latitude, longitude: ctx.longitude, date, method: ctx.method, madhab: ctx.madhab,
      }),
      getAyat: getDailyAyat,
      getHadith: getDailyHadith,
      formatTime: (d) => formatTime(d, ctx.tz),
      prayerNames: PRAYER_NAMES_RU,
      city: ctx.city,
    },
  });

  // Все уведомления приложения ставит только этот планировщик — пересоздаём целиком
  await Notifications.cancelAllScheduledNotificationsAsync();

  const channel = Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL } : {};
  let scheduled = 0;
  for (const it of dated) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: it.id,
        content: { title: it.title, body: it.body, data: it.data, sound: 'default' },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: it.date, ...channel },
      });
      scheduled++;
    } catch { /* ignore one bad item */ }
  }
  for (const it of weekly) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: it.id,
        content: { title: it.title, body: it.body, data: it.data, sound: 'default' },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: it.weekday, hour: it.hour, minute: it.minute, ...channel,
        },
      });
      scheduled++;
    } catch { /* ignore */ }
  }
  return { scheduled };
}

// Повторные вызовы во время работы склеиваются в один дополнительный проход
let running = null;
let again = false;
export function rescheduleAll() {
  if (isWeb) return Promise.resolve({ scheduled: 0 });
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let result = { scheduled: 0 };
    do {
      again = false;
      try { result = await doReschedule(); } catch { /* ignore */ }
    } while (again);
    return result;
  })().finally(() => { running = null; });
  return running;
}

// Куда вести по нажатию на уведомление — в notificationPlan.js (чистая функция, покрыта тестами)
export { routeForNotification } from './notificationPlan';
