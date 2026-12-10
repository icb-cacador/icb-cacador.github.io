-- Nome completo obrigatório: nome e sobrenome, sem abreviar.
-- Vale para a própria pessoa (primeiro acesso e perfil), para o ADM (que pode
-- corrigir o nome de qualquer pessoa) e para os filhos cadastrados pelos pais.
-- O nome que vem do Google no primeiro login entra como está, sem bloquear o
-- cadastro: a pessoa confirma (e o app arruma) o nome no primeiro acesso.

-- "MATEUS DA SILVA" / "mateus da silva" -> "Mateus da Silva".
-- Nome já escrito com maiúsculas e minúsculas fica como a pessoa escreveu.
create or replace function public.formatar_nome(p text)
returns text language plpgsql immutable set search_path = public as $$
declare
  v text := regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g');
  palavras text[];
  i int;
begin
  if v = '' or (v <> upper(v) and v <> lower(v)) then
    return v;
  end if;
  palavras := string_to_array(lower(v), ' ');
  for i in 1 .. array_length(palavras, 1) loop
    if i = 1 or palavras[i] not in ('da', 'das', 'de', 'do', 'dos', 'e') then
      palavras[i] := upper(left(palavras[i], 1)) || substr(palavras[i], 2);
    end if;
  end loop;
  return array_to_string(palavras, ' ');
end $$;

-- Pelo menos nome e sobrenome; nenhuma palavra abreviada ("M." ou só "M").
create or replace function public.nome_completo_valido(p text)
returns boolean language sql immutable set search_path = public as $$
  select count(*) filter (where lower(w) not in ('da', 'das', 'de', 'do', 'dos', 'e')) >= 2
     and coalesce(bool_and(w !~ '\.' and (char_length(w) >= 2 or lower(w) = 'e')), false)
    from regexp_split_to_table(trim(coalesce(p, '')), '\s+') w
   where w <> ''
$$;

create or replace function public.conferir_nome_pessoa()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.modo_sistema() or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.nome is not distinct from old.nome then
    return new;
  end if;
  new.nome := public.formatar_nome(new.nome);
  if not public.nome_completo_valido(new.nome) then
    raise exception 'Informe o nome completo (nome e sobrenome, sem abreviar).' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger pessoas_conferir_nome before insert or update of nome on public.pessoas
  for each row execute function public.conferir_nome_pessoa();

revoke execute on function public.conferir_nome_pessoa() from public, anon, authenticated;
