// Настройки уведомлений: аят дня, хадис дня, пятница («Аль-Кахф»),
// время намаза и «Не пропустили?» (за 30 минут до конца времени намаза).
// Все изменения сохраняются сразу и перепланируют уведомления.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity, Linking, Platform, AppState,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import Screen from '../../components/Screen';
import DetailHeader from '../../components/DetailHeader';
import IconText from '../../components/IconText';
import { spacing, typography, radii } from '../../constants/theme';
import { useTheme } from '../../store/themeStore';
import { PRAYER_NAMES_RU } from '../../services/prayerService';
import {
  loadNotifSettings, saveNotifSettings, rescheduleAll, getPermissionStatus, requestPermission,
} from '../../services/notificationScheduler';
import { PRAYER_KEYS, CHECK_BEFORE_MIN, mergeNotifSettings } from '../../services/notificationPlan';
import { notify } from '../../utils/dialogs';

const pad = (n) => String(n).padStart(2, '0');

function TimeStepper({ hour, minute, onChange, disabled, styles }) {
  // Шаг: час ±1, минуты ±5 (с переходом через час)
  const shift = (deltaMin) => {
    let total = (hour * 60 + minute + deltaMin + 24 * 60) % (24 * 60);
    total = Math.round(total / 5) * 5 % (24 * 60);
    onChange(Math.floor(total / 60), total % 60);
  };
  const Btn = ({ label, delta, a11y }) => (
    <TouchableOpacity
      onPress={() => shift(delta)}
      disabled={disabled}
      style={[styles.stepBtn, disabled && { opacity: 0.35 }]}
      accessibilityRole="button"
      accessibilityLabel={a11y}
    >
      <Text style={styles.stepText}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={[styles.timeRow, disabled && { opacity: 0.5 }]}>
      <Text style={styles.timeLabel}>Время</Text>
      <Btn label="−" delta={-60} a11y="На час раньше" />
      <Text style={styles.timePart}>{pad(hour)}</Text>
      <Btn label="+" delta={60} a11y="На час позже" />
      <Text style={styles.timeColon}>:</Text>
      <Btn label="−" delta={-5} a11y="На 5 минут раньше" />
      <Text style={styles.timePart}>{pad(minute)}</Text>
      <Btn label="+" delta={5} a11y="На 5 минут позже" />
    </View>
  );
}

