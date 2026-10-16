import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Lido antes de o cliente processar (e limpar) o hash da URL do link de troca de senha
const hashInicial = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.hash : '';
const paramsHash = new URLSearchParams(hashInicial.replace(/^#/, ''));

/** O app foi aberto pelo link de troca de senha enviado por e-mail. */
export const abertoPorLinkDeSenha = paramsHash.get('type') === 'recovery';

/** O link de e-mail chegou inválido ou expirado (ex.: otp_expired). */
export const erroLinkDeEmail = paramsHash.get('error_code') || paramsHash.get('error');

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase env vars não definidas. Verifique EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_ANON_KEY');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Na web, abre a sessão vinda do link de troca de senha
    detectSessionInUrl: Platform.OS === 'web',
  },
});