import { CallerTheme } from '../types/signage';

export interface CallerThemeConfig {
  id: CallerTheme;
  label: string;
  description: string;
  swatches: [string, string, string];
  playerSidebarBg: string;
  playerBorder: string;
  playerHeaderTitle: string;
  playerCodeText: string;
  playerDot: string;
  playerCardIdle: string;
  playerCardFlash: string;
  playerLabelIdle: string;
  playerLabelFlash: string;
  playerDestIdle: string;
  playerDestFlash: string;
  playerHistoryCard: string;
  playerHistoryTicket: string;
  playerHistoryDest: string;
  callerPageBg: string;
  callerCardBg: string;
  callerCardBorder: string;
  callerPrimaryBtn: string;
  callerAccentText: string;
  callerActiveBorder: string;
}

export const CALLER_THEMES: Record<CallerTheme, CallerThemeConfig> = {
  clinical: {
    id: 'clinical',
    label: 'Nordic Clinical',
    description: 'Pizarra fría, porcelana y verde salvia médico',
    swatches: ['#0E141B', '#E6ECEF', '#2E7D6B'],
    playerSidebarBg: 'bg-[#0E141B]',
    playerBorder: 'border-[#1E2936]',
    playerHeaderTitle: 'text-[#C8D4E0]',
    playerCodeText: 'text-[#64778C]',
    playerDot: 'bg-[#3B9B84]',
    playerCardIdle: 'bg-[#151E28] border-[#253344] text-[#F4F7F9]',
    playerCardFlash:
      'bg-[#E6ECEF] border-[#FFFFFF] text-[#0E141B] scale-[1.015] shadow-[0_20px_50px_rgba(0,0,0,0.6)]',
    playerLabelIdle: 'text-[#7FA3B8]',
    playerLabelFlash: 'text-[#2E7D6B]',
    playerDestIdle: 'bg-[#2E7D6B]/20 text-[#86D1C0] border border-[#2E7D6B]/40',
    playerDestFlash: 'bg-[#0E141B] text-[#E6ECEF]',
    playerHistoryCard: 'bg-[#151E28]/70 border-[#1E2936]',
    playerHistoryTicket: 'text-[#E2E8F0]',
    playerHistoryDest: 'text-[#7FA3B8]',
    callerPageBg: 'bg-[#0E141B] text-[#F4F7F9]',
    callerCardBg: 'bg-[#151E28]',
    callerCardBorder: 'border-[#222F3E]',
    callerPrimaryBtn: 'bg-[#2E7D6B] hover:bg-[#26695A] text-white shadow-black/30',
    callerAccentText: 'text-[#76C7B5]',
    callerActiveBorder: 'border-[#2E7D6B]/60',
  },
  broadcast: {
    id: 'broadcast',
    label: 'Monolith Studio',
    description: 'Obsidiana mate, marfil puro y cobre técnico',
    swatches: ['#0A0A0B', '#F2F0EB', '#D97736'],
    playerSidebarBg: 'bg-[#0A0A0B]',
    playerBorder: 'border-[#1F1F23]',
    playerHeaderTitle: 'text-[#D4D4D8]',
    playerCodeText: 'text-[#71717A]',
    playerDot: 'bg-[#D97736]',
    playerCardIdle: 'bg-[#131316] border-[#27272C] text-[#F2F0EB]',
    playerCardFlash:
      'bg-[#F2F0EB] border-[#FFFFFF] text-[#0A0A0B] scale-[1.015] shadow-[0_20px_50px_rgba(0,0,0,0.7)]',
    playerLabelIdle: 'text-[#A1A1AA]',
    playerLabelFlash: 'text-[#B85D22]',
    playerDestIdle: 'bg-[#D97736]/15 text-[#F0A472] border border-[#D97736]/35',
    playerDestFlash: 'bg-[#0A0A0B] text-[#F2F0EB]',
    playerHistoryCard: 'bg-[#131316] border-[#1F1F23]',
    playerHistoryTicket: 'text-[#E4E4E7]',
    playerHistoryDest: 'text-[#D97736]',
    callerPageBg: 'bg-[#0A0A0B] text-[#F2F0EB]',
    callerCardBg: 'bg-[#131316]',
    callerCardBorder: 'border-[#222226]',
    callerPrimaryBtn: 'bg-[#F2F0EB] hover:bg-white text-[#0A0A0B] font-bold shadow-black/40',
    callerAccentText: 'text-[#E58A4E]',
    callerActiveBorder: 'border-[#D97736]/50',
  },
  editorial: {
    id: 'editorial',
    label: 'Warm Architectural',
    description: 'Papel piedra, tinta carbón y oliva mineral',
    swatches: ['#F4F1EA', '#1C1B18', '#4A5D4E'],
    playerSidebarBg: 'bg-[#F4F1EA]',
    playerBorder: 'border-[#DFD9CE]',
    playerHeaderTitle: 'text-[#1C1B18]',
    playerCodeText: 'text-[#7A756C]',
    playerDot: 'bg-[#4A5D4E]',
    playerCardIdle: 'bg-[#EAE5DA] border-[#D5CEC0] text-[#1C1B18]',
    playerCardFlash:
      'bg-[#1C1B18] border-[#1C1B18] text-[#F4F1EA] scale-[1.015] shadow-[0_20px_40px_rgba(28,27,24,0.2)]',
    playerLabelIdle: 'text-[#5C5850]',
    playerLabelFlash: 'text-[#A8BFA9]',
    playerDestIdle: 'bg-[#4A5D4E] text-[#F4F1EA] border border-[#4A5D4E]',
    playerDestFlash: 'bg-[#4A5D4E] text-[#F4F1EA]',
    playerHistoryCard: 'bg-[#EAE5DA]/70 border-[#DFD9CE]',
    playerHistoryTicket: 'text-[#1C1B18]',
    playerHistoryDest: 'text-[#4A5D4E]',
    callerPageBg: 'bg-[#F4F1EA] text-[#1C1B18]',
    callerCardBg: 'bg-[#EAE5DA]',
    callerCardBorder: 'border-[#D8D1C5]',
    callerPrimaryBtn: 'bg-[#1C1B18] hover:bg-[#2F2D28] text-[#F4F1EA] shadow-black/10',
    callerAccentText: 'text-[#4A5D4E]',
    callerActiveBorder: 'border-[#1C1B18]/40',
  },
};

export function getCallerTheme(theme?: CallerTheme): CallerThemeConfig {
  if (theme && CALLER_THEMES[theme]) {
    return CALLER_THEMES[theme];
  }
  return CALLER_THEMES.broadcast;
}