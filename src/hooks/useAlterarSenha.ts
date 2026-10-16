import { useCallback, useState } from 'react';
import { mascararEmail, solicitarTrocaDeSenha } from '../services/senhaService';

export const useAlterarSenha = () => {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [emailEnviado, setEmailEnviado] = useState<string | null>(null);

  const solicitar = useCallback(async (senhaAtual: string): Promise<boolean> => {
    setErro(null);
    setEmailEnviado(null);

    if (!senhaAtual) {
      setErro('Informe sua senha atual.');
      return false;
    }

    setEnviando(true);
    try {
      const email = await solicitarTrocaDeSenha(senhaAtual);
      setEmailEnviado(mascararEmail(email));
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir agora.');
      return false;
    } finally {
      setEnviando(false);
    }
  }, []);

  const limparMensagens = useCallback(() => {
    setErro(null);
    setEmailEnviado(null);
  }, []);

  return { solicitar, enviando, erro, emailEnviado, limparMensagens };
};
