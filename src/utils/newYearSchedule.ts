export type NewYearMode = 'idle' | 'prealert' | 'finale' | 'celebration';
export type NewYearKind = 'solar' | 'lunar';

export interface LocalTimezoneInfo {
  iana: string;
  offsetLabel: string;
  placeLabel: string;
  fullLabel: string;
}

export interface NewYearStatus {
  mode: NewYearMode;
  eventKey: string;
  kind: NewYearKind;
  year: number;
  eventLabel: string;
  headline: string;
  wishTitle: string;
  wishSubtitle: string;
  wishParagraphs: string[];
  targetMs: number;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  placeLabel: string;
  timezoneLabel: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Verified Tết Nguyên Đán / Seollal (Mùng 1) dates for 2027–2035.
 * Evaluated at exact 00:00:00 in the visitor's own local timezone!
 */
const LUNAR_NEW_YEAR_DATES: Array<{ year: number; dateIso: string; zodiac: string }> = [
  { year: 2027, dateIso: '2027-02-06', zodiac: 'Đinh Mùi' },
  { year: 2028, dateIso: '2028-01-26', zodiac: 'Mậu Thân' },
  { year: 2029, dateIso: '2029-02-13', zodiac: 'Kỷ Dậu' },
  { year: 2030, dateIso: '2030-02-02', zodiac: 'Canh Tuất' },
  { year: 2031, dateIso: '2031-01-23', zodiac: 'Tân Hợi' },
  { year: 2032, dateIso: '2032-02-11', zodiac: 'Nhâm Tý' },
  { year: 2033, dateIso: '2033-01-31', zodiac: 'Quý Sửu' },
  { year: 2034, dateIso: '2034-02-19', zodiac: 'Giáp Dần' },
  { year: 2035, dateIso: '2035-02-08', zodiac: 'Ất Mão' },
];

const PLACE_MAP: Record<string, string> = {
  'Asia/Ho_Chi_Minh': 'Việt Nam',
  'Asia/Saigon': 'Việt Nam',
  'Asia/Bangkok': 'Thái Lan',
  'Asia/Seoul': 'Hàn Quốc',
  'Asia/Tokyo': 'Nhật Bản',
  'Asia/Singapore': 'Singapore',
  'Asia/Taipei': 'Đài Loan',
  'Asia/Hong_Kong': 'Hồng Kông',
  'Asia/Shanghai': 'Trung Quốc',
  'Asia/Manila': 'Philippines',
  'Asia/Jakarta': 'Indonesia',
  'Asia/Kuala_Lumpur': 'Malaysia',
  'Australia/Sydney': 'Úc',
  'Australia/Melbourne': 'Úc',
  'Europe/London': 'Anh',
  'Europe/Paris': 'Pháp',
  'Europe/Berlin': 'Đức',
  'Europe/Amsterdam': 'Hà Lan',
  'America/New_York': 'Mỹ (NY)',
  'America/Chicago': 'Mỹ (CT)',
  'America/Denver': 'Mỹ (MT)',
  'America/Los_Angeles': 'Mỹ (LA)',
  'America/Toronto': 'Canada',
  'America/Vancouver': 'Canada',
};

/**
 * Automatically detects the visitor's local country/city timezone client-side (100% Zero-PII,
 * no IP lookup or GPS permission required).
 */
export function getLocalTimezoneInfo(nowMs: number = Date.now()): LocalTimezoneInfo {
  let iana = '';
  try {
    iana = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    iana = '';
  }

  const offsetMinutes = -new Date(nowMs).getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMinutes);
  const hh = Math.floor(absMin / 60);
  const mm = absMin % 60;
  const offsetLabel = mm > 0 ? `UTC${sign}${hh}:${String(mm).padStart(2, '0')}` : `UTC${sign}${hh}`;

  let placeLabel = PLACE_MAP[iana] || '';
  if (!placeLabel && iana) {
    const seg = iana.split('/').pop() || '';
    placeLabel = seg.replace(/_/g, ' ');
  }
  if (!placeLabel) {
    placeLabel = offsetLabel;
  }

  const fullLabel = placeLabel === offsetLabel ? offsetLabel : `${placeLabel} (${offsetLabel})`;
  return { iana, offsetLabel, placeLabel, fullLabel };
}

interface ScheduledEvent {
  eventKey: string;
  kind: NewYearKind;
  year: number;
  eventLabel: string;
  headline: string;
  wishTitle: string;
  wishSubtitle: string;
  wishParagraphs: string[];
  targetMs: number;
  countdownLeadMs: number;
  celebrationTailMs: number;
}

function buildSolarEvent(year: number): ScheduledEvent {
  return {
    eventKey: `solar-${year}`,
    kind: 'solar',
    year,
    eventLabel: `Năm Mới ${year}`,
    headline: `Sắp sang Năm Mới ${year}`,
    wishTitle: `Chúc Mừng Năm Mới ${year}!`,
    wishSubtitle: `Happy New Year ${year} · From Seoul, with love`,
    wishParagraphs: [
      `Cảm ơn bạn đã ghé góc nhỏ Hàn Quốc và tin tưởng để tụi mình gửi trao những món quà xinh xắn trong suốt năm qua.`,
      `Bước sang năm mới ${year}, chúc bạn luôn bình an, rạng rỡ, công việc hanh thông, ví tiền lúc nào cũng rủng rỉnh và nhận được thật nhiều yêu thương.`,
      `Từng chiếc hộp nơ và tấm bill store gốc từ Seoul vẫn luôn sẵn sàng đồng hành cùng bạn trong mọi dịp đặc biệt của năm ${year}!`,
    ],
    // Exact 00:00:00 Jan 1 in the visitor's own local timezone
    targetMs: new Date(year, 0, 1, 0, 0, 0, 0).getTime(),
    countdownLeadMs: 5 * 60 * 1000, // Ẩn toàn bộ! Chỉ báo chuông trước Giao Thừa 5 phút (23:55 -> 23:59:49)
    celebrationTailMs: 3 * DAY_MS, // Sáng hôm sau 01/01 -> 03/01 tự mở thẳng thư chúc mừng, KHÔNG đếm ngược
  };
}

