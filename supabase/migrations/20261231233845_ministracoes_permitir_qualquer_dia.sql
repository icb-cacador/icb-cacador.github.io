-- Aplicada direto em produção em 31/12/2026 (Culto da Virada); aqui para o histórico ficar igual ao do banco.
alter table public.ministracoes drop constraint ministracoes_data_culto_check;
