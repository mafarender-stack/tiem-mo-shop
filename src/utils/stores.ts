export interface StoreMeta {
  id: string;
  name: string;
  shortMark: string;
  bg: string;
  color: string;
  border: string;
  dot: string;
}

export const PRESET_STORES: Record<string, StoreMeta> = {
  daiso: {
    id: 'daiso',
    name: 'Daiso Korea',
    shortMark: 'D',
    bg: '#FFF0F2',
    color: '#C8102E',
    border: '#F7C9D0',
    dot: '#E60023',
  },
  oliveyoung: {
    id: 'oliveyoung',
    name: 'Olive Young',
    shortMark: 'OY',
    bg: '#F1F9E8',
    color: '#467418',
    border: '#CBE3B1',
    dot: '#7FB82D',
  },
  artbox: {
    id: 'artbox',
    name: 'ARTBOX',
    shortMark: 'AB',
    bg: '#FFF6E8',
    color: '#B45309',
    border: '#F7DAA9',
    dot: '#F59E0B',
  },
  lottemart: {
    id: 'lottemart',
    name: 'Lotte Mart',
    shortMark: 'L',
    bg: '#FEF0F1',
    color: '#B91C1C',
    border: '#F5C6CA',
    dot: '#DC2626',
  },
  emart: {
    id: 'emart',
    name: 'E-Mart',
    shortMark: 'e',
    bg: '#FFFBEB',
    color: '#92400E',
    border: '#FDE68A',
    dot: '#FBBF24',
  },
  clue: {
    id: 'clue',
    name: 'CLUE',
    shortMark: 'C',
    bg: '#F6F1FF',
    color: '#6D28D9',
    border: '#DDD6FE',
    dot: '#8B5CF6',
  },
  ost: {
    id: 'ost',
    name: 'O.S.T',
    shortMark: 'O',
    bg: '#EFF6FF',
    color: '#1D4ED8',
    border: '#BFDBFE',
    dot: '#3B82F6',
  },
  butter: {
    id: 'butter',
    name: 'Butter Shop',
    shortMark: 'B',
    bg: '#FFF8E1',
    color: '#A16207',
    border: '#FDE047',
    dot: '#EAB308',
  },
  musinsa: {
    id: 'musinsa',
    name: 'MUSINSA',
    shortMark: 'M',
    bg: '#F3F4F6',
    color: '#1F2937',
    border: '#D1D5DB',
    dot: '#111827',
  },
  spao: {
    id: 'spao',
    name: 'SPAO Korea',
    shortMark: 'SP',
    bg: '#EEF2FF',
    color: '#3730A3',
    border: '#C7D2FE',
    dot: '#4F46E5',
  },
};

export const ADMIN_STORE_OPTIONS: Array<{ id: string; label: string }> = Object.values(PRESET_STORES).map((s) => ({
  id: s.id,
  label: s.name,
}));

const CUSTOM_PALETTES = [
  { bg: '#FDF2F8', color: '#9D174D', border: '#FBCFE8', dot: '#DB2777' },
  { bg: '#EFF6FF', color: '#1E40AF', border: '#BFDBFE', dot: '#2563EB' },
  { bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0', dot: '#059669' },
  { bg: '#FFF7ED', color: '#9A3412', border: '#FED7AA', dot: '#EA580C' },
  { bg: '#F5F3FF', color: '#5B21B6', border: '#DDD6FE', dot: '#7C3AED' },
  { bg: '#F8FAFC', color: '#334155', border: '#CBD5E1', dot: '#475569' },
];

export function getStoreMeta(storeIdOrName: string): StoreMeta {
  const clean = String(storeIdOrName || '').trim();
  const key = clean.toLowerCase();
  if (PRESET_STORES[key]) return PRESET_STORES[key];

  // Also match by lowercase preset name in case someone typed "Olive Young" or "ARTBOX"
  const byName = Object.values(PRESET_STORES).find((m) => m.name.toLowerCase() === key);
  if (byName) return byName;

  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const palette = CUSTOM_PALETTES[hash % CUSTOM_PALETTES.length];
  const words = clean.split(/\s+/).filter(Boolean);
  const shortMark =
    words.length >= 2
      ? `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase() || 'KR';

  return {
    id: clean,
    name: clean,
    shortMark,
    ...palette,
  };
}
