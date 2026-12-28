// Устарело: все уведомления теперь планирует notificationScheduler.js
// (аят/хадис дня, пятница, намазы, «Не пропустили?»). Файл оставлен для совместимости импортов.
export {
  requestPermission as requestPermissions,
  rescheduleAll,
} from './notificationScheduler';
