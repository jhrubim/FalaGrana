import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';

export const SENHA_MIN_CARACTERES = 8;

// URL para onde o link do e-mail volta. Precisa estar em
// Supabase → Authentication → URL Configuration → Redirect URLs.
const APP_URL_PRODUCAO = 'https://fala-grana.vercel.app';

const urlRetorno = (): string => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return process.env.EXPO_PUBLIC_APP_URL || APP_URL_PRODUCAO;
};

export const mascararEmail = (email: string): string => {
  const [usuario, dominio] = email.split('@');
  if (!usuario || !dominio) return email;
  return `${usuario.slice(0, 2)}${'*'.repeat(Math.max(1, usuario.length - 2))}@${dominio}`;
};

export const validarNovaSenha = (novaSenha: string, confirmacao: string): string | null => {
  if (novaSenha.length < SENHA_MIN_CARACTERES) {
    return `A nova senha precisa ter pelo menos ${SENHA_MIN_CARACTERES} caracteres.`;
  }
  if (!/[a-zA-Z]/.test(novaSenha) || !/\d/.test(novaSenha)) {
    return 'A nova senha precisa ter letras e números.';
  }
  if (novaSenha !== confirmacao) return 'A confirmação não confere com a nova senha.';
  return null;
};

const traduzirErro = (code: string | undefined, message: string): string => {
  if (code === 'same_password') return 'A nova senha precisa ser diferente da atual.';
  if (code === 'weak_password') return 'Senha fraca. Use uma combinação maior de letras, números e símbolos.';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || /rate limit/i.test(message)) {
    return 'Muitas solicitações seguidas. Aguarde alguns minutos e tente novamente.';
  }
  if (code === 'session_not_found' || code === 'session_expired') {
    return 'O link expirou. Solicite um novo link de troca de senha.';
  }
  return 'Não foi possível concluir agora. Tente novamente em instantes.';
};

/** Envia o e-mail com o link de redefinição. Lança erro com mensagem amigável. */
export const enviarLinkRedefinicao = async (email: string): Promise<void> => {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: urlRetorno() });
  if (error) throw new Error(traduzirErro(error.code, error.message));
};

/** Confere a senha atual do usuário logado (primeiro fator) e envia o link (segundo fator). */
export const solicitarTrocaDeSenha = async (senhaAtual: string): Promise<string> => {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  const email = userData?.user?.email;
  if (userError || !email) throw new Error('Sessão expirada. Saia e entre novamente.');

  const { error: reauthError } = await supabase.auth.signInWithPassword({ email, password: senhaAtual });
  if (reauthError) throw new Error('Senha atual incorreta.');

  await enviarLinkRedefinicao(email);
  return email;
};

/** Define a nova senha na sessão aberta pelo link do e-mail e encerra as demais sessões. */
export const definirNovaSenha = async (novaSenha: string): Promise<void> => {
  const { error } = await supabase.auth.updateUser({ password: novaSenha });
  if (error) throw new Error(traduzirErro(error.code, error.message));

  // Quem estava logado com a senha antiga em outro aparelho precisa entrar de novo
  await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
};