function buildLunarEvent(entry: { year: number; dateIso: string; zodiac: string }): ScheduledEvent {
  const [y, m, d] = entry.dateIso.split('-').map((n) => parseInt(n, 10));
  return {
    eventKey: `lunar-${entry.year}`,
    kind: 'lunar',
    year: entry.year,
    eventLabel: `Tết ${entry.zodiac} ${entry.year}`,
    headline: `Đếm ngược Giao Thừa Tết ${entry.zodiac} ${entry.year}`,
    wishTitle: `Chúc Mừng Năm Mới ${entry.zodiac} ${entry.year}!`,
    wishSubtitle: `Xuân An Khang · Từ Seoul gửi trọn yêu thương về Việt Nam`,
    wishParagraphs: [
      `Một mùa xuân mới lại về! Cảm ơn bạn đã đồng hành và yêu mến những món đồ xinh từ Hàn Quốc của shop trong suốt một năm qua.`,
      `Nhân dịp Giao Thừa ${entry.zodiac} ${entry.year}, kính chúc bạn và gia đình một năm An Khang Thịnh Vượng, Vạn Sự Như Ý, sức khỏe dồi dào và luôn ngập tràn tiếng cười.`,
      `Nếu muốn chọn quà lì xì, mỹ phẩm hay đồ xinh đầu năm kèm thiệp viết tay 0đ, đừng ngần ngại nhắn cho tụi mình bất cứ lúc nào nha!`,
    ],
    // Exact 00:00:00 Mùng 1 / Seollal in the visitor's own local timezone
    targetMs: new Date(y, m - 1, d, 0, 0, 0, 0).getTime(),
    countdownLeadMs: 5 * 60 * 1000, // Chỉ báo chuông trước Giao Thừa 5 phút (23:55 -> 23:59:49)
    celebrationTailMs: 3 * DAY_MS, // Mùng 1 -> Mùng 3 mở thẳng thư chúc mừng, KHÔNG đếm ngược
  };
}

function splitRemaining(ms: number) {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds };
}

function toStatus(
  ev: ScheduledEvent,
  nowMs: number,
  mode: NewYearMode,
  tz: LocalTimezoneInfo,
): NewYearStatus {
  const remainingMs = Math.max(0, ev.targetMs - nowMs);
  const parts = splitRemaining(remainingMs);
  return {
    mode,
    eventKey: ev.eventKey,
    kind: ev.kind,
    year: ev.year,
    eventLabel: ev.eventLabel,
    headline: ev.headline,
    wishTitle: ev.wishTitle,
    wishSubtitle: ev.wishSubtitle,
    wishParagraphs: ev.wishParagraphs,
    targetMs: ev.targetMs,
    remainingMs,
    ...parts,
    placeLabel: tz.placeLabel,
    timezoneLabel: tz.fullLabel,
  };
}

export function getNewYearStatus(nowMs: number = Date.now()): NewYearStatus {
  const tz = getLocalTimezoneInfo(nowMs);
  const localYear = new Date(nowMs).getFullYear();

  const candidates: ScheduledEvent[] = [
    buildSolarEvent(localYear),
    buildSolarEvent(localYear + 1),
    ...LUNAR_NEW_YEAR_DATES.filter((x) => x.year === localYear || x.year === localYear + 1).map(buildLunarEvent),
  ];

  // 1. Highest priority: active finale (<= 10s left) or celebration window
  for (const ev of candidates) {
    const diff = ev.targetMs - nowMs;
    if (diff > 0 && diff <= 10_500) {
      return toStatus(ev, nowMs, 'finale', tz);
    }
    if (diff <= 0 && diff >= -ev.celebrationTailMs) {
      return toStatus(ev, nowMs, 'celebration', tz);
    }
  }

  // 2. Pre-midnight bell alert window (23:55:00 -> 23:59:49 local time ONLY)
  for (const ev of candidates) {
    const diff = ev.targetMs - nowMs;
    if (diff > 10_500 && diff <= ev.countdownLeadMs) {
      return toStatus(ev, nowMs, 'prealert', tz);
    }
  }

  // 3. Otherwise idle — expose nearest upcoming solar New Year for preview/testing
  const upcoming = buildSolarEvent(localYear + 1);
  return toStatus(upcoming, nowMs, 'idle', tz);
}

export function getPreviewSolarEvent(nowMs: number = Date.now()): NewYearStatus {
  const tz = getLocalTimezoneInfo(nowMs);
  const d = new Date(nowMs);
  const localYear = d.getFullYear();
  const nextYear = d.getMonth() === 0 && d.getDate() <= 3 ? localYear : localYear + 1;
  return toStatus(buildSolarEvent(nextYear), nowMs, 'celebration', tz);
}
