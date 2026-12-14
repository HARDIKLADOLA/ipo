-- Secure PAN vault hardening for IPO Radar.
-- PAN values are encrypted only inside the pan-vault Edge Function.
-- Browser roles receive no direct table privileges.

alter table public.pan_cards
  add column if not exists pan_hash text,
  add column if not exists owner_consent boolean not null default false;

create unique index if not exists pan_cards_user_pan_hash_uidx
  on public.pan_cards (user_id, pan_hash)
  where pan_hash is not null;

create index if not exists pan_cards_user_created_idx
  on public.pan_cards (user_id, created_at desc);

-- Remove the earlier broad user policies created during initial setup.
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('pan_cards', 'allotment_checks')
  loop
    execute format('drop policy if exists %I on %I.%I',
      p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

alter table public.pan_cards enable row level security;
alter table public.allotment_checks enable row level security;

-- Only the trusted Edge Function (service role) may access PAN rows.
revoke all on table public.pan_cards from anon, authenticated;
revoke all on table public.allotment_checks from anon, authenticated;
grant all on table public.pan_cards to service_role;
grant all on table public.allotment_checks to service_role;

-- Keep the encrypted value and fingerprint private to server-side code.
comment on table public.pan_cards is
  'Private PAN vault. Browser roles have no table privileges; access only through authenticated pan-vault Edge Function.';
comment on column public.pan_cards.encrypted_pan is
  'AES-GCM ciphertext; never store plaintext PAN here.';
comment on column public.pan_cards.pan_hash is
  'Keyed HMAC fingerprint used only for duplicate detection.';
comment on column public.pan_cards.owner_consent is
  'Account holder confirms permission from the PAN owner to store and use this PAN.';
