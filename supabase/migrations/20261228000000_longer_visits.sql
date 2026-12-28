-- Dishes posted one at a time during a meal join one visit post.
--
-- Before, only reviews logged within 15 minutes of each other shared a
-- visit. Now a new review joins your latest visit at the same restaurant if
-- it's for the same day eaten and that visit's last dish was posted within
-- the last 4 hours. Existing visits are left as they are.

create or replace function public.set_review_visit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_restaurant_id uuid;
begin
  if new.visit_id is not null then
    return new;
  end if;

  select restaurant_id into v_restaurant_id from dishes where id = new.dish_id;

  select r.visit_id into new.visit_id
  from reviews r
  join dishes d on d.id = r.dish_id
  where r.user_id = new.user_id
    and d.restaurant_id = v_restaurant_id
    and r.date_eaten is not distinct from coalesce(new.date_eaten, current_date)
    and r.created_at > now() - interval '4 hours'
    and r.visit_id is not null
  order by r.created_at desc
  limit 1;

  if new.visit_id is null then
    new.visit_id := coalesce(new.id, gen_random_uuid());
  end if;

  return new;
end;
$$;
