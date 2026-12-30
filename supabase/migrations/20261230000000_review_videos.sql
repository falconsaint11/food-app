-- A short video on a review (you trying the dish and rating it). Stored in
-- the review-photos bucket under the user's folder, like photos, so
-- deleting an account removes it too.
alter table public.reviews add column if not exists video_path text;
