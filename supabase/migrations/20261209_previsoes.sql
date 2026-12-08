-- Previsões (orçamento mensal) separadas dos lançamentos
-- Rodar uma vez no SQL Editor do Supabase ANTES de publicar a versão que usa esta tabela.
-- Depende de 20261208_recorrencias.sql (tabela recorrencias) já executada.
-- É seguro rodar mais de uma vez.

-- 1) Previsões: um registro por mês (avulsa ou gerada por uma recorrência).
--    Ficam fora de "transacoes": a importação, o dashboard e os relatórios não as enxergam.
create table if not exists public.previsoes (
  id             uuid primary key default gen_random_uuid(),
  grupo_id       uuid not null,
  usuario_id     uuid,
  recorrencia_id uuid,                 -- null = previsão avulsa
  mes            text not null,        -- 'AAAA-MM'
  data_prevista  date not null,
  tipo           text not null check (tipo in ('receita', 'despesa')),
  descricao      text not null,
  valor          numeric(14,2) not null check (valor > 0),
  conta_id       uuid,
  categoria_id   uuid,
  grupo          text,
  subgrupo       text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create unique index if not exists uq_previsoes_recorrencia_mes
  on public.previsoes (recorrencia_id, mes);          -- avulsas (null) não conflitam
create index if not exists idx_previsoes_grupo_mes
  on public.previsoes (grupo_id, mes);

-- 2) Acesso: membros ativos da carteira; visualizador (viewer) só lê
alter table public.previsoes enable row level security;

drop policy if exists previsoes_select on public.previsoes;
create policy previsoes_select on public.previsoes for select using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = previsoes.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
  )
);

drop policy if exists previsoes_insert on public.previsoes;
create policy previsoes_insert on public.previsoes for insert with check (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = previsoes.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);

drop policy if exists previsoes_update on public.previsoes;
create policy previsoes_update on public.previsoes for update using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = previsoes.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);

drop policy if exists previsoes_delete on public.previsoes;
create policy previsoes_delete on public.previsoes for delete using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = previsoes.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);

-- 3) Migra o que a versão anterior gerou em "transacoes" (só linhas com vínculo de recorrência)
insert into public.previsoes
  (grupo_id, usuario_id, recorrencia_id, mes, data_prevista, tipo, descricao, valor, conta_id, categoria_id, grupo, subgrupo)
select t.grupo_id, t.usuario_id, t.recorrencia_id, t.recorrencia_mes, t.data_despesa, t.tipo, t.descricao,
       abs(t.valor), t.conta_id, t.categoria_id, t.grupo, t.subgrupo
from public.transacoes t
where t.recorrencia_id is not null
  and t.recorrencia_mes is not null
  and t.tipo in ('receita', 'despesa')
  and t.descricao is not null
  and abs(coalesce(t.valor, 0)) > 0
on conflict do nothing;

-- Apaga as pendentes geradas pelas recorrências (nunca toca nas pendentes de voz/manuais comuns)
delete from public.transacoes
where recorrencia_id is not null
  and status = 'pendente';

-- Eventuais já marcadas como pagas viram lançamentos comuns, sem vínculo com a recorrência
update public.transacoes
set recorrencia_id = null, recorrencia_mes = null
where recorrencia_id is not null;
