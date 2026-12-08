import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { erroLinkDeEmail, supabase } from '../../lib/supabase';
import { useLoginLockout } from '../../hooks/useLoginLockout';
import { useEsqueciSenha } from '../../hooks/useEsqueciSenha';
import { fg } from '../../theme/fgTheme';

function validarEmail(email: string): boolean {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erroTela, setErroTela] = useState<string | null>(null);

  const { isLocked, countdown, attemptsLeft, onFailedAttempt, onSuccess } = useLoginLockout();
  const esqueciSenha = useEsqueciSenha();

  // Link de troca de senha expirado ou já usado: avisa e limpa o hash da URL
  useEffect(() => {
    if (!erroLinkDeEmail) return;
    setErroTela('Esse link de troca de senha expirou ou já foi usado. Solicite um novo em "Esqueci minha senha".');
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const emailTratado = useMemo(() => email.trim().toLowerCase(), [email]);
  const senhaTratada = useMemo(() => senha.trim(), [senha]);
  const emailValido = useMemo(() => validarEmail(emailTratado), [emailTratado]);

  const podeEntrar = useMemo(() => {
    return !loading && !isLocked && emailValido && senhaTratada.length >= 6;
  }, [loading, isLocked, emailValido, senhaTratada.length]);

  const handleLogin = async () => {
    if (loading || isLocked) return;

    setErroTela(null);

    if (!emailTratado || !senhaTratada) {
      setErroTela('Preencha e-mail e senha.');
      return;
    }

    if (!emailValido) {
      setErroTela('Informe um e-mail válido.');
      return;
    }

    setLoading(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: emailTratado,
        password: senhaTratada,
      });

      if (error) {
        await onFailedAttempt(emailTratado);
        await sleep(600);

        const restantes = attemptsLeft - 1;
        if (restantes > 0) {
          setErroTela(
            restantes === 1
              ? 'E-mail ou senha inválidos. Última tentativa antes do bloqueio.'
              : `E-mail ou senha inválidos. ${restantes} tentativas restantes.`,
          );
        }
        // Se restantes <= 0, o lockout UI já cobre o feedback
        return;
      }

      await onSuccess();
      // sucesso: RootNavigator troca automaticamente para AppStack
    } catch {
      await sleep(400);
      setErroTela('Não foi possível concluir o login agora. Tente novamente em instantes.');
    } finally {
      setLoading(false);
    }
  };

  const handleEsqueciSenha = async () => {
    setErroTela(null);
    if (!emailValido) {
      esqueciSenha.limpar();
      setErroTela('Digite seu e-mail no campo acima e toque em "Esqueci minha senha".');
      return;
    }
    await esqueciSenha.enviar(emailTratado);
  };

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.wrapper}>
        <View style={styles.card}>
          <Text style={styles.title}>FalaGrana</Text>
          <Text style={styles.subtitle}>Entre para acessar seu dashboard</Text>

          {/* Bloqueio por tentativas excessivas */}
          {isLocked && (
            <View style={styles.lockBox}>
              <Text style={styles.lockTitle}>⛔ Acesso temporariamente bloqueado</Text>
              <Text style={styles.lockText}>
                Muitas tentativas incorretas. Tente novamente em{' '}
                <Text style={styles.lockCountdown}>{countdown}</Text>
              </Text>
            </View>
          )}

          {/* Erro genérico */}
          {!isLocked && (erroTela || esqueciSenha.erro) ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorBoxText}>{erroTela || esqueciSenha.erro}</Text>
            </View>
          ) : null}

          {esqueciSenha.enviado ? (
            <View style={styles.successBox}>
              <Text style={styles.successBoxText}>
                Se houver uma conta com esse e-mail, você vai receber um link para definir uma nova
                senha. Ele vale por 1 hora. Confira também a caixa de spam.
              </Text>
            </View>
          ) : null}

          <View style={styles.fieldBlock}>
            <Text style={styles.label}>E-mail</Text>
            <TextInput
              style={[styles.input, email.length > 0 && !emailValido ? styles.inputError : null]}
              placeholder="seuemail@dominio.com"
              placeholderTextColor="#9CA3AF"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              autoComplete="email"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (erroTela) setErroTela(null);
                if (esqueciSenha.erro || esqueciSenha.enviado) esqueciSenha.limpar();
              }}
              editable={!loading && !isLocked}
              returnKeyType="next"
            />
            {email.length > 0 && !emailValido ? (
              <Text style={styles.helperError}>Digite um e-mail válido.</Text>
            ) : (
              <Text style={styles.helper}>Use o e-mail cadastrado no app.</Text>
            )}
          </View>

          <View style={styles.fieldBlock}>
            <Text style={styles.label}>Senha</Text>
            <View style={styles.passwordRow}>
              <TextInput
                style={styles.passwordInput}
                placeholder="Digite sua senha"
                placeholderTextColor="#9CA3AF"
                secureTextEntry={!mostrarSenha}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
                autoComplete="password"
                value={senha}
                onChangeText={(v) => {
                  setSenha(v);
                  if (erroTela) setErroTela(null);
                }}
                editable={!loading && !isLocked}
                returnKeyType="done"
                onSubmitEditing={handleLogin}
              />

              <Pressable
                onPress={() => setMostrarSenha((prev) => !prev)}
                disabled={loading || isLocked}
                style={({ pressed }) => [
                  styles.showButton,
                  pressed && !loading ? styles.showButtonPressed : null,
                ]}
                accessibilityRole="button"
                accessibilityLabel={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
              >
                <Text style={styles.showButtonText}>
                  {mostrarSenha ? 'Ocultar' : 'Mostrar'}
                </Text>
              </Pressable>
            </View>
            <Text style={styles.helper}>
              A senha não é armazenada localmente pelo app.
            </Text>
          </View>

          <Pressable
            onPress={handleLogin}
            disabled={!podeEntrar}
            style={({ pressed }) => [
              styles.loginButton,
              !podeEntrar ? styles.loginButtonDisabled : null,
              pressed && podeEntrar ? styles.loginButtonPressed : null,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Entrar"
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.loginButtonText}>Entrar</Text>
            )}
          </Pressable>

          <Pressable
            onPress={handleEsqueciSenha}
            disabled={loading || esqueciSenha.enviando}
            style={({ pressed }) => [
              styles.linkButton,
              pressed && !loading ? styles.linkButtonPressed : null,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Esqueci minha senha"
          >
            <Text style={styles.linkText}>
              {esqueciSenha.enviando ? 'Enviando link...' : 'Esqueci minha senha'}
            </Text>
          </Pressable>

          <Text style={styles.securityNote}>
            Segurança: em caso de falha no login, o app mostra mensagem genérica para proteger sua conta.
          </Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: fg.colors.bg,
  },
  wrapper: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: fg.colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: fg.colors.border,
    ...Platform.select({
      web: {
        maxWidth: 560,
        width: '100%',
        alignSelf: 'center',
      },
      default: {},
    }),
  },
  title: {
    fontSize: 28,
    fontWeight: '600',
    color: fg.colors.accent,
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 6,
    marginBottom: 16,
    textAlign: 'center',
    color: fg.colors.muted,
    fontSize: 13,
  },
  lockBox: {
    backgroundColor: 'rgba(246,196,83,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(246,196,83,0.35)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  lockTitle: {
    color: fg.colors.warn,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  lockText: {
    color: fg.colors.warn,
    fontSize: 12,
    opacity: 0.85,
  },
  lockCountdown: {
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: 'rgba(248,113,113,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.3)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorBoxText: {
    color: fg.colors.danger,
    fontSize: 13,
    fontWeight: '500',
  },
  successBox: {
    backgroundColor: 'rgba(74,222,128,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(74,222,128,0.3)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  successBoxText: {
    color: fg.colors.accent,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 19,
  },
  fieldBlock: {
    marginBottom: 12,
  },
  label: {
    marginBottom: 6,
    fontWeight: '500',
    fontSize: 12,
    color: fg.colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  input: {
    borderWidth: 1,
    borderColor: fg.colors.border,
    backgroundColor: fg.colors.bg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: fg.colors.text,
  },
  inputError: {
    borderColor: fg.colors.danger,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: fg.colors.border,
    borderRadius: 10,
    backgroundColor: fg.colors.bg,
    overflow: 'hidden',
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: fg.colors.text,
  },
  showButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderLeftWidth: 1,
    borderLeftColor: fg.colors.border,
    backgroundColor: fg.colors.surface,
  },
  showButtonPressed: {
    opacity: 0.7,
  },
  showButtonText: {
    color: fg.colors.muted,
    fontWeight: '500',
    fontSize: 13,
  },
  helper: {
    marginTop: 5,
    fontSize: 11,
    color: fg.colors.muted,
  },
  helperError: {
    marginTop: 5,
    fontSize: 11,
    color: fg.colors.danger,
  },
  loginButton: {
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: fg.colors.accent,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  loginButtonDisabled: {
    backgroundColor: fg.colors.border,
  },
  loginButtonPressed: {
    opacity: 0.85,
  },
  loginButtonText: {
    color: fg.colors.bg,
    fontWeight: '700',
    fontSize: 15,
  },
  linkButton: {
    marginTop: 12,
    alignSelf: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  linkButtonPressed: {
    opacity: 0.7,
  },
  linkText: {
    color: fg.colors.accent,
    fontWeight: '500',
    textDecorationLine: 'underline',
    fontSize: 13,
  },
  securityNote: {
    marginTop: 12,
    fontSize: 11,
    color: fg.colors.muted,
    textAlign: 'center',
    lineHeight: 16,
  },
});
