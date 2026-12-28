-- OPTIONAL: speed indexes for the columns the app filters and sorts by.
-- Safe to run more than once. Skips any table or column that doesn't exist.
-- Indexes only speed up reads; they don't change any data or policy.

do $$
declare
  spec text[];
  specs text[][] := array[
    array['places', 'places_user_district_idx', 'user_id, district'],
    array['places', 'places_folder_idx', 'folder_id'],
    array['folders', 'folders_user_position_idx', 'user_id, position'],
    array['books', 'books_user_position_idx', 'user_id, position'],
    array['pages', 'pages_book_idx', 'book_id, position'],
    array['bubbles', 'bubbles_page_idx', 'page_id, position'],
    array['contacts', 'contacts_user_name_idx', 'user_id, name'],
    array['hot_locations', 'hot_locations_user_idx', 'user_id'],
    array['saved_maps', 'saved_maps_user_updated_idx', 'user_id, updated_at desc'],
    array['push_subscriptions', 'push_subscriptions_user_idx', 'user_id'],
    array['reminder_details', 'reminder_details_due_idx', 'remind_at']
  ];
  cols text[];
  ok boolean;
  c text;
begin
  foreach spec slice 1 in array specs loop
    if to_regclass('public.' || spec[1]) is null then
      raise notice 'skip %: table not found', spec[2];
      continue;
    end if;
    ok := true;
    cols := string_to_array(replace(spec[3], ' desc', ''), ', ');
    foreach c in array cols loop
      if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = spec[1] and column_name = c
      ) then
        ok := false;
      end if;
    end loop;
    if not ok then
      raise notice 'skip %: column not found', spec[2];
      continue;
    end if;
    if spec[2] = 'reminder_details_due_idx'
      and exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'reminder_details' and column_name = 'is_sent') then
      execute format('create index if not exists %I on public.%I (%s) where not is_sent', spec[2], spec[1], spec[3]);
    else
      execute format('create index if not exists %I on public.%I (%s)', spec[2], spec[1], spec[3]);
    end if;
  end loop;
end;
$$;
