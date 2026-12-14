-- Review/apply after the initial schema and security baseline. Existing rows stay intact.
begin;

do $$
declare
  target text;
begin
  foreach target in array array[
    'farm_users', 'ponds', 'fish_cycles', 'cycle_pond_allocations',
    'inventory_items', 'purchase_orders', 'purchase_order_lines',
    'farm_expenses', 'feed_logs', 'harvest_sales', 'audit_events'
  ] loop
    -- RESTRICTIVE policies intersect with the membership policies in the baseline.
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from anon', target);
    execute format('revoke update, delete on public.%I from authenticated', target);
    execute format('drop policy if exists role_insert_guard on public.%I', target);
    if target = 'audit_events' then
      -- Audit records are trusted server output, never browser-submitted evidence.
      execute format('revoke insert on public.%I from authenticated', target);
    else
      execute format(
        'create policy role_insert_guard on public.%I as restrictive for insert to authenticated with check (exists (select 1 from public.farm_members m where m.farm_id = %I.farm_id and m.user_id = (select auth.uid()) and (m.role = ''admin'' or (%L in (''feed_logs'', ''farm_expenses'') and m.role = ''user''))))',
        target, target, target
      );
    end if;
    if target in ('purchase_orders', 'purchase_order_lines', 'harvest_sales', 'audit_events', 'farm_users') then
      execute format('drop policy if exists admin_read_guard on public.%I', target);
      execute format(
        'create policy admin_read_guard on public.%I as restrictive for select to authenticated using (exists (select 1 from public.farm_members m where m.farm_id = %I.farm_id and m.user_id = (select auth.uid()) and m.role = ''admin''))',
        target, target
      );
    end if;
    -- NOT VALID preserves old unassigned rows but rejects newly written unowned rows.
    if not exists (select 1 from pg_constraint where conrelid = format('public.%I', target)::regclass and conname = 'farm_id_required') then
      execute format('alter table public.%I add constraint farm_id_required check (farm_id is not null) not valid', target);
    end if;
  end loop;
end $$;

revoke insert, update, delete on public.farm_members from authenticated, anon;
revoke insert, update, delete on public.farms from authenticated, anon;

drop policy if exists feed_reference_guard on public.feed_logs;
create policy feed_reference_guard on public.feed_logs as restrictive
  for insert to authenticated with check (
    (pond_id is null or exists (select 1 from public.ponds p where p.id = feed_logs.pond_id and p.farm_id = feed_logs.farm_id))
    and (inventory_item_id is null or exists (select 1 from public.inventory_items i where i.id = feed_logs.inventory_item_id and i.farm_id = feed_logs.farm_id))
  );
drop policy if exists expense_reference_guard on public.farm_expenses;
create policy expense_reference_guard on public.farm_expenses as restrictive
  for insert to authenticated with check (
    cycle_id is null or exists (select 1 from public.fish_cycles c where c.id = farm_expenses.cycle_id and c.farm_id = farm_expenses.farm_id)
  );

commit;
