import React, { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useAppTheme } from '../../context/ThemeContext';
import { useDefinirNovaSenha } from '../../hooks/useDefinirNovaSenha';
import CampoSenha from '../../components/ui/CampoSenha';
import { criarEstilosFormulario } from '../../components/ui/formStyles';
import { SENHA_MIN_CARACTERES } from '../../services/senhaService';

interface DefinirNovaSenhaScreenProps {
  onConcluido: () => void;
  onCancelar: () => void;
}

// Aberta pelo link de troca de senha enviado por e-mail (fora das stacks de navegação)
const DefinirNovaSenhaScreen = ({ onConcluido, onCancelar }: DefinirNovaSenhaScreenProps) => {
  const { colors: c } = useAppTheme();
  const styles = useMemo(() => criarEstilosFormulario(c), [c]);
  const { salvar, salvando, erro, limparErro } = useDefinirNovaSenha();

  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [mostrarSenhas, setMostrarSenhas] = useState(false);
  const [concluido, setConcluido] = useState(false);

  const podeSalvar = !salvando && novaSenha.length > 0 && confirmacao.length > 0;

  const handleChange = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    if (erro) limparErro();
  };

  const handleSalvar = async () => {
    if (!podeSalvar) return;
    const ok = await salvar(novaSenha, confirmacao);
    if (ok) setConcluido(true);
  };

  if (concluido) {
    return (
      <View style={styles.page}>
        <ScrollView contentContainerStyle={[styles.content, styles.contentCentralizado]}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Senha alterada</Text>
            <Text style={styles.cardSubtitle}>
              Sua nova senha já está valendo. Se a conta estava aberta em outro aparelho, será
              preciso entrar novamente por lá.
            </Text>
            <Pressable
              onPress={onConcluido}
              style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
              accessibilityRole="button"
              accessibilityLabel="Continuar para o app"
            >
              <Text style={styles.buttonText}>Continuar</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, styles.contentCentralizado]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Definir nova senha</Text>
          <Text style={styles.cardSubtitle}>Escolha a nova senha da sua conta FalaGrana.</Text>

          {erro ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{erro}</Text>
            </View>
          ) : null}

          <CampoSenha
            label="Nova senha"
            value={novaSenha}
            onChangeText={handleChange(setNovaSenha)}
            visivel={mostrarSenhas}
            editable={!salvando}
            tipo="nova"
            helper={`Mínimo de ${SENHA_MIN_CARACTERES} caracteres, com letras e números.`}
          />

          <CampoSenha
            label="Confirmar nova senha"
            value={confirmacao}
            onChangeText={handleChange(setConfirmacao)}
            visivel={mostrarSenhas}
            editable={!salvando}
            tipo="nova"
            onSubmitEditing={handleSalvar}
          />

          <Pressable
            onPress={() => setMostrarSenhas((v) => !v)}
            disabled={salvando}
            style={styles.linkButton}
            accessibilityRole="button"
            accessibilityLabel={mostrarSenhas ? 'Ocultar senhas' : 'Mostrar senhas'}
          >
            <Text style={styles.linkText}>{mostrarSenhas ? 'Ocultar senhas' : 'Mostrar senhas'}</Text>
          </Pressable>

          <Pressable
            onPress={handleSalvar}
            disabled={!podeSalvar}
            style={({ pressed }) => [
              styles.button,
              !podeSalvar ? styles.buttonDisabled : null,
              pressed && podeSalvar ? styles.buttonPressed : null,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Salvar nova senha"
          >
            {salvando ? (
              <ActivityIndicator color={c.onLight} />
            ) : (
              <Text style={[styles.buttonText, !podeSalvar ? styles.buttonTextDisabled : null]}>
                Salvar nova senha
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={onCancelar}
            disabled={salvando}
            style={styles.linkButton}
            accessibilityRole="button"
            accessibilityLabel="Cancelar troca de senha"
          >
            <Text style={styles.linkText}>Cancelar</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default DefinirNovaSenhaScreen;
