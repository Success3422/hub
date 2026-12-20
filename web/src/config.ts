export const API_URL: string = import.meta.env.VITE_API_URL ?? '';
export const DEMO_ENABLED: boolean = import.meta.env.VITE_ENABLE_DEMO !== 'false';

/** Product defaults suggested to a new church. These are not data; the church edits them. */
export const DEFAULT_FUNDS = ['Tithe', 'Offering', 'Welfare', 'Building'];
export const DEFAULT_DEPARTMENTS = ['Choir', 'Ushers', 'Youth', 'Children'];
export const FUND_DESC: Record<string, string> = {
  Tithe: 'regular giving', Offering: 'Sunday offering', Welfare: 'helping members in need', Building: 'the church project',
};
export const QUICK_AMOUNTS = [5000, 10000, 20000, 50000];
export const RULER_MAX = 200000;
export const RULER_STEP = 1000;
export const TICK_PX = 14;
