import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@fg_theme_mode';

export type ThemeMode = 'dark' | 'clean';

export type FgColors = {
  bg: string; surface: string; elevated: string;
  surface2: string; surface3: string; transparent: string;
  border: string; borderSoft: string; divider: string;
  text: string; muted: string; muted2: string;
  accent: string; accentSoft: string;
  warn: string; warning: string; warnSoft: string;
  danger: string; dangerSoft: string;
  info: string; infoSoft: string;
  accent2: string; onLight: string;
};

export const DARK_COLORS: FgColors = {
  bg:          '#0d1117',
  surface:     '#161b22',
  elevated:    '#111a11',
  surface2:    '#161b22',
  surface3:    '#111a11',
  transparent: 'transparent',
  border:      '#21262d',
  borderSoft:  '#1e3a1e',
  divider:     '#21262d',
  text:        '#e6edf3',
  muted:       '#7d8590',
  muted2:      '#4a7a4a',
  accent:      '#4ade80',
  accentSoft:  'rgba(74,222,128,0.15)',
  warn:        '#f6c453',
  warning:     '#f6c453',
  warnSoft:    'rgba(246,196,83,0.15)',
  danger:      '#f87171',
  dangerSoft:  'rgba(248,113,113,0.15)',
  info:        '#60a5fa',
  infoSoft:    'rgba(96,165,250,0.15)',
  accent2:     '#60a5fa',
  onLight:     '#0d1117',
};

// Tema claro "pastel": fundo verde-sálvia suave e cards off-white (sem branco puro),
// para descansar a vista e manter o contraste entre fundo e card.
export const CLEAN_COLORS: FgColors = {
  bg:          '#e9f0ea',
  surface:     '#f6f9f6',
  elevated:    '#dcebdf',
  surface2:    '#f6f9f6',
  surface3:    '#dcebdf',
  transparent: 'transparent',
  border:      '#c8d6cb',
  borderSoft:  '#a3c9ad',
  divider:     '#c8d6cb',
  text:        '#1f2a24',
  muted:       '#5b6b61',
  muted2:      '#2d6a45',
  accent:      '#15803d',
  accentSoft:  'rgba(21,128,61,0.13)',
  warn:        '#b45309',
  warning:     '#b45309',
  warnSoft:    'rgba(180,83,9,0.13)',
  danger:      '#c2272d',
  dangerSoft:  'rgba(194,39,45,0.12)',
  info:        '#1d4ed8',
  infoSoft:    'rgba(29,78,216,0.12)',
  accent2:     '#1d4ed8',
  onLight:     '#f6f9f6',
};

/**
 * Modo salvo, lido de forma síncrona (web) para que a paleta estática `fg` já nasça no tema certo.
 * O app é web: trocar o tema recarrega a página, o que atualiza também os estilos montados na inicialização.
 */
export function modoInicial(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'clean') return 'clean';
  } catch {
    // sem acesso ao storage: segue no escuro
  }
  return 'dark';
}

type ThemeCtx = {
  mode: ThemeMode;
  colors: FgColors;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeCtx>({
  mode: 'dark',
  colors: DARK_COLORS,
  toggle: () => {},
});

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(modoInicial);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((v) => {
      if (v === 'clean' || v === 'dark') setMode(v);
    });
  }, []);

  const toggle = useCallback(() => {
    const next: ThemeMode = mode === 'dark' ? 'clean' : 'dark';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, next); // síncrono: precisa estar salvo antes de recarregar
      } catch {
        // ignora
      }
      window.location.reload();
      return;
    }
    AsyncStorage.setItem(STORAGE_KEY, next);
    setMode(next);
  }, [mode]);

  return (
    <ThemeContext.Provider value={{ mode, colors: mode === 'dark' ? DARK_COLORS : CLEAN_COLORS, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
