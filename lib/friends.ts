import { supabase } from '@/lib/supabase';

export type TaggableFriend = {
  id: string;
  username: string;
  display_name: string | null;
};

// People you can tag as "went with": those who follow you and whom you
// follow back (the review_tags insert rule checks the same).
export async function fetchMutualFollowers(
  userId: string,
): Promise<TaggableFriend[]> {
  const [{ data: following, error: followingError }, { data: followers, error: followersError }] =
    await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', userId),
      supabase.from('follows').select('follower_id').eq('following_id', userId),
    ]);

  if (followingError) throw new Error(followingError.message);
  if (followersError) throw new Error(followersError.message);

  const followerIds = new Set((followers ?? []).map((row) => row.follower_id));
  const mutualIds = (following ?? [])
    .map((row) => row.following_id as string)
    .filter((id) => followerIds.has(id));

  if (mutualIds.length === 0) return [];

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, username, display_name')
    .in('id', mutualIds);

  if (error) throw new Error(error.message);

  return ((profiles ?? []) as TaggableFriend[]).sort((a, b) =>
    (a.display_name || a.username).localeCompare(b.display_name || b.username),
  );
}
