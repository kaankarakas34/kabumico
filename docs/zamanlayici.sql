-- Hatırlatmalar için dakikalık zamanlayıcı (Supabase SQL düzenleyicisinde bir kez çalıştırılır).
-- GitHub zamanlayıcısı gerçekte günde birkaç kez çalıştığı için 30 dakika önceki hatırlatmaya yetmez.
-- Anahtar veritabanında üretilir; hiçbir yere kopyalanmaz.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.cron_keys (key text primary key);
alter table public.cron_keys enable row level security;
revoke all on public.cron_keys from anon, authenticated;
insert into public.cron_keys (key)
select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where not exists (select 1 from public.cron_keys);

select cron.schedule('kabumi-isler', '* * * * *', $$
  -- Çalışma kayıtları birikip ücretsiz veritabanını doldurmasın.
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  select net.http_get(
    url := 'https://kabumi.co/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select key from public.cron_keys limit 1)),
    timeout_milliseconds := 60000
  )
$$);
