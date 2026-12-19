-- Groups dishes logged together into one visit, so the feed can show them
-- as one post you swipe through.
--
-- New reviews get a visit_id automatically: the same person's review at the
-- same restaurant within the last 15 minutes shares its visit, otherwise the
-- review starts a new one. That works for every app version, including ones
-- that don't know about visits. Older reviews are grouped the same way below.

alter table public.reviews add column if not exists visit_id uuid;

create index if not exists reviews_visit_id_idx on public.reviews (visit_id);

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
    and r.created_at > now() - interval '15 minutes'
    and r.visit_id is not null
  order by r.created_at desc
  limit 1;

  if new.visit_id is null then
    new.visit_id := coalesce(new.id, gen_random_uuid());
  end if;

  return new;
end;
$$;

drop trigger if exists set_review_visit on public.reviews;
create trigger set_review_visit
  before insert on public.reviews
  for each row execute function public.set_review_visit();

-- Existing reviews: same person, same restaurant, each logged within 15
-- minutes of the one before.
with ordered as (
  select
    r.id,
    r.user_id,
    d.restaurant_id,
    r.created_at,
    lag(r.created_at) over (
      partition by r.user_id, d.restaurant_id
      order by r.created_at
    ) as previous_at
  from reviews r
  join dishes d on d.id = r.dish_id
),
numbered as (
  select
    *,
    sum(
      case
        when previous_at is null
          or created_at - previous_at > interval '15 minutes'
        then 1 else 0
      end
    ) over (
      partition by user_id, restaurant_id
      order by created_at
      rows unbounded preceding
    ) as visit_number
  from ordered
),
visits as (
  select
    id,
    first_value(id) over (
      partition by user_id, restaurant_id, visit_number
      order by created_at
    ) as visit_id
  from numbered
)
update reviews
set visit_id = visits.visit_id
from visits
where reviews.id = visits.id
  and reviews.visit_id is null;
