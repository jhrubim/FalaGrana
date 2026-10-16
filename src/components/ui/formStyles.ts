import { StyleSheet } from 'react-native';
import type { FgColors } from '../../context/ThemeContext';

// Estilos compartilhados pelas telas de senha (card, alertas e botão principal)
export const criarEstilosFormulario = (c: FgColors) =>
  StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: c.bg,
    },
    content: {
      padding: 20,
      paddingBottom: 40,
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
    },
    contentCentralizado: {
      flexGrow: 1,
      justifyContent: 'center',
    },
    sectionLabel: {
      color: c.muted,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      marginBottom: 12,
    },
    card: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: 16,
    },
    cardTitle: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600',
    },
    cardSubtitle: {
      color: c.muted,
      fontSize: 13,
      lineHeight: 19,
      marginTop: 4,
      marginBottom: 16,
    },
    errorBox: {
      backgroundColor: c.dangerSoft,
      borderColor: c.danger,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 12,
    },
    errorText: {
      color: c.danger,
      fontSize: 13,
      fontWeight: '500',
    },
    successBox: {
      backgroundColor: c.accentSoft,
      borderColor: c.accent,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 12,
    },
    successText: {
      color: c.accent,
      fontSize: 13,
      fontWeight: '500',
      lineHeight: 19,
    },
    linkButton: {
      alignSelf: 'flex-start',
      paddingVertical: 6,
      marginBottom: 8,
    },
    linkText: {
      color: c.accent,
      fontSize: 13,
      fontWeight: '500',
    },
    button: {
      backgroundColor: c.accent,
      borderRadius: 10,
      paddingVertical: 13,
      minHeight: 46,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonDisabled: {
      backgroundColor: c.border,
    },
    buttonPressed: {
      opacity: 0.85,
    },
    buttonText: {
      color: c.onLight,
      fontSize: 15,
      fontWeight: '700',
    },
    buttonTextDisabled: {
      color: c.muted,
    },
  });
