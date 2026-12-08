// src/theme/fgTheme.ts
// Paleta alinhada ao CLAUDE.md — Design System FalaGrana
import { colors } from '../constants/colors';
import { CLEAN_COLORS, DARK_COLORS, modoInicial } from '../context/ThemeContext';

// A paleta segue o tema salvo (escuro ou claro pastel) já no carregamento do app.
export const fg = {
  colors: { ...(modoInicial() === 'clean' ? CLEAN_COLORS : DARK_COLORS) },

  radius: {
    sm:   10,
    md:   12,
    lg:   16,
    pill: 999,
  },

  spacing: {
    xs:  6,
    sm:  10,
    md:  14,
    lg:  18,
    xl:  24,

    screen:       20,  // padding horizontal padrão CLAUDE.md
    screenBottom: 24,
    card:         12,
  },

  typography: {
    screenTitle: { fontSize: 20, fontWeight: '500' as const },
    title:       { fontSize: 20, fontWeight: '500' as const },
    subtitle:    { fontSize: 14, fontWeight: '400' as const },
    subInfo:     { fontSize: 11, fontWeight: '400' as const },
    section:     { fontSize: 11, fontWeight: '600' as const, letterSpacing: 0.8, textTransform: 'uppercase' as const },
    mono:        { fontFamily: 'DM Mono' },
    sans:        { fontFamily: 'DM Sans' },
  },

  shadow: {
    card: {
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
    glow: {
      shadowColor: colors.green,
      shadowOpacity: 0.2,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 0 },
      elevation: 0,
    },
  },
} as const;