import { router, useFocusEffect, useLocalSearchParams } from "expo-router";

import { useHeaderHeight } from "@react-navigation/elements";

import { useCallback, useState } from "react";

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import { Avatar } from "@/components/avatar";
import {
  CommentBar,
  CommentThreads,
  LikeBar,
  REVIEW_COMMENTS,
  useComments,
} from "@/components/comments";
import { ContentMenu } from "@/components/content-menu";
import { useCoverPinActions } from "@/components/cover-pin-controls";
import { fetchHiddenUserIds } from "@/lib/moderation";
import { formatRating, useIsPremium } from "@/lib/ratings";
import { withFlag } from "@/lib/countries";
import { dishLabel, flavorList, type ReviewFlavorRow } from "@/lib/dishes";
import { supabase } from "@/lib/supabase";
import { ReviewVideo } from "@/components/review-video";
import { Palette } from "@/constants/theme";

type Review = {
  id: string;

  user_id: string;

  rating: number;

  review_text: string | null;

  photo_path: string | null;
  video_path?: string | null;

  date_eaten: string;

  created_at: string;

  profiles: {
    username: string;

    display_name: string | null;

    avatar_path: string | null;
  } | null;

  review_flavors: ReviewFlavorRow[];

  dishes: {
    id: string;

    name: string;

    discontinued_at?: string | null;

    restaurants: {
      id: string;

      name: string;

      city: string | null;

      country_code: string | null;
    } | null;
  } | null;
};

type TaggedFriend = {
  id: string;
  username: string;
  display_name: string | null;
};

type ReactionType = "😂" | "🔥" | "🤤" | "❤️";

type ReactionRow = {
  user_id: string;

  reaction: ReactionType;
};

