import { formatRating, useIsPremium } from "@/lib/ratings";
import { supabase } from "@/lib/supabase";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  type LayoutChangeEvent,
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Palette } from "@/constants/theme";
import { ReviewVideo } from "@/components/review-video";
import { withFlag } from "@/lib/countries";
import { dishIcon } from "@/lib/dish-icon";
import { withFlavors, type ReviewFlavorRow } from "@/lib/dishes";
import { withoutHiddenUsers } from "@/lib/moderation";
type ReactionType = "😂" | "🔥" | "🤤" | "❤️";
type FeedItem = {
  id: string;
  user_id: string;
  rating: number;
  review_text: string | null;
  photo_path: string | null;
  video_path?: string | null;
  created_at: string;
  date_eaten: string | null;
  // Dishes logged together share one (see reviews.visit_id).
  visit_id: string | null;
  review_tags: {
    tagged_user_id: string;
    profiles: { username: string; display_name: string | null } | null;
  }[];
  profiles: {
    username: string;
    display_name: string | null;
    avatar_path: string | null;
  } | null;
  dishes: {
    id: string;
    name: string;
    restaurants: {
      id: string;
      name: string;
      city: string | null;
      country_code: string | null;
      brand_id: string | null;
    } | null;
  } | null;
  review_reactions: {
    user_id: string;
    reaction: ReactionType;
  }[];
  review_comments: {
    id: string;
  }[];
  review_flavors: ReviewFlavorRow[];
};
// A rating of a whole restaurant, shown in the feed next to dish reviews.
type RestaurantFeedItem = {
  id: string;
  user_id: string;
  rating: number;
  notes: string | null;
  visited_at: string;
  restaurantId: string;
  // Set for chains, so a brand-wide rating matches any location's dishes.
  brandId: string | null;
  restaurantName: string;
  countryCode: string | null;
  city: string | null;
  profiles: FeedItem["profiles"];
  tagged: { id: string; username: string }[];
  photoPath: string | null;
  likeUserIds: string[];
  commentCount: number;
};
type FeedEntry =
  | { kind: "dish"; at: string; item: FeedItem }
  // Dishes logged together, and the restaurant rating if it was rated on
  // the same visit: one post you swipe through.
  | {
      kind: "visit";
      at: string;
      items: FeedItem[];
      rating?: RestaurantFeedItem;
    }
  | { kind: "restaurant"; at: string; item: RestaurantFeedItem };
type FeedTab = "popular" | "following" | "recent";
const FEED_TABS: { key: FeedTab; label: string }[] = [
  { key: "popular", label: "Popular" },
  { key: "following", label: "Following" },
  { key: "recent", label: "Recent" },
];
const FEED_SIZE = 30;
// Popular ranks this many of the latest posts by likes and comments.
const POPULAR_POOL = 150;
const REVIEW_SELECT = `
  id,
  user_id,
  rating,
  review_text,
  photo_path,
  video_path,
  created_at,
  date_eaten,
  visit_id,
  review_tags (
    tagged_user_id,
    profiles:tagged_user_id (username, display_name)
  ),
  profiles:user_id (
    username,
    display_name,
    avatar_path
  ),
  dishes (
    id,
    name,
    restaurants (
      id,
      name,
      city,
      country_code,
      brand_id
    )
  ),
  review_reactions (
    user_id,
    reaction
  ),
  review_comments (
    id
  ),
  review_flavors (
    dishes (name, variant_label)
  )
`;
function reviewPopularity(item: FeedItem) {
  return (
    (item.review_reactions ?? []).length + (item.review_comments ?? []).length
  );
}

function popularity(entry: FeedEntry) {
  if (entry.kind === "dish") return reviewPopularity(entry.item);
  if (entry.kind === "visit") {
    return (
      entry.items.reduce((sum, item) => sum + reviewPopularity(item), 0) +
      (entry.rating
        ? entry.rating.likeUserIds.length + entry.rating.commentCount
        : 0)
    );
  }
  return entry.item.likeUserIds.length + entry.item.commentCount;
}

// The user of any kind of post.
function entryUserId(entry: FeedEntry) {
  return entry.kind === "visit" ? entry.items[0].user_id : entry.item.user_id;
}

