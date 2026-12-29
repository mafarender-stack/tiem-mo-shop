import type { SeasonId } from '../types';

export interface SeasonMeta {
  id: SeasonId;
  name: string;
  shortLabel: string;
  emoji: string;
  dateRangeVi: string;
  effectLabel: string;
}

export const SEASON_META: Record<SeasonId, SeasonMeta> = {
  christmas: {
    id: 'christmas',
    name: 'Giáng Sinh Tuyết Rơi',
    shortLabel: 'Giáng Sinh',
    emoji: '❄️',
    dateRangeVi: '01/12 – 28/12 (sau Noel 3 ngày tự tắt)',
    effectLabel: 'Tuyết rơi & sao lấp lánh',
  },
  new_year: {
    id: 'new_year',
    name: 'Đón Năm Mới',
    shortLabel: 'Năm Mới',
    emoji: '🎆',
    dateRangeVi: '29/12 – 14/01',
    effectLabel: 'Pháo hoa & ruy-băng vàng',
  },
  spring: {
    id: 'spring',
    name: 'Mùa Xuân Hoa Đào',
    shortLabel: 'Mùa Xuân',
    emoji: '🌸',
    dateRangeVi: '15/01 – 31/03',
    effectLabel: 'Cánh hoa đào bay nhẹ',
  },
  summer: {
    id: 'summer',
    name: 'Mùa Hè Nắng Nhẹ',
    shortLabel: 'Mùa Hè',
    emoji: '☀️',
    dateRangeVi: '01/04 – 31/08',
    effectLabel: 'Ánh nắng bokeh lung linh',
  },
  autumn: {
    id: 'autumn',
    name: 'Mùa Thu Seoul',
    shortLabel: 'Mùa Thu',
    emoji: '🍂',
    dateRangeVi: '01/09 – 30/11',
    effectLabel: 'Lá phong & ngân hạnh rơi',
  },
};

export const SEASON_ORDER: SeasonId[] = [
  'christmas',
  'new_year',
  'spring',
  'summer',
  'autumn',
];

export function getLocalDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}

/**
 * Kept as alias for backwards compatibility — now automatically uses each
 * visitor's local country/device timezone (Korea, Vietnam, Japan, US, etc.).
 */
export function getVietnamDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  return getLocalDateParts(now);
}

/**
 * Automatic seasonal schedule (visitor's local country/device timezone):
 * - Dec 1 .. Dec 28: christmas (automatically stops 3 days after Dec 25 -> Dec 29)
 * - Dec 29 .. Jan 14: new_year
 * - Jan 15 .. Mar 31: spring
 * - Apr 1 .. Aug 31: summer
 * - Sep 1 .. Nov 30: autumn
 */
export function getAutoSeason(now = new Date()): SeasonId {
  const { month, day } = getLocalDateParts(now);
  if (month === 12 && day <= 28) return 'christmas';
  if ((month === 12 && day >= 29) || (month === 1 && day <= 14)) return 'new_year';
  if ((month === 1 && day >= 15) || month === 2 || month === 3) return 'spring';
  if (month >= 4 && month <= 8) return 'summer';
  return 'autumn';
}

export function getSeasonBannerText(season: SeasonId, now = new Date()): string {
  const { month, day } = getLocalDateParts(now);

  if (season === 'christmas') {
    if (month === 12 && day < 25) {
      const daysLeft = 25 - day;
      return `Giáng Sinh cùng AIN · Còn ${daysLeft} ngày đến Noel`;
    }
    return 'Giáng Sinh An Lành cùng AIN · Pick quà Hàn lung linh';
  }

  if (season === 'new_year') {
    if (month === 12 && day >= 29) {
      const daysLeft = 32 - day;
      return `Đếm ngược năm mới cùng AIN · Còn ${daysLeft} ngày sang năm mới`;
    }
    return 'Chúc Mừng Năm Mới cùng AIN · Khởi đầu ngọt ngào';
  }

  if (season === 'spring') {
    return 'Mùa Xuân Hoa Đào · Săn đồ xinh chuẩn Hàn cùng AIN';
  }

  if (season === 'summer') {
    return 'Mùa Hè Nắng Nhẹ · Đồ xinh tươi mát từ Hàn Quốc';
  }

  return 'Mùa Thu Seoul · Gió dịu nhẹ & quà xinh chính hãng';
}