export default function ReviewDetailScreen() {
  const isPremium = useIsPremium();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [review, setReview] = useState<Review | null>(null);

  const [loading, setLoading] = useState(true);

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [deletingReview, setDeletingReview] = useState(false);

  const [reactionRows, setReactionRows] = useState<ReactionRow[]>([]);

  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);

  const [reactionSaving, setReactionSaving] = useState(false);

  const [taggedFriends, setTaggedFriends] = useState<TaggedFriend[]>([]);

  const comments = useComments(REVIEW_COMMENTS, id, currentUserId);

  const headerHeight = useHeaderHeight();

  const pinActions = useCoverPinActions(String(id ?? ""), !!review?.photo_path);

  useFocusEffect(
    useCallback(() => {
      loadReview();
    }, [id]),
  );

  async function loadReview() {
    if (!id) {
      return;
    }

    setLoading(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    setCurrentUserId(user?.id ?? null);

    const { data, error } = await supabase

      .from("reviews")

      .select(
        `

          id,

          user_id,

          rating,

          review_text,

          photo_path,

          video_path,

          date_eaten,

          created_at,

          profiles:user_id (

            username,

            display_name,

            avatar_path

          ),

          dishes (

            id,

            name,

            discontinued_at,

            restaurants (

              id,

              name,

              city,

              country_code

            )

          ),

          review_flavors (

            dishes (name, variant_label)

          )

        `,
      )

      .eq("id", id)

      .maybeSingle();

    if (error) {
      setLoading(false);

      Alert.alert(
        "Review error",

        error.message,
      );

      return;
    }

    const loadedReview = (data ?? null) as unknown as Review | null;

    // A review by someone blocked (either way) isn't shown.
    if (
      loadedReview &&
      (await fetchHiddenUserIds()).has(loadedReview.user_id)
    ) {
      setReview(null);
      setLoading(false);
      return;
    }

    setReview(loadedReview);

    // Load friends tagged in this review. Their tags are separate from diary entries.
    const { data: tagRows, error: tagError } = await supabase
      .from("review_tags")
      .select("tagged_user_id")
      .eq("review_id", id);

    if (tagError) {
      console.log("Review tags error:", tagError.message);
      setTaggedFriends([]);
    } else {
      const taggedIds = (tagRows ?? []).map((row) => row.tagged_user_id);
      if (taggedIds.length === 0) {
        setTaggedFriends([]);
      } else {
        const { data: friendProfiles, error: profilesError } = await supabase
          .from("profiles")
          .select("id, username, display_name")
          .in("id", taggedIds);

        if (profilesError) {
          console.log("Tagged profiles error:", profilesError.message);
          setTaggedFriends([]);
        } else {
          setTaggedFriends((friendProfiles ?? []) as TaggedFriend[]);
        }
      }
    }

    const {
      data: reactionData,

      error: reactionError,
    } = await supabase

      .from("review_reactions")

      .select("user_id, reaction")

      .eq("review_id", id);

    if (reactionError) {
      setLoading(false);

      Alert.alert(
        "Reaction error",

        reactionError.message,
      );

      return;
    }

    const rows = (reactionData ?? []) as ReactionRow[];

    setReactionRows(rows);

    if (user) {
      const ownReaction = rows.find((row) => row.user_id === user.id);

      setMyReaction(ownReaction?.reaction ?? null);
    } else {
      setMyReaction(null);
    }

    const commentError = await comments.load();

    if (commentError) {
      setLoading(false);
      Alert.alert("Comment error", commentError);
      return;
    }

    setLoading(false);
  }

  async function deleteReview() {
    if (!id || !currentUserId || deletingReview) {
      return;
    }

    setDeletingReview(true);

    const reviewFiles = [review?.photo_path, review?.video_path].filter(
      (path): path is string => Boolean(path),
    );

    if (reviewFiles.length > 0) {
      const { error: photoDeleteError } = await supabase.storage

        .from("review-photos")

        .remove(reviewFiles);

      if (photoDeleteError) {
        console.log(
          "Photo delete error:",

          photoDeleteError.message,
        );
      }
    }

    const { error } = await supabase

      .from("reviews")

      .delete()

      .eq("id", id)

      .eq(
        "user_id",

        currentUserId,
      );

    setDeletingReview(false);

    if (error) {
      Alert.alert(
        "Delete error",

        error.message,
      );

      return;
    }

    router.replace("/");
  }

  function confirmDeleteReview() {
    if (deletingReview) return;

    Alert.alert(
      "Delete review?",

      "This will permanently delete this review, its photo, reactions, and comments.",

      [
        {
          text: "Cancel",

          style: "cancel",
        },

        {
          text: "Delete",

          style: "destructive",

          onPress: deleteReview,
        },
      ],
    );
  }

  // One kind of reaction now: a like. Older emoji reactions count as likes.
  async function toggleLike() {
    if (!id || !currentUserId || reactionSaving) {
      return;
    }

    setReactionSaving(true);

    const { error } = myReaction
      ? await supabase
          .from("review_reactions")
          .delete()
          .eq("review_id", id)
          .eq("user_id", currentUserId)
      : await supabase.from("review_reactions").insert({
          review_id: id,
          user_id: currentUserId,
          reaction: "❤️",
        });

    setReactionSaving(false);

    if (error) {
      Alert.alert("Like error", error.message);
      return;
    }

    setReactionRows((current) =>
      myReaction
        ? current.filter((row) => row.user_id !== currentUserId)
        : [...current, { user_id: currentUserId, reaction: "❤️" }],
    );

    setMyReaction(myReaction ? null : "❤️");
  }

  function formatDate(date: string) {
    const parsedDate = new Date(`${date}T00:00:00`);

    return parsedDate.toLocaleDateString(
      undefined,

      {
        month: "long",

        day: "numeric",

        year: "numeric",
      },
    );
  }

  function getPhotoUrl(path: string) {
    const { data } = supabase.storage

      .from("review-photos")

      .getPublicUrl(path);

    return data.publicUrl;
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!review) {
    return (
      <View style={styles.centered}>
        <Text style={styles.notFound}>This review isn’t available.</Text>
      </View>
    );
  }

  const isOwnReview = review.user_id === currentUserId;

  const photoUrl = review.photo_path ? getPhotoUrl(review.photo_path) : null;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.userHeader}>
          <TouchableOpacity
            style={styles.userRow}
            onPress={() => {
              if (isOwnReview) {
                router.push("/profile");
              } else {
                router.push(`/user/${review.user_id}`);
              }
            }}
          >
            <Avatar
              path={review.profiles?.avatar_path}
              name={review.profiles?.display_name || review.profiles?.username}
              size={48}
              marginRight={14}
            />

            <View style={styles.userInfo}>
              <Text style={styles.userName}>
                {review.profiles?.display_name ||
                  review.profiles?.username ||
                  "User"}

                {isOwnReview ? " · You" : ""}
              </Text>

              <Text style={styles.userHandle}>
                @{review.profiles?.username ?? "unknown"}
              </Text>
            </View>
          </TouchableOpacity>

          <ContentMenu
            targetType="review"
            targetId={String(review.id)}
            authorId={review.user_id}
            authorName={
              review.profiles?.display_name ||
              review.profiles?.username ||
              "this user"
            }
            onBlocked={() => router.back()}
            actions={[
              ...(isOwnReview
                ? [
                    {
                      label: "Edit review",
                      onPress: () =>
                        router.push({
                          pathname: "/review/edit/[id]",
                          params: { id: review.id },
                        }),
                    },
                    {
                      label: "Delete review",
                      destructive: true,
                      onPress: confirmDeleteReview,
                    },
                  ]
                : []),
              ...pinActions,
            ]}
          />
        </View>

        <View>
          <View style={styles.foodRow}>
            <View style={styles.foodInfo}>
              {review.dishes ? (
                <TouchableOpacity
                  onPress={() =>
                    router.push({
                      pathname: "/dish/[id]",

                      params: {
                        id: review.dishes!.id,
                      },
                    })
                  }
                >
                  <Text style={styles.dishLink}>
                    {dishLabel(review.dishes)}
                  </Text>
                  {flavorList(review.review_flavors) ? (
                    <Text style={styles.flavors}>
                      {flavorList(review.review_flavors)}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              ) : (
                <Text style={styles.dishName}>Unknown dish</Text>
              )}

              {review.dishes?.restaurants ? (
                <TouchableOpacity
                  onPress={() =>
                    router.push({
                      pathname: "/restaurant/[id]",

                      params: {
                        id: review.dishes!.restaurants!.id,
                      },
                    })
                  }
                >
                  <Text style={styles.restaurantLink}>
                    {withFlag(
                      review.dishes.restaurants.name,
                      review.dishes.restaurants.country_code,
                    )}

                    {review.dishes.restaurants.city
                      ? ` · ${review.dishes.restaurants.city}`
                      : ""}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.restaurantName}>Unknown restaurant</Text>
              )}
            </View>

            <Text style={styles.rating}>
              {formatRating(review.rating, isPremium)}★
            </Text>
          </View>

          {review.video_path ? (
            <ReviewVideo
              uri={getPhotoUrl(review.video_path)}
              active
              style={styles.reviewVideo}
            />
          ) : null}

          {photoUrl ? (
            <Image
              source={{
                uri: photoUrl,
              }}
              style={styles.reviewPhoto}
              resizeMode="cover"
            />
          ) : null}

          {review.review_text ? (
            <Text style={styles.reviewText}>{review.review_text}</Text>
          ) : (
            <Text style={styles.noReviewText}>No written review.</Text>
          )}

          {taggedFriends.length > 0 ? (
            <View style={styles.taggedFriendsRow}>
              <Text style={styles.taggedFriendsLabel}>Went with </Text>
              {taggedFriends.map((friend, index) => (
                <View key={friend.id} style={styles.taggedFriendItem}>
                  {index > 0 ? (
                    <Text style={styles.taggedFriendsLabel}>, </Text>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => router.push(`/user/${friend.id}`)}
                    accessibilityRole="link"
                  >
                    <Text style={styles.taggedFriendLink}>
                      @{friend.username}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}

          <Text style={[styles.date, styles.dateRow]}>
            Eaten {formatDate(review.date_eaten)}
          </Text>
        </View>

        <LikeBar
          liked={!!myReaction}
          likeCount={reactionRows.length}
          commentCount={comments.comments.length}
          onToggle={toggleLike}
          disabled={reactionSaving}
        />

        <CommentThreads state={comments} postAuthorId={review.user_id} />
      </ScrollView>

      <CommentBar state={comments} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,

    backgroundColor: Palette.background,
  },

  container: {
    flexGrow: 1,

    padding: 24,

    paddingTop: 70,

    paddingBottom: 60,

    backgroundColor: Palette.background,
  },

  centered: {
    flex: 1,

    justifyContent: "center",

    alignItems: "center",

    backgroundColor: Palette.background,
  },

  notFound: {
    fontSize: 16,

    color: Palette.textSecondary,
  },

  userHeader: {
    flexDirection: "row",

    alignItems: "center",

    marginBottom: 24,
  },

  userRow: {
    flex: 1,

    flexDirection: "row",

    alignItems: "center",
  },

  userInfo: {
    flex: 1,
  },

  userName: {
    color: Palette.text,
    fontSize: 17,

    fontWeight: "700",
  },

  userHandle: {
    fontSize: 14,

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

  dishName: {
    color: Palette.text,
    fontSize: 24,

    fontWeight: "700",
  },

  dishLink: {
    color: Palette.text,
    fontSize: 24,

    fontWeight: "700",
  },

  flavors: {
    fontSize: 16,
    color: Palette.accent,
    fontWeight: "600",
    marginTop: 4,
  },

  restaurantName: {
    fontSize: 15,

    color: Palette.textSecondary,

    marginTop: 5,
  },

  restaurantLink: {
    fontSize: 15,

    color: Palette.textBody,

    fontWeight: "600",

    marginTop: 5,
  },

  rating: {
    color: Palette.accent,
    fontSize: 22,

    fontWeight: "700",
  },

  reviewVideo: {
    marginTop: 16,
  },

  reviewPhoto: {
    width: "100%",

    aspectRatio: 4 / 3,

    borderRadius: 12,

    marginTop: 20,

    backgroundColor: Palette.elevated,
  },

  reviewText: {
    color: Palette.text,
    fontSize: 17,

    lineHeight: 25,

    marginTop: 22,
  },

  noReviewText: {
    fontSize: 15,

    color: Palette.textMuted,

    fontStyle: "italic",

    marginTop: 22,
  },

  taggedFriendsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginTop: 18,
  },
  taggedFriendsLabel: {
    fontSize: 14,
    color: Palette.textSecondary,
  },
  taggedFriendItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  taggedFriendLink: {
    fontSize: 14,
    color: Palette.accent,
    fontWeight: "700",
  },
  date: {
    fontSize: 13,

    color: Palette.textMuted,
  },

  dateRow: {
    marginTop: 20,
  },
});