// Reviews logged together (same visit_id) become one visit post, in the
// order they were logged.
function groupVisits(items: FeedItem[]): FeedEntry[] {
  const groups = new Map<string, FeedItem[]>();
  const entries: FeedEntry[] = [];

  for (const item of items) {
    const key = item.visit_id ?? item.id;
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  for (const group of groups.values()) {
    if (group.length === 1) {
      entries.push({ kind: "dish", at: group[0].created_at, item: group[0] });
    } else {
      const ordered = [...group].sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
      entries.push({
        kind: "visit",
        at: ordered[ordered.length - 1].created_at,
        items: ordered,
      });
    }
  }

  return entries;
}

// Space between dishes while swiping, so they don't touch.
const PAGE_GAP = 24;

// The day as YYYY-MM-DD on the phone's calendar, like reviews.date_eaten.
function localDateKey(iso: string) {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// Puts each restaurant rating into the dish post from the same visit: same
// person, same restaurant (or chain), same day. Ratings with no dish post
// stay their own post.
function attachRatings(
  dishEntries: FeedEntry[],
  ratings: RestaurantFeedItem[],
): FeedEntry[] {
  const entries = [...dishEntries];
  const leftover: FeedEntry[] = [];

  for (const rating of ratings) {
    const day = localDateKey(rating.visited_at);
    const index = entries.findIndex((entry) => {
      if (entry.kind === "restaurant") return false;
      if (entry.kind === "visit" && entry.rating) return false;
      const first = entry.kind === "visit" ? entry.items[0] : entry.item;
      const place = first.dishes?.restaurants;
      if (first.user_id !== rating.user_id || !place) return false;
      const samePlace =
        place.id === rating.restaurantId ||
        (!!rating.brandId && place.brand_id === rating.brandId);
      const visitDay = first.date_eaten ?? localDateKey(first.created_at);
      return samePlace && visitDay === day;
    });

    if (index === -1) {
      leftover.push({ kind: "restaurant", at: rating.visited_at, item: rating });
      continue;
    }

    const entry = entries[index];
    entries[index] =
      entry.kind === "visit"
        ? { ...entry, rating }
        : entry.kind === "dish"
          ? { kind: "visit", at: entry.at, items: [entry.item], rating }
          : entry;
  }

  return [...entries, ...leftover];
}

// Swipe through the dishes of a visit post, with dots for where you are.
type PagerPage = {
  key: string;
  // A function gets whether its page is the one showing (videos play only
  // then).
  content: ReactNode | ((showing: boolean) => ReactNode);
};

function VisitPager({ pages }: { pages: PagerPage[] }) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 ? (
        <ScrollView
          horizontal
          snapToInterval={width + PAGE_GAP}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) =>
            setPage(
              Math.round(
                event.nativeEvent.contentOffset.x / (width + PAGE_GAP),
              ),
            )
          }
        >
          {pages.map((pageItem, index) => (
            <View
              key={pageItem.key}
              style={{
                width,
                marginRight: index < pages.length - 1 ? PAGE_GAP : 0,
              }}
            >
              {typeof pageItem.content === "function"
                ? pageItem.content(index === page)
                : pageItem.content}
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.pagerDots}>
        {pages.map((pageItem, index) => (
          <View
            key={pageItem.key}
            style={[styles.pagerDot, index === page && styles.pagerDotOn]}
          />
        ))}
      </View>
    </View>
  );
}
export default function HomeScreen() {
  const isPremium = useIsPremium();
  const [feeds, setFeeds] = useState<Record<FeedTab, FeedEntry[]>>({
    popular: [],
    following: [],
    recent: [],
  });
  const [tab, setTab] = useState<FeedTab | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedReviews, setExpandedReviews] = useState<string[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // Reviews with a like being saved, so a double tap doesn't send two.
  const [likeSaving, setLikeSaving] = useState<string[]>([]);
  // Only the post with a video that's mostly on screen plays it.
  const [playingCard, setPlayingCard] = useState<string | null>(null);
  const videoCards = useRef(new Map<string, { y: number; height: number }>());
  const viewport = useRef({ y: 0, height: 0 });

  function updatePlayingCard() {
    const { y, height } = viewport.current;
    let best: string | null = null;
    let bestShown = 0;
    for (const [key, card] of videoCards.current) {
      const shown =
        Math.min(card.y + card.height, y + height) - Math.max(card.y, y);
      const fraction = shown / Math.min(card.height, height || card.height);
      if (fraction > 0.6 && fraction > bestShown) {
        best = key;
        bestShown = fraction;
      }
    }
    setPlayingCard((current) => (current === best ? current : best));
  }

  // Cards with a video report where they are, so scrolling can tell which
  // one is on screen.
  function trackVideoCard(key: string, hasVideo: boolean) {
    if (!hasVideo) return undefined;
    return (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;
      videoCards.current.set(key, { y, height });
      updatePlayingCard();
    };
  }
  useFocusEffect(
    useCallback(() => {
      loadFeed();
      // Coming back: play whatever is on screen again.
      const resume = setTimeout(updatePlayingCard, 300);
      // Videos stop while you're on another screen.
      return () => {
        clearTimeout(resume);
        setPlayingCard(null);
      };
    }, []),
  );
  async function loadFeed() {
    setLoading(true);
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      setLoading(false);
      router.replace("/auth");
      return;
    }
    setCurrentUserId(user.id);
    const { data: follows, error: followsError } = await supabase
      .from("follows")
      .select("following_id")
      .eq("follower_id", user.id);
    if (followsError) {
      setLoading(false);
      Alert.alert("Follow error", followsError.message);
      return;
    }
    const followingIds = (follows ?? []).map((row) => row.following_id);
    const feedUserIds = [user.id, ...followingIds];
    try {
      const [following, everyone] = await Promise.all([
        loadEntries(feedUserIds, FEED_SIZE),
        loadEntries(null, POPULAR_POOL),
      ]);
      const popular = [...everyone]
        .sort((a, b) => popularity(b) - popularity(a) || b.at.localeCompare(a.at))
        .slice(0, FEED_SIZE);
      setFeeds({
        popular,
        following,
        recent: everyone.slice(0, FEED_SIZE),
      });
      // Open on Following once it has something in it, otherwise Popular.
      setTab((current) => current ?? (following.length > 0 ? "following" : "popular"));
    } catch (error) {
      Alert.alert(
        "Feed error",
        error instanceof Error ? error.message : "Could not load the feed.",
      );
    } finally {
      setLoading(false);
    }
  }
  // Dish reviews and restaurant ratings, newest first. A null userIds means
  // everyone.
  async function loadEntries(
    userIds: string[] | null,
    limit: number,
  ): Promise<FeedEntry[]> {
    let query = supabase
      .from("reviews")
      .select(REVIEW_SELECT)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (userIds) query = query.in("user_id", userIds);
    const [{ data, error }, restaurantItems] = await Promise.all([
      query,
      loadRestaurantFeed(userIds, limit),
    ]);
    if (error) throw new Error(error.message);
    const entries = attachRatings(
      groupVisits((data ?? []) as unknown as FeedItem[]),
      restaurantItems,
    );
    entries.sort((a, b) => b.at.localeCompare(a.at));
    // Popular and Recent show everyone, so leave out people you blocked or
    // who blocked you.
    const visible = await withoutHiddenUsers(entries, entryUserId);
    return visible.slice(0, limit);
  }
  // A post can appear in more than one tab, so likes update every tab.
  function updateFeeds(change: (entry: FeedEntry) => FeedEntry) {
    setFeeds((current) => ({
      popular: current.popular.map(change),
      following: current.following.map(change),
      recent: current.recent.map(change),
    }));
  }
  // Like or unlike a review right from the feed. Shows the change at once and
  // puts it back if saving fails.
  async function toggleLike(item: FeedItem) {
    if (!currentUserId || likeSaving.includes(item.id)) return;
    const userId = currentUserId;
    const liked = (item.review_reactions ?? []).some(
      (reaction) => reaction.user_id === userId,
    );
    const updateReactions = (
      change: (
        reactions: FeedItem["review_reactions"],
      ) => FeedItem["review_reactions"],
    ) => {
      const update = (review: FeedItem) =>
        review.id === item.id
          ? { ...review, review_reactions: change(review.review_reactions ?? []) }
          : review;
      updateFeeds((entry) => {
        if (entry.kind === "dish") return { ...entry, item: update(entry.item) };
        if (entry.kind === "visit") {
          return { ...entry, items: entry.items.map(update) };
        }
        return entry;
      });
    };
    const unlike = (reactions: FeedItem["review_reactions"]) =>
      reactions.filter((reaction) => reaction.user_id !== userId);
    const like = (reactions: FeedItem["review_reactions"]) => [
      ...reactions,
      { user_id: userId, reaction: "❤️" as const },
    ];
    updateReactions(liked ? unlike : like);
    setLikeSaving((current) => [...current, item.id]);
    const { error } = liked
      ? await supabase
          .from("review_reactions")
          .delete()
          .eq("review_id", item.id)
          .eq("user_id", userId)
      : await supabase.from("review_reactions").insert({
          review_id: item.id,
          user_id: userId,
          reaction: "❤️",
        });
    setLikeSaving((current) => current.filter((id) => id !== item.id));
    if (error) {
      updateReactions(liked ? like : unlike);
      Alert.alert("Like error", error.message);
    }
  }
  // Like or unlike a restaurant rating from the feed, the same way.
  async function toggleRestaurantLike(item: RestaurantFeedItem) {
    if (!currentUserId || likeSaving.includes(item.id)) return;
    const userId = currentUserId;
    const liked = item.likeUserIds.includes(userId);
    const setLikes = (likeUserIds: string[]) =>
      updateFeeds((entry) => {
        if (entry.kind === "restaurant" && entry.item.id === item.id) {
          return { ...entry, item: { ...entry.item, likeUserIds } };
        }
        if (entry.kind === "visit" && entry.rating?.id === item.id) {
          return { ...entry, rating: { ...entry.rating, likeUserIds } };
        }
        return entry;
      });
    setLikes(
      liked
        ? item.likeUserIds.filter((id) => id !== userId)
        : [...item.likeUserIds, userId],
    );
    setLikeSaving((current) => [...current, item.id]);
    const { error } = liked
      ? await supabase
          .from("restaurant_rating_likes")
          .delete()
          .eq("restaurant_rating_id", item.id)
          .eq("user_id", userId)
      : await supabase
          .from("restaurant_rating_likes")
          .insert({ restaurant_rating_id: item.id, user_id: userId });
    setLikeSaving((current) => current.filter((id) => id !== item.id));
    if (error) {
      setLikes(item.likeUserIds);
      Alert.alert("Like error", error.message);
    }
  }
  // Restaurant ratings by the given users (everyone when null). Brand-wide
  // ratings have no location, so they link to any of the brand's.
  async function loadRestaurantFeed(
    userIds: string[] | null,
    limit: number,
  ): Promise<RestaurantFeedItem[]> {
    let query = supabase
      .from("restaurant_ratings")
      .select(
        `
        id,
        user_id,
        rating,
        notes,
        visited_at,
        restaurant_id,
        brand_id,
        photo_path,
        restaurants (id, name, city, country_code, brands (name)),
        restaurant_rating_likes (user_id),
        restaurant_rating_comments (id)
      `,
      )
      .not("rating", "is", null)
      .order("visited_at", { ascending: false })
      .limit(limit);
    if (userIds) query = query.in("user_id", userIds);
    const { data, error } = await query;
    if (error) {
      console.log("Restaurant feed error:", error.message);
      return [];
    }
    type Row = {
      id: string;
      user_id: string;
      rating: number;
      notes: string | null;
      visited_at: string;
      restaurant_id: string | null;
      brand_id: string | null;
      photo_path: string | null;
      restaurants: {
        id: string;
        name: string;
        city: string | null;
        country_code: string | null;
        brands: { name: string } | null;
      } | null;
      restaurant_rating_likes: { user_id: string }[] | null;
      restaurant_rating_comments: { id: string }[] | null;
    };
    const rows = (data ?? []) as unknown as Row[];
    // Friends tagged on visits logged without dishes.
    const { data: tagRows, error: tagsError } = rows.length
      ? await supabase
          .from("restaurant_rating_tags")
          .select("restaurant_rating_id, tagged_user_id")
          .in(
            "restaurant_rating_id",
            rows.map((row) => row.id),
          )
      : { data: [], error: null };
    if (tagsError) console.log("Restaurant tags error:", tagsError.message);
    const tags = (tagRows ?? []) as {
      restaurant_rating_id: string;
      tagged_user_id: string;
    }[];
    const brandIds = [
      ...new Set(
        rows.filter((row) => !row.restaurant_id).map((row) => row.brand_id!),
      ),
    ];
    const ids = [
      ...new Set([
        ...rows.map((row) => row.user_id),
        ...tags.map((tag) => tag.tagged_user_id),
      ]),
    ];
    const [{ data: brands }, { data: brandLocations }, { data: profiles }] =
      await Promise.all([
        brandIds.length
          ? supabase.from("brands").select("id, name").in("id", brandIds)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        brandIds.length
          ? supabase
              .from("restaurants")
              .select("id, brand_id")
              .in("brand_id", brandIds)
          : Promise.resolve({ data: [] as { id: string; brand_id: string }[] }),
        ids.length
          ? supabase
              .from("profiles")
              .select("id, username, display_name, avatar_path")
              .in("id", ids)
          : Promise.resolve({
              data: [] as {
                id: string;
                username: string;
                display_name: string | null;
                avatar_path: string | null;
              }[],
            }),
      ]);
    const brandName = new Map((brands ?? []).map((b) => [b.id, b.name]));
    const brandLocation = new Map(
      (brandLocations ?? []).map((l) => [l.brand_id, l.id]),
    );
    const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));
    return rows.flatMap((row) => {
      const restaurantId =
        row.restaurant_id ?? brandLocation.get(row.brand_id ?? "");
      if (!restaurantId) return [];
      return [
        {
          id: row.id,
          user_id: row.user_id,
          rating: Number(row.rating),
          notes: row.notes?.trim() || null,
          visited_at: row.visited_at,
          restaurantId,
          brandId: row.brand_id,
          restaurantName: row.restaurant_id
            ? (row.restaurants?.brands?.name ?? row.restaurants?.name ?? "")
            : (brandName.get(row.brand_id ?? "") ?? ""),
          city: row.restaurant_id ? (row.restaurants?.city ?? null) : null,
          countryCode: row.restaurants?.country_code ?? null,
          profiles: profileById.get(row.user_id) ?? null,
          photoPath: row.photo_path,
          likeUserIds: (row.restaurant_rating_likes ?? []).map(
            (like) => like.user_id,
          ),
          commentCount: (row.restaurant_rating_comments ?? []).length,
          tagged: tags
            .filter((tag) => tag.restaurant_rating_id === row.id)
            .flatMap((tag) => {
              const profile = profileById.get(tag.tagged_user_id);
              return profile
                ? [{ id: profile.id, username: profile.username }]
                : [];
            }),
        },
      ];
    });
  }
  function formatDate(date: string | null, fallback: string) {
    if (date) {
      return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
    return new Date(fallback).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  function toggleExpanded(reviewId: string) {
    setExpandedReviews((old) =>
      old.includes(reviewId)
        ? old.filter((id) => id !== reviewId)
        : [...old, reviewId],
    );
  }
  function openReview(reviewId: string) {
    router.push({ pathname: "/review/[id]", params: { id: reviewId } });
  }
  function getPhotoUrl(path: string) {
    const { data } = supabase.storage.from("review-photos").getPublicUrl(path);
    return data.publicUrl;
  }
  function getProfilePhotoUrl(path: string) {
    const { data } = supabase.storage.from("profile-photos").getPublicUrl(path);
    return data.publicUrl;
  }
  function renderUserRow(
    userId: string,
    profile: FeedItem["profiles"],
    dateLine: string,
  ) {
    const isOwnPost = userId === currentUserId;
    const profilePhotoUrl = profile?.avatar_path
      ? getProfilePhotoUrl(profile.avatar_path)
      : null;
    return (
      <TouchableOpacity
        onPress={() => {
          if (isOwnPost) {
            router.push("/profile");
          } else {
            router.push(`/user/${userId}`);
          }
        }}
      >
        <View style={styles.userRow}>
          {profilePhotoUrl ? (
            <Image
              source={{
                uri: profilePhotoUrl,
              }}
              style={styles.avatarImage}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {(profile?.display_name || profile?.username || "U")
                  .charAt(0)
                  .toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.userInfo}>
            <Text style={styles.userName}>
              {profile?.display_name || profile?.username || "User"}
              {isOwnPost ? " · You" : ""}
            </Text>
            <Text style={styles.userHandle}>
              @{profile?.username ?? "unknown"}
            </Text>
            <Text style={styles.date}>{dateLine}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  }
  // The video slide: you trying it, before swiping to the rating.
  function renderVideoPage(item: FeedItem, playing: boolean) {
    const restaurant = item.dishes?.restaurants;
    return (
      <View>
        <ReviewVideo uri={getPhotoUrl(item.video_path!)} active={playing} />
        <View style={styles.videoCaption} pointerEvents="none">
          <Text style={styles.videoDish} numberOfLines={1}>
            {item.dishes
              ? withFlavors(item.dishes.name, item.review_flavors)
              : "Unknown dish"}
          </Text>
          {restaurant ? (
            <Text style={styles.videoRestaurant} numberOfLines={1}>
              {restaurant.name}
            </Text>
          ) : null}
        </View>
        <Text style={styles.videoHint}>Swipe for the rating →</Text>
      </View>
    );
  }

  // A dish's slides: its video first when it has one, then the rating.
  function dishPages(item: FeedItem, cardKey: string): PagerPage[] {
    const ratingPage = { key: item.id, content: renderDishPage(item) };
    if (!item.video_path) return [ratingPage];
    return [
      {
        key: `${item.id}-video`,
        content: (showing: boolean) =>
          renderVideoPage(item, showing && playingCard === cardKey),
      },
      ratingPage,
    ];
  }

  function renderPages(pages: PagerPage[]) {
    if (pages.length === 1 && typeof pages[0].content !== "function") {
      return pages[0].content;
    }
    return <VisitPager pages={pages} />;
  }

  function renderDishPage(item: FeedItem) {
    const commentCount = item.review_comments?.length ?? 0;
    const expanded = expandedReviews.includes(item.id);
    const reviewText = item.review_text ?? "";
    const isLong = reviewText.length > 240;
    const visibleText =
      isLong && !expanded
        ? reviewText.slice(0, 240).trimEnd() + "…"
        : reviewText;
    const restaurant = item.dishes?.restaurants;
    const likeCount = (item.review_reactions ?? []).length;
    const liked = (item.review_reactions ?? []).some(
      (reaction) => reaction.user_id === currentUserId,
    );
    const photoUrl = item.photo_path
      ? getPhotoUrl(item.photo_path)
      : null;
    return (
      <>
        <View style={styles.foodRow}>
          {photoUrl ? null : (
            <View style={styles.dishIconTile}>
              <Text style={styles.dishIconText}>
                {dishIcon(item.dishes?.name ?? "")}
              </Text>
            </View>
          )}
          <View style={styles.foodInfo}>
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: "/review/[id]",
                  params: {
                    id: item.id,
                  },
                })
              }
            >
              <Text style={styles.dishName}>
                {item.dishes
                  ? withFlavors(item.dishes.name, item.review_flavors)
                  : "Unknown dish"}
              </Text>
            </TouchableOpacity>
            {restaurant ? (
              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: "/restaurant/[id]",
                    params: {
                      id: restaurant.id,
                    },
                  })
                }
              >
                <Text style={styles.restaurantLink}>
                  {withFlag(restaurant.name, restaurant.country_code)}
                  {restaurant.city ? ` · ${restaurant.city}` : ""}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.restaurantName}>
                Unknown restaurant
              </Text>
            )}
          </View>
          <Text style={styles.rating}>
            {formatRating(item.rating, isPremium)}★
          </Text>
        </View>
        {photoUrl ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => openReview(item.id)}
          >
            <Image
              source={{ uri: photoUrl }}
              style={styles.reviewPhoto}
              resizeMode="cover"
            />
          </TouchableOpacity>
        ) : null}
        {reviewText.length > 0 ? (
          <View>
            <Text style={styles.review}>{visibleText}</Text>
            {isLong ? (
              <TouchableOpacity onPress={() => toggleExpanded(item.id)}>
                <Text style={styles.readMore}>
                  {expanded ? "Show less" : "Read more"}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {(item.review_tags ?? []).length > 0 ? (
          <View style={styles.wentWithRow}>
            <Text style={styles.wentWithLabel}>Went with </Text>
            {(item.review_tags ?? []).map((tag, i) => (
              <TouchableOpacity
                key={tag.tagged_user_id}
                onPress={() => router.push(`/user/${tag.tagged_user_id}`)}
              >
                <Text style={styles.tagLink}>
                  @{tag.profiles?.username ?? "user"}
                  {i < item.review_tags.length - 1 ? ", " : ""}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <View style={styles.engagementRow}>
          {/* Every reaction counts as a like. */}
          <TouchableOpacity
            style={styles.engagementItem}
            onPress={() => toggleLike(item)}
            hitSlop={10}
            accessibilityLabel={liked ? "Unlike" : "Like"}
          >
            <Text style={[styles.heart, liked && styles.heartOn]}>
              {liked ? "♥" : "♡"}
            </Text>
            {likeCount > 0 ? (
              <Text style={styles.engagementText}>{likeCount}</Text>
            ) : null}
          </TouchableOpacity>
          {commentCount > 0 ? (
            <Text style={styles.commentCount}>
              {commentCount} {commentCount === 1 ? "comment" : "comments"}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity onPress={() => openReview(item.id)}>
          <Text style={styles.viewReview}>
            {commentCount > 0 ? "View comments" : "Add a comment"}
          </Text>
        </TouchableOpacity>
      </>
    );
  }
  function renderRestaurantPage(item: RestaurantFeedItem) {
    const openRestaurant = () =>
      router.push({
        pathname: "/restaurant/[id]",
        params: { id: item.restaurantId },
      });
    const openVisit = () =>
      router.push({ pathname: "/visit/[id]", params: { id: item.id } });
    const liked = !!currentUserId && item.likeUserIds.includes(currentUserId);
    return (
      <>
        <View style={styles.foodRow}>
          <View style={styles.foodInfo}>
            <TouchableOpacity onPress={openVisit}>
              <Text style={styles.restaurantLabel}>Rated the restaurant</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={openRestaurant}>
              <Text style={styles.dishName}>
                {withFlag(item.restaurantName, item.countryCode)}
                {item.city ? ` · ${item.city}` : ""}
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.rating}>
            {formatRating(item.rating, isPremium)}★
          </Text>
        </View>
        {item.photoPath ? (
          <TouchableOpacity activeOpacity={0.85} onPress={openVisit}>
            <Image
              source={{ uri: getPhotoUrl(item.photoPath) }}
              style={styles.reviewPhoto}
              resizeMode="cover"
            />
          </TouchableOpacity>
        ) : null}
        {item.notes ? <Text style={styles.review}>{item.notes}</Text> : null}
        {item.tagged.length > 0 ? (
          <View style={styles.wentWithRow}>
            <Text style={styles.wentWithLabel}>Went with </Text>
            {item.tagged.map((friend, i) => (
              <TouchableOpacity
                key={friend.id}
                onPress={() =>
                  friend.id === currentUserId
                    ? router.push("/profile")
                    : router.push(`/user/${friend.id}`)
                }
              >
                <Text style={styles.tagLink}>
                  @{friend.username}
                  {i < item.tagged.length - 1 ? ", " : ""}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <View style={styles.engagementRow}>
          <TouchableOpacity
            style={styles.engagementItem}
            onPress={() => toggleRestaurantLike(item)}
            hitSlop={10}
            accessibilityLabel={liked ? "Unlike" : "Like"}
          >
            <Text style={[styles.heart, liked && styles.heartOn]}>
              {liked ? "♥" : "♡"}
            </Text>
            {item.likeUserIds.length > 0 ? (
              <Text style={styles.engagementText}>
                {item.likeUserIds.length}
              </Text>
            ) : null}
          </TouchableOpacity>
          {item.commentCount > 0 ? (
            <Text style={styles.commentCount}>
              {item.commentCount}{" "}
              {item.commentCount === 1 ? "comment" : "comments"}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity onPress={openVisit}>
          <Text style={styles.viewReview}>
            {item.commentCount > 0 ? "View comments" : "Add a comment"}
          </Text>
        </TouchableOpacity>
      </>
    );
  }
  // The restaurant rating in a visit post: a box above the dishes, so it
  // reads as the rating for the whole visit rather than another dish.
  function renderRestaurantBanner(item: RestaurantFeedItem) {
    const openVisit = () =>
      router.push({ pathname: "/visit/[id]", params: { id: item.id } });
    const liked = !!currentUserId && item.likeUserIds.includes(currentUserId);
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={openVisit}
        style={styles.restaurantBanner}
      >
        <View style={styles.restaurantBannerBody}>
          <Text style={styles.restaurantBannerLabel}>
            🏠 THE RESTAURANT
          </Text>
          <View style={styles.restaurantBannerTop}>
            <Text style={styles.restaurantBannerName} numberOfLines={1}>
              {withFlag(item.restaurantName, item.countryCode)}
            </Text>
            <Text style={styles.restaurantBannerRating}>
              {formatRating(item.rating, isPremium)}★
            </Text>
          </View>
          {item.notes ? (
            <Text style={styles.restaurantBannerNotes} numberOfLines={3}>
              {item.notes}
            </Text>
          ) : null}
          <View style={styles.restaurantBannerFooter}>
            <TouchableOpacity
              style={styles.engagementItem}
              onPress={() => toggleRestaurantLike(item)}
              hitSlop={10}
              accessibilityLabel={liked ? "Unlike" : "Like"}
            >
              <Text style={[styles.heart, liked && styles.heartOn]}>
                {liked ? "♥" : "♡"}
              </Text>
              {item.likeUserIds.length > 0 ? (
                <Text style={styles.engagementText}>
                  {item.likeUserIds.length}
                </Text>
              ) : null}
            </TouchableOpacity>
            <Text style={styles.commentCount}>
              {item.commentCount > 0
                ? `${item.commentCount} ${item.commentCount === 1 ? "comment" : "comments"}`
                : "Add a comment"}
            </Text>
          </View>
        </View>
        {item.photoPath ? (
          <Image
            source={{ uri: getPhotoUrl(item.photoPath) }}
            style={styles.restaurantBannerPhoto}
            resizeMode="cover"
          />
        ) : null}
      </TouchableOpacity>
    );
  }

  function renderRestaurantCard(item: RestaurantFeedItem) {
    return (
      <View key={`restaurant-${item.id}`} style={styles.card}>
        {renderUserRow(
          item.user_id,
          item.profiles,
          `Visited ${formatDate(null, item.visited_at)}`,
        )}
        {renderRestaurantPage(item)}
      </View>
    );
  }
  if (loading && tab === null) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  const activeTab = tab ?? "popular";
  const feed = feeds[activeTab];
  return (
    <ScrollView
      contentContainerStyle={styles.container}
      scrollEventThrottle={100}
      onLayout={(event) => {
        viewport.current.height = event.nativeEvent.layout.height;
        updatePlayingCard();
      }}
      onScroll={(event) => {
        viewport.current.y = event.nativeEvent.contentOffset.y;
        updatePlayingCard();
      }}
    >
      <Text style={styles.title}>Wotri</Text>
      <Text style={styles.subtitle}>
        See what you and your friends are eating.
      </Text>
      <View style={styles.tabs}>
        {FEED_TABS.map(({ key, label }) => (
          <TouchableOpacity
            key={key}
            style={[styles.tabButton, activeTab === key && styles.tabButtonActive]}
            onPress={() => {
              // Each tab lays out its own cards.
              videoCards.current.clear();
              setPlayingCard(null);
              setTab(key);
            }}
          >
            <Text
              style={[styles.tabText, activeTab === key && styles.tabTextActive]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {feed.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>
            {activeTab === "following"
              ? "Nothing from your friends yet"
              : "No reviews yet"}
          </Text>
          <Text style={styles.emptyText}>
            {activeTab === "following"
              ? "Follow people in Discover or log a dish to fill this tab."
              : "Be the first: log a dish from the Log tab."}
          </Text>
        </View>
      ) : (
        feed.map((entry) => {
          if (entry.kind === "restaurant") {
            return renderRestaurantCard(entry.item);
          }
          if (entry.kind === "visit") {
            const first = entry.items[0];
            const count = entry.items.length;
            const cardKey = `visit-${first.id}`;
            return (
              <View
                key={cardKey}
                style={styles.card}
                onLayout={trackVideoCard(
                  cardKey,
                  entry.items.some((item) => item.video_path),
                )}
              >
                {renderUserRow(
                  first.user_id,
                  first.profiles,
                  `${count === 1 ? "Ate 1 dish" : `Ate ${count} dishes`} · ${formatDate(first.date_eaten, first.created_at)}`,
                )}
                {entry.rating ? renderRestaurantBanner(entry.rating) : null}
                {renderPages(
                  entry.items.flatMap((item) => dishPages(item, cardKey)),
                )}
              </View>
            );
          }
          const item = entry.item;
          return (
            <View
              key={item.id}
              style={styles.card}
              onLayout={trackVideoCard(item.id, Boolean(item.video_path))}
            >
              {renderUserRow(
                item.user_id,
                item.profiles,
                `Eaten ${formatDate(item.date_eaten, item.created_at)}`,
              )}
              {renderPages(dishPages(item, item.id))}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 70,
    paddingBottom: 40,
    backgroundColor: Palette.background,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: Palette.background,
  },
  title: {
    color: Palette.text,
    fontSize: 30,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 16,
    color: Palette.textSecondary,
    marginTop: 8,
    marginBottom: 24,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: Palette.surface,
    borderRadius: 10,
    padding: 3,
    marginBottom: 6,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: "center",
  },
  tabButtonActive: {
    backgroundColor: Palette.elevated,
  },
  tabText: {
    color: Palette.textMuted,
    fontSize: 14,
    fontWeight: "600",
  },
  tabTextActive: {
    color: Palette.accent,
  },
  emptyState: {
    marginTop: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 12,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 18,
    fontWeight: "600",
  },
  emptyText: {
    fontSize: 15,
    color: Palette.textMuted,
    marginTop: 6,
    lineHeight: 21,
  },
  pagerDots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    marginTop: 10,
  },
  pagerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Palette.borderStrong,
  },
  pagerDotOn: {
    backgroundColor: Palette.accent,
  },
  card: {
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
  },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Palette.elevated,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  avatarImage: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Palette.elevated,
    marginRight: 12,
  },
  avatarText: {
    color: Palette.text,
    fontSize: 17,
    fontWeight: "700",
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: "700",
  },
  userHandle: {
    fontSize: 13,
    color: Palette.accent,
    marginTop: 2,
  },
  foodRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  foodInfo: {
    flex: 1,
    paddingRight: 16,
  },
  // Stands in for the photo on reviews without one.
  dishIconTile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    marginRight: 12,
    backgroundColor: Palette.elevated,
    alignItems: "center",
    justifyContent: "center",
  },
  dishIconText: {
    fontSize: 22,
  },
  dishName: {
    color: Palette.text,
    fontSize: 18,
    fontWeight: "600",
  },
  restaurantName: {
    fontSize: 14,
    color: Palette.textSecondary,
    marginTop: 3,
  },
  restaurantLink: {
    fontSize: 14,
    color: Palette.textBody,
    marginTop: 3,
    fontWeight: "600",
  },
  videoCaption: {
    position: "absolute",
    left: 12,
    right: 52,
    bottom: 12,
  },
  videoDish: {
    fontSize: 17,
    fontWeight: "700",
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowRadius: 6,
  },
  videoRestaurant: {
    fontSize: 14,
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowRadius: 6,
  },
  videoHint: {
    marginTop: 8,
    fontSize: 13,
    color: Palette.textMuted,
    textAlign: "right",
  },
  restaurantBanner: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 14,
    padding: 12,
    borderRadius: 12,
    borderLeftWidth: 3,
    borderLeftColor: Palette.accent,
    backgroundColor: Palette.surface,
  },
  restaurantBannerBody: {
    flex: 1,
  },
  restaurantBannerLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: Palette.accent,
    marginBottom: 4,
  },
  restaurantBannerTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  restaurantBannerName: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: Palette.text,
  },
  restaurantBannerRating: {
    fontSize: 16,
    fontWeight: "700",
    color: Palette.text,
  },
  restaurantBannerNotes: {
    marginTop: 4,
    fontSize: 14,
    color: Palette.textBody,
  },
  restaurantBannerFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 8,
  },
  restaurantBannerPhoto: {
    width: 72,
    height: 72,
    borderRadius: 8,
    alignSelf: "center",
  },
  restaurantLabel: {
    fontSize: 13,
    color: Palette.textMuted,
    fontWeight: "600",
    marginBottom: 2,
  },
  rating: {
    color: Palette.accent,
    fontSize: 18,
    fontWeight: "700",
  },
  reviewPhoto: {
    width: "100%",
    aspectRatio: 4 / 3,
    borderRadius: 14,
    marginTop: 14,
    backgroundColor: Palette.elevated,
  },
  review: {
    color: Palette.text,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 12,
  },
  engagementRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
  },
  engagementItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heart: {
    fontSize: 22,
    color: Palette.text,
  },
  heartOn: {
    color: Palette.danger,
  },
  engagementText: {
    fontSize: 14,
    color: Palette.textSecondary,
    fontWeight: "600",
  },
  commentCount: {
    fontSize: 13,
    color: Palette.textMuted,
    fontWeight: "600",
  },
  date: {
    fontSize: 12,
    color: Palette.textMuted,
    marginTop: 3,
  },
  readMore: {
    fontSize: 14,
    color: Palette.textSecondary,
    fontWeight: "700",
    marginTop: 5,
  },
  wentWithRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 12,
  },
  wentWithLabel: {
    fontSize: 14,
    color: Palette.textSecondary,
  },
  tagLink: {
    fontSize: 14,
    fontWeight: "600",
    color: Palette.accent,
  },
  viewReview: {
    fontSize: 13,
    color: Palette.textMuted,
    marginTop: 10,
    fontWeight: "600",
  },
});
