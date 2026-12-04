-- Titularidade do cartão de crédito nos lançamentos (importação de fatura)
-- Rodar uma vez no SQL Editor do Supabase ANTES de publicar a versão que usa estes campos.
-- É seguro rodar mais de uma vez (IF NOT EXISTS) e não altera linhas existentes.

alter table public.transacoes
  add column if not exists titularidade  text,  -- 'Titular' | 'Adicional'
  add column if not exists titular_nome  text,  -- nome impresso na fatura
  add column if not exists cartao_tipo   text,  -- 'Físico', 'Virtual recorrente', ...
  add column if not exists cartao_numero text;  -- como vem na fatura (ex.: ****5612)

-- Filtros por titular em Análise/Relatórios
create index if not exists idx_transacoes_grupo_titular
  on public.transacoes (grupo_id, titular_nome);
