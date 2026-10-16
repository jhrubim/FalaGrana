import { useCallback, useState } from 'react';
import { definirNovaSenha, validarNovaSenha } from '../services/senhaService';

export const useDefinirNovaSenha = () => {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = useCallback(async (novaSenha: string, confirmacao: string): Promise<boolean> => {
    setErro(null);

    const erroValidacao = validarNovaSenha(novaSenha, confirmacao);
    if (erroValidacao) {
      setErro(erroValidacao);
      return false;
    }

    setSalvando(true);
    try {
      await definirNovaSenha(novaSenha);
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir agora.');
      return false;
    } finally {
      setSalvando(false);
    }
  }, []);

  const limparErro = useCallback(() => setErro(null), []);

  return { salvar, salvando, erro, limparErro };
};
