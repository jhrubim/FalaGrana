import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fg } from '../../theme/fgTheme';

export default function CategoriasRegrasScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Categorias e Regras</Text>
      <Text style={styles.text}>Tela placeholder para categorias, subcategorias e regras automáticas.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: fg.colors.bg,
  },
  title: {
    fontSize: 20,
    fontWeight: '500',
    marginBottom: 8,
    color: fg.colors.text,
  },
  text: {
    color: fg.colors.muted,
    fontSize: 14,
  },
});