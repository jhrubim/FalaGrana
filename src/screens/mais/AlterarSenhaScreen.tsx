import React, { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useAppTheme } from '../../context/ThemeContext';
import { useAlterarSenha } from '../../hooks/useAlterarSenha';
import CampoSenha from '../../components/ui/CampoSenha';
import { criarEstilosFormulario } from '../../components/ui/formStyles';

const AlterarSenhaScreen = () => {
  const { colors: c } = useAppTheme();
  const styles = useMemo(() => criarEstilosFormulario(c), [c]);
  const { solicitar, enviando, erro, emailEnviado, limparMensagens } = useAlterarSenha();

  const [senhaAtual, setSenhaAtual] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);

  const podeEnviar = !enviando && senhaAtual.length > 0;

  const handleChange = (v: string) => {
    setSenhaAtual(v);
    if (erro) limparMensagens();
  };

  const handleEnviar = async () => {
    if (!podeEnviar) return;
    const ok = await solicitar(senhaAtual);
    if (ok) {
      setSenhaAtual('');
      setMostrarSenha(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionLabel}>Segurança</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Alterar senha</Text>
          <Text style={styles.cardSubtitle}>
            Confirme sua senha atual e enviaremos um link para o seu e-mail. A nova senha é
            definida ao abrir esse link.
          </Text>

          {erro ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{erro}</Text>
            </View>
          ) : null}

          {emailEnviado ? (
            <View style={styles.successBox}>
              <Text style={styles.successText}>
                Link enviado para {emailEnviado}. Ele vale por 1 hora. Se não chegar em alguns
                minutos, confira a caixa de spam.
              </Text>
            </View>
          ) : null}

          <CampoSenha
            label="Senha atual"
            value={senhaAtual}
            onChangeText={handleChange}
            visivel={mostrarSenha}
            editable={!enviando}
            tipo="atual"
            onSubmitEditing={handleEnviar}
          />

          <Pressable
            onPress={() => setMostrarSenha((v) => !v)}
            disabled={enviando}
            style={styles.linkButton}
            accessibilityRole="button"
            accessibilityLabel={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
          >
            <Text style={styles.linkText}>{mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}</Text>
          </Pressable>

          <Pressable
            onPress={handleEnviar}
            disabled={!podeEnviar}
            style={({ pressed }) => [
              styles.button,
              !podeEnviar ? styles.buttonDisabled : null,
              pressed && podeEnviar ? styles.buttonPressed : null,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Enviar link de troca de senha"
          >
            {enviando ? (
              <ActivityIndicator color={c.onLight} />
            ) : (
              <Text style={[styles.buttonText, !podeEnviar ? styles.buttonTextDisabled : null]}>
                Enviar link por e-mail
              </Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default AlterarSenhaScreen;