export default function NotificationSettingsScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [settings, setSettings] = useState(() => mergeNotifSettings(null));
  const [loaded, setLoaded] = useState(false);
  const [perm, setPerm] = useState('undetermined');
  const saveTimer = useRef(null);

  const refreshPerm = () => getPermissionStatus().then(setPerm).catch(() => {});

  useEffect(() => {
    loadNotifSettings().then((s) => { setSettings(s); setLoaded(true); });
    refreshPerm();
    // Вернулись из «Настроек iPhone» — разрешение могло измениться
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refreshPerm(); });
    return () => {
      sub.remove();
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  // Сохраняем сразу, перепланируем с небольшой задержкой (быстрые нажатия −/+)
  const update = (mutator) => {
    setSettings((prev) => {
      const next = mergeNotifSettings(mutator(JSON.parse(JSON.stringify(prev))));
      saveNotifSettings(next).catch(() => {});
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => { rescheduleAll().catch(() => {}); }, 600);
      return next;
    });
  };

  const allow = async () => {
    const ok = await requestPermission();
    await refreshPerm();
    if (ok) rescheduleAll().catch(() => {});
    else notify('Уведомления', 'Разрешите уведомления для «Нур» в настройках телефона.');
  };

  const sendTest = async () => {
    if ((await getPermissionStatus()) !== 'granted') { allow(); return; }
    try {
      await Notifications.scheduleNotificationAsync({
        content: { title: 'Нур', body: 'Уведомления работают. Ассаляму аляйкум!', sound: 'default' },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 },
      });
      notify('Пробное уведомление', 'Придёт через 5 секунд. Можно свернуть приложение.');
    } catch {
      notify('Ошибка', 'Не удалось отправить пробное уведомление.');
    }
  };

  const sw = (value, onValueChange) => (
    <Switch
      value={value}
      onValueChange={onValueChange}
      trackColor={{ false: colors.border, true: colors.primary }}
      thumbColor="#fff"
      disabled={!loaded}
    />
  );

  const { ayat, hadith, kahf, prayers } = settings;

  return (
    <Screen padded={false}>
      <DetailHeader onBack={() => navigation.goBack()} pattern>
        <Text style={styles.title}>Уведомления</Text>
        <Text style={styles.subtitle}>Напоминания о намазах, аяте и хадисе дня</Text>
      </DetailHeader>

      <ScrollView contentContainerStyle={styles.body}>
        {Platform.OS === 'web' ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>Уведомления работают только в приложении на телефоне.</Text>
          </View>
        ) : perm !== 'granted' ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              {perm === 'blocked'
                ? 'Уведомления для «Нур» выключены в настройках телефона.'
                : 'Разрешите уведомления, чтобы получать напоминания.'}
            </Text>
            <TouchableOpacity
              onPress={perm === 'blocked' ? () => Linking.openSettings() : allow}
              style={styles.bannerBtn}
              accessibilityRole="button"
            >
              <Text style={styles.bannerBtnText}>
                {perm === 'blocked' ? 'Открыть настройки' : 'Разрешить'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Каждый день */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Каждый день</Text>

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <IconText icon="bookOpen" style={styles.rowTitle}>Аят дня</IconText>
              <Text style={styles.rowDesc}>Аят из Корана с переводом</Text>
            </View>
            {sw(ayat.enabled, (v) => update((s) => { s.ayat.enabled = v; return s; }))}
          </View>
          <TimeStepper
            hour={ayat.hour}
            minute={ayat.minute}
            disabled={!ayat.enabled}
            styles={styles}
            onChange={(h, m) => update((s) => { s.ayat.hour = h; s.ayat.minute = m; return s; })}
          />

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <IconText icon="scroll" style={styles.rowTitle}>Хадис дня</IconText>
              <Text style={styles.rowDesc}>Тот же хадис, что на главной. Нажмите — откроется полностью</Text>
            </View>
            {sw(hadith.enabled, (v) => update((s) => { s.hadith.enabled = v; return s; }))}
          </View>
          <TimeStepper
            hour={hadith.hour}
            minute={hadith.minute}
            disabled={!hadith.enabled}
            styles={styles}
            onChange={(h, m) => update((s) => { s.hadith.hour = h; s.hadith.minute = m; return s; })}
          />
        </View>

        {/* Пятница */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Пятница</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <IconText icon="mosque" style={styles.rowTitle}>Сура «Аль-Кахф»</IconText>
              <Text style={styles.rowDesc}>Напоминание прочитать суру. Нажмите — откроется сура</Text>
            </View>
            {sw(kahf.enabled, (v) => update((s) => { s.kahf.enabled = v; return s; }))}
          </View>
          <TimeStepper
            hour={kahf.hour}
            minute={kahf.minute}
            disabled={!kahf.enabled}
            styles={styles}
            onChange={(h, m) => update((s) => { s.kahf.hour = h; s.kahf.minute = m; return s; })}
          />
        </View>

        {/* Намазы */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Намазы</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <IconText icon="clock" style={styles.rowTitle}>Время намаза</IconText>
              <Text style={styles.rowDesc}>В момент наступления, с учётом города и поправок</Text>
            </View>
            {sw(prayers.enabled, (v) => update((s) => { s.prayers.enabled = v; return s; }))}
          </View>

          <View style={[styles.chips, !prayers.enabled && { opacity: 0.5 }]}>
            {PRAYER_KEYS.map((k) => {
              const on = prayers.which[k];
              return (
                <TouchableOpacity
                  key={k}
                  disabled={!prayers.enabled}
                  onPress={() => update((s) => { s.prayers.which[k] = !on; return s; })}
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{PRAYER_NAMES_RU[k]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.divider} />

          <View style={[styles.row, !prayers.enabled && { opacity: 0.5 }]}>
            <View style={{ flex: 1 }}>
              <IconText icon="alert" style={styles.rowTitle}>«Не пропустили?»</IconText>
              <Text style={styles.rowDesc}>
                За {CHECK_BEFORE_MIN} минут до конца времени намаза: Фаджр — до восхода, Зухр — до Асра,
                Аср — до Магриба, Магриб — до Иши
              </Text>
            </View>
            {sw(prayers.check && prayers.enabled, (v) => update((s) => { s.prayers.check = v; return s; }))}
          </View>

          <TouchableOpacity
            onPress={() => navigation.navigate('PrayerTimes')}
            style={styles.linkRow}
            accessibilityRole="button"
          >
            <Text style={styles.linkText}>Город, метод расчёта и корректировка времени →</Text>
          </TouchableOpacity>
        </View>

        {Platform.OS !== 'web' && (
          <TouchableOpacity onPress={sendTest} style={styles.testBtn} accessibilityRole="button">
            <IconText icon="bell" style={styles.testText}>Пробное уведомление</IconText>
          </TouchableOpacity>
        )}

        <Text style={styles.footnote}>
          Уведомления расписываются на несколько дней вперёд и обновляются каждый раз, когда вы открываете
          приложение. Если долго не открывать «Нур», напоминания о намазах могут прекратиться — просто
          откройте приложение.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  title: { ...typography.h1, color: '#fff' },
  subtitle: { ...typography.small, color: '#fff', opacity: 0.85, marginTop: 4 },
  body: { padding: spacing.lg, paddingBottom: spacing.xxxl },

  banner: {
    backgroundColor: colors.warning ? colors.warning + '22' : colors.surfaceAlt,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  bannerText: { ...typography.small, color: colors.textPrimary },
  bannerBtn: {
    alignSelf: 'flex-start', marginTop: spacing.sm, backgroundColor: colors.primary,
    paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: radii.md,
  },
  bannerBtnText: { ...typography.small, color: colors.textOnPrimary || '#fff', fontWeight: '700' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardLabel: {
    ...typography.caption, color: colors.textSecondary, fontWeight: '700',
    marginBottom: spacing.sm, textTransform: 'uppercase',
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm },
  rowTitle: { ...typography.bodyMedium, color: colors.textPrimary, fontWeight: '600' },
  rowDesc: { ...typography.small, color: colors.textSecondary, marginTop: 2, marginRight: spacing.sm },
  divider: { height: 1, backgroundColor: colors.divider, marginVertical: spacing.sm },

  timeRow: { flexDirection: 'row', alignItems: 'center', paddingBottom: spacing.xs },
  timeLabel: { ...typography.small, color: colors.textSecondary, flex: 1 },
  stepBtn: {
    width: 32, height: 32, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  stepText: { fontSize: 18, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
  timePart: { ...typography.bodyMedium, width: 30, textAlign: 'center', color: colors.textPrimary, fontWeight: '700' },
  timeColon: { ...typography.bodyMedium, color: colors.textPrimary, fontWeight: '700', marginHorizontal: 4 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.xs },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: radii.md, borderWidth: 1.5,
    borderColor: colors.border, marginRight: 8, marginBottom: 8,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...typography.small, color: colors.textSecondary, fontWeight: '600' },
  chipTextOn: { color: colors.textOnPrimary || '#fff' },

  linkRow: { paddingTop: spacing.sm },
  linkText: { ...typography.small, color: colors.primary, fontWeight: '600' },

  testBtn: {
    alignSelf: 'center', paddingVertical: 10, paddingHorizontal: spacing.lg,
    borderRadius: radii.md, borderWidth: 1.5, borderColor: colors.primary, marginBottom: spacing.lg,
  },
  testText: { ...typography.small, color: colors.primary, fontWeight: '700' },

  footnote: { ...typography.caption, color: colors.textMuted, lineHeight: 17, textAlign: 'center' },
});
