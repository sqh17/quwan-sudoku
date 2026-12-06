/**
 * 主题色板 —— 对齐规格书 §2.5
 *
 * 4 套主题，字段固定。新增主题必须提供全部 12 个字段。
 */

export type ThemeId = 'paper' | 'white' | 'dark' | 'wood';

export interface Theme {
  id: ThemeId;
  name: string;
  bg: string;
  surface: string;
  cell: string;
  line: string;
  lineBold: string;
  textGiven: string;
  textUser: string;
  hlRow: string;
  hlSame: string;
  sel: string;
  err: string;
  btn: string;
}

export const THEMES: Record<ThemeId, Theme> = {
  paper: {
    id: 'paper',
    name: '护眼羊皮纸',
    bg: '#F5EFE0',
    surface: '#FFFBF0',
    cell: '#FFFDF7',
    line: '#D8C9A8',
    lineBold: '#8B7355',
    textGiven: '#3A3226',
    textUser: '#B5651D',
    hlRow: '#EFE3C8',
    hlSame: '#E8D9B8',
    sel: '#D4A96A',
    err: '#C0392B',
    btn: '#E8D9B8',
  },
  white: {
    id: 'white',
    name: '极简白',
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    cell: '#FCFCFC',
    line: '#E6E6E6',
    lineBold: '#BDBDBD',
    textGiven: '#1A1A1A',
    textUser: '#1565C0',
    hlRow: '#F0F4F8',
    hlSame: '#E3F2FD',
    sel: '#90CAF9',
    err: '#D32F2F',
    btn: '#EEEEEE',
  },
  dark: {
    id: 'dark',
    name: '暗夜护眼',
    bg: '#121212',
    surface: '#1A1A1A',
    cell: '#1E1E1E',
    line: '#2E2E2E',
    lineBold: '#4A4A4A',
    textGiven: '#E6E6E6',
    textUser: '#64B5F6',
    hlRow: '#22282C',
    hlSame: '#263238',
    sel: '#1E88E5',
    err: '#EF5350',
    btn: '#2A2A2A',
  },
  wood: {
    id: 'wood',
    name: '柔和原木',
    bg: '#F0E0C8',
    surface: '#FAF0DC',
    cell: '#FFF8E8',
    line: '#D4B896',
    lineBold: '#A07850',
    textGiven: '#4A3520',
    textUser: '#8B4513',
    hlRow: '#E8D4B0',
    hlSame: '#E0C89A',
    sel: '#C89460',
    err: '#B33A2B',
    btn: '#E8D4B0',
  },
};

export const DEFAULT_THEME: ThemeId = 'paper';
export const FREE_THEMES: ThemeId[] = ['paper', 'white'];

export function getTheme(id: string): Theme {
  return THEMES[(id as ThemeId) in THEMES ? (id as ThemeId) : DEFAULT_THEME];
}

/** 全局字体族（§2.3） */
export const FONT_FAMILY = 'system-ui, -apple-system, "PingFang SC", sans-serif';

/** 生成 font 简写字符串 */
export function font(size: number, weight: 'normal' | 'bold' = 'normal'): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}
