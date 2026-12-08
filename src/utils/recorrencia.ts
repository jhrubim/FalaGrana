// src/utils/recorrencia.ts
// Datas de lançamentos recorrentes mensais. Funções puras (sem Supabase) para facilitar teste.

/** Meses de previsão gerados à frente do mês atual. */
export const HORIZONTE_MESES = 6;

/** 'AAAA-MM' de uma data local. */
export function ymDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Soma `delta` meses a 'AAAA-MM'. */
export function ymAdd(ym: string, delta: number): string {
  const y = parseInt(ym.slice(0, 4), 10);
  const m = parseInt(ym.slice(5, 7), 10) - 1 + delta;
  return ymDe(new Date(y, m, 1));
}

/** Último dia do mês 'AAAA-MM'. */
export function ultimoDiaDoMes(ym: string): number {
  return new Date(parseInt(ym.slice(0, 4), 10), parseInt(ym.slice(5, 7), 10), 0).getDate();
}

/** 'AAAA-MM-DD' do dia `dia` no mês `ym`; dia 31 em fevereiro vira o último dia do mês. */
export function dataDoMes(ym: string, dia: number): string {
  const d = Math.min(Math.max(1, Math.floor(dia)), ultimoDiaDoMes(ym));
  return `${ym}-${String(d).padStart(2, '0')}`;
}

/** Lista 'AAAA-MM' de `ini` a `fim`, inclusive. */
export function mesesEntre(ini: string, fim: string): string[] {
  const out: string[] = [];
  for (let ym = ini; ym <= fim && out.length < 600; ym = ymAdd(ym, 1)) out.push(ym);
  return out;
}

/**
 * Meses para os quais ainda faltam previsões de uma recorrência.
 * Nunca gera meses passados (não cria "atrasados" retroativos), respeita o início da
 * recorrência e continua de onde a última geração parou (`geradoAte`), então um
 * lançamento apagado pelo usuário não reaparece.
 */
export function mesesParaGerar(params: {
  dataInicio: string; // 'AAAA-MM-DD'
  geradoAte: string | null; // 'AAAA-MM' ou null
  hoje: Date;
  horizonte?: number;
}): string[] {
  const { dataInicio, geradoAte, hoje, horizonte = HORIZONTE_MESES } = params;
  const hojeYm = ymDe(hoje);
  const alvo = ymAdd(hojeYm, horizonte);
  const candidatos = [dataInicio.slice(0, 7), hojeYm];
  if (geradoAte) candidatos.push(ymAdd(geradoAte, 1));
  const ini = candidatos.reduce((a, b) => (a > b ? a : b));
  return ini > alvo ? [] : mesesEntre(ini, alvo);
}
