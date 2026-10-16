import React, { useMemo } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppTheme, type FgColors } from '../../context/ThemeContext';

interface CampoSenhaProps {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  visivel: boolean;
  editable: boolean;
  tipo: 'atual' | 'nova';
  helper?: string;
  onSubmitEditing?: () => void;
}

const CampoSenha = ({ label, value, onChangeText, visivel, editable, tipo, helper, onSubmitEditing }: CampoSenhaProps) => {
  const { colors: c } = useAppTheme();
  const styles = useMemo(() => criarEstilos(c), [c]);

  return (
    <View style={styles.fieldBlock}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visivel}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={tipo === 'atual' ? 'password' : 'newPassword'}
        autoComplete={tipo === 'atual' ? 'current-password' : 'new-password'}
        editable={editable}
        placeholder="••••••••"
        placeholderTextColor={c.muted}
        onSubmitEditing={onSubmitEditing}
        accessibilityLabel={label}
      />
      {helper ? <Text style={styles.helper}>{helper}</Text> : null}
    </View>
  );
};

const criarEstilos = (c: FgColors) =>
  StyleSheet.create({
    fieldBlock: {
      marginBottom: 12,
    },
    label: {
      color: c.muted,
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      marginBottom: 6,
    },
    input: {
      backgroundColor: c.bg,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
      fontSize: 15,
      color: c.text,
    },
    helper: {
      color: c.muted,
      fontSize: 11,
      marginTop: 5,
    },
  });

export default CampoSenha;
