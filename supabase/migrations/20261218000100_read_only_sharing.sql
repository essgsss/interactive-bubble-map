-- Read-only encrypted map sharing for Interactive Bubble Map.
create table if not exists public.shares (
  id text primary key check (id ~ '^[0-9a-f]{24}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  sealed text not null,
  created_at bigint not null,
  updated_at bigint not null
);
alter table public.shares enable row level security;
revoke all on public.shares from anon, authenticated;
grant select, insert, update, delete on public.shares to authenticated;
drop policy if exists "owners manage their share links" on public.shares;
create policy "owners manage their share links" on public.shares
for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create or replace function public.get_shared_snapshot(p_id text)
returns text language sql stable security definer
set search_path = ''
as $$
  select s.sealed from public.shares s where s.id = p_id limit 1;
$$;
revoke all on function public.get_shared_snapshot(text) from public;
grant execute on function public.get_shared_snapshot(text) to anon, authenticated;

insert into storage.buckets (id,name,public)
values ('ibm-share-photos','ibm-share-photos',true)
on conflict (id) do update set public = true;
drop policy if exists "share owners upload photos" on storage.objects;
create policy "share owners upload photos" on storage.objects
for insert to authenticated with check (
  bucket_id = 'ibm-share-photos' and (storage.foldername(name))[1] = auth.uid()::text
);
drop policy if exists "share owners delete photos" on storage.objects;
create policy "share owners delete photos" on storage.objects
for delete to authenticated using (
  bucket_id = 'ibm-share-photos' and (storage.foldername(name))[1] = auth.uid()::text
);
