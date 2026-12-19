-- Admin tools for fixing dishes from the app: merge a dish into another one
-- (renaming "Back" to an existing dish's name) and delete a dish made by
-- mistake. Also fixes merge_dishes(), which dropped flavor picks on reviews
-- (review_flavors) and drink rankings instead of moving them, and left a
-- merged dish's flavors pointing at a name that no longer exists.

create or replace function public.merge_dishes(p_from uuid, p_into uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  from_dish dishes;
  into_dish dishes;
  v_brand_id uuid;
  v_location_ids uuid[];
  d dishes;
  v_target uuid;
  v_count int := 0;
begin
  if p_from = p_into then
    raise exception 'Cannot merge a dish into itself';
  end if;

  select * into from_dish from dishes where id = p_from;
  select * into into_dish from dishes where id = p_into;

  if from_dish.id is null or into_dish.id is null then
    raise exception 'Dish not found';
  end if;

  select brand_id into v_brand_id from restaurants where id = from_dish.restaurant_id;

  if v_brand_id is null then
    v_location_ids := array[from_dish.restaurant_id];
  else
    select array_agg(id) into v_location_ids from restaurants where brand_id = v_brand_id;
  end if;

  if not into_dish.restaurant_id = any (v_location_ids) then
    raise exception 'Both dishes must belong to the same restaurant brand';
  end if;

  for d in
    select * from dishes
    where restaurant_id = any (v_location_ids)
      and name_key = from_dish.name_key
      and id <> p_into
  loop
    select id into v_target
    from dishes
    where restaurant_id = d.restaurant_id
      and name_key = into_dish.name_key
      and id <> d.id
    order by (id = p_into) desc
    limit 1;

    if v_target is null then
      update dishes set name = into_dish.name where id = d.id;
    else
      update reviews set dish_id = v_target where dish_id = d.id;

      -- A review that picked both as flavors keeps one.
      delete from review_flavors f
      where f.dish_id = d.id
        and exists (
          select 1 from review_flavors keep
          where keep.dish_id = v_target and keep.review_id = f.review_id
        );
      update review_flavors set dish_id = v_target where dish_id = d.id;

      -- Someone who ranked both keeps their ranking of the surviving dish.
      delete from dish_rankings
      where dish_id = d.id
        and user_id in (select user_id from dish_rankings where dish_id = v_target);
      update dish_rankings set dish_id = v_target where dish_id = d.id;

      delete from drink_rankings
      where dish_id = d.id
        and user_id in (select user_id from drink_rankings where dish_id = v_target);
      update drink_rankings set dish_id = v_target where dish_id = d.id;

      delete from list_items
      where dish_id = d.id
        and list_id in (select list_id from list_items where dish_id = v_target);
      update list_items set dish_id = v_target where dish_id = d.id;

      delete from dish_tag_votes v
      where v.dish_id = d.id
        and exists (
          select 1 from dish_tag_votes keep
          where keep.dish_id = v_target
            and keep.user_id = v.user_id
            and keep.tag = v.tag
        );
      update dish_tag_votes set dish_id = v_target where dish_id = d.id;

      delete from dish_menu_tags m
      where m.dish_id = d.id
        and exists (
          select 1 from dish_menu_tags keep
          where keep.dish_id = v_target and keep.tag = m.tag
        );
      update dish_menu_tags set dish_id = v_target where dish_id = d.id;

      -- Fails (and rolls everything back) if another table still points here.
      delete from dishes where id = d.id;
    end if;

    v_count := v_count + 1;
  end loop;

  -- The merged dish's flavors now belong to the dish it merged into.
  if from_dish.name_key <> into_dish.name_key then
    update dishes
    set variant_of = into_dish.name_key
    where restaurant_id = any (v_location_ids)
      and variant_of = from_dish.name_key;
  end if;

  return v_count;
end;
$$;

revoke execute on function public.merge_dishes(uuid, uuid) from public, anon, authenticated;

-- The dish edit screen: an admin renames a dish to one already on the menu,
-- and its reviews, rankings, lists and tags move to that dish.
create or replace function public.admin_merge_dish(p_from uuid, p_into uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_app_admin() then
    raise exception 'Only admins can merge dishes';
  end if;

  return public.merge_dishes(p_from, p_into);
end;
$$;

revoke execute on function public.admin_merge_dish(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_dish(uuid, uuid) to authenticated;

-- Deletes a dish at every location of the brand, with its reviews (and
-- their likes, comments and photos' rows), rankings, list entries and tags.
-- A dish with flavors must have them deleted or moved first, so nothing is
-- left pointing at it. Returns the number of reviews deleted.
create or replace function public.admin_delete_dish(p_dish_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dish dishes;
  v_brand_id uuid;
  v_location_ids uuid[];
  v_dish_ids uuid[];
  v_reviews int;
begin
  if not public.is_app_admin() then
    raise exception 'Only admins can delete dishes';
  end if;

  select * into v_dish from dishes where id = p_dish_id;

  if v_dish.id is null then
    raise exception 'Dish not found';
  end if;

  select brand_id into v_brand_id from restaurants where id = v_dish.restaurant_id;

  if v_brand_id is null then
    v_location_ids := array[v_dish.restaurant_id];
  else
    select array_agg(id) into v_location_ids from restaurants where brand_id = v_brand_id;
  end if;

  if exists (
    select 1 from dishes
    where restaurant_id = any (v_location_ids)
      and variant_of = v_dish.name_key
  ) then
    raise exception 'This dish has flavors. Delete them or make them their own dishes first.';
  end if;

  select array_agg(id) into v_dish_ids
  from dishes
  where restaurant_id = any (v_location_ids)
    and name_key = v_dish.name_key;

  delete from reviews where dish_id = any (v_dish_ids);
  get diagnostics v_reviews = row_count;

  delete from dish_rankings where dish_id = any (v_dish_ids);
  delete from dishes where id = any (v_dish_ids);

  return v_reviews;
end;
$$;

revoke execute on function public.admin_delete_dish(uuid) from public, anon;
grant execute on function public.admin_delete_dish(uuid) to authenticated;
