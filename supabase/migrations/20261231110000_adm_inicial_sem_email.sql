-- O ADM inicial já entrou e é ADM pelo papel dele: a configuração com o e-mail pessoal não é mais necessária.
-- (Nos bancos de teste e da demonstração o valor é um endereço de exemplo e continua.)
delete from public.configuracoes
 where chave = 'adm_inicial_email' and lower(valor #>> '{}') <> 'adm.inicial@icbcacador.com.br';
