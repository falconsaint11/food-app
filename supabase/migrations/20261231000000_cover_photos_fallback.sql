-- Every dish with a photo gets a cover. Before, only photos from reviews
-- rated 3.5+ could be covers, so a dish whose photos all came with lower
-- ratings showed none. Now those photos are used when there's nothing
-- better: a pinned photo first, then photos from 3.5+ reviews, then the
-- rest, each group ordered by likes, rating and age as before.
create or replace function public.cover_photos(
  p_dish_ids uuid[],
  p_pinned_review_id text default null,
  p_limit int default 5
)
returns table (
  review_id text,
  photo_path text
)
language sql
stable
set search_path = public
as $$
  select r.id::text, r.photo_path
  from reviews r
  left join lateral (
    select count(*) as n
    from review_reactions rr
    where rr.review_id = r.id
  ) likes on true
  where r.dish_id = any (p_dish_ids)
    and r.photo_path is not null
  order by
    (r.id::text = p_pinned_review_id) desc nulls last,
    (r.rating >= 3.5) desc,
    -- Each like is worth 2 points, each star 1, and a photo loses 1 point
    -- per ~6 months of age.
    likes.n * 2
      + r.rating
      - extract(epoch from now() - r.created_at) / 86400.0 / 180 desc
  limit p_limit;
$$;

grant execute on function public.cover_photos(uuid[], text, int) to authenticated;
