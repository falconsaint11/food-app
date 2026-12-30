import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Image,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';

import { getBrandLocationIds } from '@/lib/brands';
import { fetchMutualFollowers, type TaggableFriend } from '@/lib/friends';
import { fetchTags, type Tag } from '@/lib/tags';
import { supabase } from '@/lib/supabase';
import { ReviewVideo } from '@/components/review-video';
import { pickVideo } from '@/lib/pick-photo';
import { uploadVideo } from '@/lib/photos';
import { Palette } from '@/constants/theme';

// One choice for "Flavor or type": the dish itself (label null) or one of
// its flavors, across every location of the restaurant.
type FlavorChoice = {
  nameKey: string;
  name: string;
  label: string | null;
  // This location's row of it, if it has one.
  rowHere: string | null;
};

type ReviewDish = {
  id: string;
  name: string;
  name_key: string;
  variant_of: string | null;
  variant_label: string | null;
  restaurant_id: string;
  restaurants: {
    name: string;
    brand_id: string | null;
  } | null;
};

const ratingOptions = [
  0.5,
  1,
  1.5,
  2,
  2.5,
  3,
  3.5,
  4,
  4.5,
  5,
];

export default function EditReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  const [rating, setRating] = useState<number>(0);
  const [reviewText, setReviewText] = useState('');
  const [dateEaten, setDateEaten] = useState('');
  const [dishName, setDishName] = useState('');
  const [restaurantName, setRestaurantName] = useState('');

  const [existingPhotoPath, setExistingPhotoPath] =
    useState<string | null>(null);

  const [newPhotoUri, setNewPhotoUri] =
    useState<string | null>(null);

  const [removeExistingPhoto, setRemoveExistingPhoto] =
    useState(false);

  // The video works like the photo: replaced or removed when you save.
  const [existingVideoPath, setExistingVideoPath] = useState<string | null>(null);
  const [newVideoUri, setNewVideoUri] = useState<string | null>(null);
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);

  // Who you went with. It's the same for every dish of the visit, so saving
  // updates them all.
  const [visitId, setVisitId] = useState<string | null>(null);
  const [friends, setFriends] = useState<TaggableFriend[]>([]);
  const [wentWith, setWentWith] = useState<string[]>([]);
  // Your tag votes on this dish.
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [tagSlugs, setTagSlugs] = useState<string[]>([]);
  const [reviewDishId, setReviewDishId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // The reviewed dish, its flavors, and the one picked here.
  const [reviewDish, setReviewDish] = useState<ReviewDish | null>(null);
  const [flavors, setFlavors] = useState<FlavorChoice[]>([]);
  // The flavors picked (name keys); none is the plain dish, several go on
  // the plain dish together.
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  // New flavors typed in with "+ New", created on save.
  const [newFlavors, setNewFlavors] = useState<string[]>([]);
  const [flavorDraft, setFlavorDraft] = useState<string | null>(null);

  useEffect(() => {
    loadReview();
  }, [id]);

  async function loadReview() {
    if (!id) {
      return;
    }

    setLoading(true);

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      setLoading(false);

      Alert.alert(
        'Error',
        'You must be signed in.'
      );

      router.back();
      return;
    }

    const { data, error } = await supabase
      .from('reviews')
      .select(`
        id,
        user_id,
        rating,
        review_text,
        date_eaten,
        photo_path,
        video_path,
        dish_id,
        visit_id,
        review_tags (
          tagged_user_id,
          profiles:tagged_user_id (id, username, display_name)
        ),
        review_flavors (
          dishes (name_key)
        ),
        dishes (
          id,
          name,
          name_key,
          variant_of,
          variant_label,
          restaurant_id,
          restaurants (
            name,
            brand_id
          )
        )
      `)
      .eq('id', id)
      .maybeSingle();

    setLoading(false);

    if (error) {
      Alert.alert(
        'Review error',
        error.message
      );
      return;
    }

    if (!data) {
      Alert.alert(
        'Error',
        'Review not found.'
      );

      router.back();
      return;
    }

    if (data.user_id !== user.id) {
      Alert.alert(
        'Not allowed',
        'You can only edit your own reviews.'
      );

      router.back();
      return;
    }

    setVisitId(data.visit_id ?? null);
    setReviewDishId(data.dish_id ?? null);

    const tagged = (
      (data.review_tags ?? []) as unknown as {
        tagged_user_id: string;
        profiles: TaggableFriend | null;
      }[]
    );
    setWentWith(tagged.map((row) => row.tagged_user_id));

    // Friends you can tag, plus anyone already tagged (even if you no longer
    // follow each other, so they can still be removed).
    Promise.all([
      fetchMutualFollowers(user.id),
      fetchTags(),
      supabase
        .from('dish_tag_votes')
        .select('tag')
        .eq('user_id', user.id)
        .eq('dish_id', data.dish_id),
    ])
      .then(([mutuals, tags, { data: votes }]) => {
        const byId = new Map(mutuals.map((friend) => [friend.id, friend]));
        for (const row of tagged) {
          if (row.profiles && !byId.has(row.profiles.id)) {
            byId.set(row.profiles.id, row.profiles);
          }
        }
        setFriends([...byId.values()]);
        setAllTags(tags);
        setTagSlugs((votes ?? []).map((vote) => vote.tag as string));
      })
      .catch((loadError) => console.log('Could not load friends or tags:', loadError));

    setRating(Number(data.rating));
    setReviewText(data.review_text ?? '');
    setDateEaten(data.date_eaten ?? '');
    setExistingPhotoPath(data.photo_path ?? null);
    setNewPhotoUri(null);
    setRemoveExistingPhoto(false);
    setExistingVideoPath(data.video_path ?? null);
    setNewVideoUri(null);
    setRemoveExistingVideo(false);

    const dish = data.dishes as unknown as ReviewDish | null;

    setDishName(
      dish?.name ??
        'Unknown dish'
    );

    setRestaurantName(
      dish?.restaurants?.name ??
        'Unknown restaurant'
    );

    const pickedKeys = (
      (data.review_flavors ?? []) as unknown as {
        dishes: { name_key: string } | null;
      }[]
    ).flatMap((row) => (row.dishes ? [row.dishes.name_key] : []));

    setReviewDish(dish);
    setSelectedKeys(
      pickedKeys.length > 0
        ? [...new Set(pickedKeys)]
        : dish?.variant_of
          ? [dish.name_key]
          : []
    );
    setNewFlavors([]);
    setFlavorDraft(null);

    if (dish) {
      loadFlavors(dish).catch((flavorError) =>
        console.log('Flavors error:', flavorError)
      );
    }
  }

  // The dish and all its flavors at any location of the restaurant.
  async function loadFlavors(dish: ReviewDish) {
    const rootKey = dish.variant_of ?? dish.name_key;
    const locationIds = await getBrandLocationIds(
      dish.restaurant_id,
      dish.restaurants?.brand_id ?? null
    );

    const { data, error } = await supabase
      .from('dishes')
      .select('id, name, name_key, variant_label, restaurant_id, discontinued_at')
      .in('restaurant_id', locationIds)
      .or(`name_key.eq."${rootKey}",variant_of.eq."${rootKey}"`);

    if (error) throw new Error(error.message);

    const byKey = new Map<string, FlavorChoice>();

    for (const row of data ?? []) {
      // Discontinued flavors only stay if this review is of one.
      if (row.discontinued_at && row.id !== dish.id) continue;

      const choice = byKey.get(row.name_key) ?? {
        nameKey: row.name_key as string,
        name: row.name as string,
        label: row.name_key === rootKey ? null : (row.variant_label ?? row.name),
        rowHere: null,
      };

      if (row.restaurant_id === dish.restaurant_id) {
        choice.rowHere = row.id as string;
      }

      byKey.set(row.name_key, choice);
    }

    setFlavors(
      [...byKey.values()].sort((a, b) =>
        a.label === null ? -1 : b.label === null ? 1 : a.label.localeCompare(b.label)
      )
    );
  }

  function addFlavor() {
    const label = flavorDraft?.trim();
    if (!label) return;

    const existing = flavors.find(
      (flavor) => flavor.label?.toLowerCase() === label.toLowerCase()
    );

    if (existing?.label === null) {
      setSelectedKeys([]);
      setNewFlavors([]);
    } else if (existing) {
      setSelectedKeys((current) =>
        current.includes(existing.nameKey)
          ? current
          : [...current, existing.nameKey]
      );
    } else if (
      !newFlavors.some((flavor) => flavor.toLowerCase() === label.toLowerCase())
    ) {
      setNewFlavors((current) => [...current, label]);
    }

    setFlavorDraft(null);
  }

  // The dish the review should be of after saving, and the flavors it
  // lists: the plain dish, one flavor (added at this location if it's only at
  // another one), or the plain dish with several.
  async function resolveFlavorDishes(): Promise<{
    dishId: string;
    flavorIds: string[];
  } | null> {
    // Leaves the dish alone until its flavors have loaded.
    if (!reviewDish || flavors.length === 0) return null;

    const rootKey = reviewDish.variant_of ?? reviewDish.name_key;
    const root = flavors.find((flavor) => flavor.label === null);
    const rootName =
      root?.name ??
      (reviewDish.variant_label
        ? reviewDish.name.replace(reviewDish.variant_label, '').trim()
        : reviewDish.name);

    // This location's row of a dish or flavor, added if it's missing.
    async function rowFor(
      nameKey: string | null,
      name: string,
      label: string | null
    ) {
      if (nameKey === reviewDish!.name_key) return reviewDish!.id;

      const existing = flavors.find((flavor) => flavor.nameKey === nameKey);
      if (existing?.rowHere) return existing.rowHere;

      const { data, error } = await supabase
        .from('dishes')
        .insert({
          restaurant_id: reviewDish!.restaurant_id,
          name,
          variant_of: label ? rootKey : null,
          variant_label: label,
        })
        .select('id')
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Could not save the flavor.');
      }

      return data.id as string;
    }

    const picks = [
      ...flavors
        .filter((flavor) => flavor.label && selectedKeys.includes(flavor.nameKey))
        .map((flavor) => ({
          nameKey: flavor.nameKey,
          name: flavor.name,
          label: flavor.label!,
        })),
      ...newFlavors.map((label) => ({
        nameKey: null,
        name: `${label} ${rootName}`,
        label,
      })),
    ];

    const pickIds: string[] = [];
    for (const pick of picks) {
      const pickId = await rowFor(pick.nameKey, pick.name, pick.label);
      if (!pickIds.includes(pickId)) pickIds.push(pickId);
    }

    if (pickIds.length === 1) {
      return { dishId: pickIds[0], flavorIds: [] };
    }

    const rootId = await rowFor(root?.nameKey ?? rootKey, rootName, null);

    return { dishId: rootId, flavorIds: pickIds };
  }

  function getPhotoUrl(path: string) {
    const { data } = supabase.storage
      .from('review-photos')
      .getPublicUrl(path);

    return data.publicUrl;
  }

  // Camera or library, whichever they want.
  // "Went with" is per visit: every dish you logged on it gets the same
  // people.
  async function saveWentWith(userId: string) {
    const { data: visitReviews, error: visitError } = visitId
      ? await supabase
          .from('reviews')
          .select('id')
          .eq('user_id', userId)
          .eq('visit_id', visitId)
      : { data: [{ id }], error: null };

    if (visitError) throw new Error(visitError.message);

    const reviewIds = (visitReviews ?? []).map((row) => row.id as string);
    if (reviewIds.length === 0) return;

    let removal = supabase
      .from('review_tags')
      .delete()
      .in('review_id', reviewIds);
    if (wentWith.length > 0) {
      removal = removal.not('tagged_user_id', 'in', `(${wentWith.join(',')})`);
    }
    const { error: removeError } = await removal;
    if (removeError) throw new Error(removeError.message);

    if (wentWith.length === 0) return;

    const { error: addError } = await supabase.from('review_tags').upsert(
      reviewIds.flatMap((reviewId) =>
        wentWith.map((friendId) => ({
          review_id: reviewId,
          tagged_user_id: friendId,
        }))
      ),
      { onConflict: 'review_id,tagged_user_id', ignoreDuplicates: true }
    );
    if (addError) throw new Error(addError.message);
  }

  // Your tags on the dish are votes; a tag shows publicly once enough people
  // agree.
  async function saveTagVotes(userId: string, dishId: string | null) {
    if (!dishId) return;

    let removal = supabase
      .from('dish_tag_votes')
      .delete()
      .eq('user_id', userId)
      .eq('dish_id', dishId);
    if (tagSlugs.length > 0) {
      removal = removal.not('tag', 'in', `(${tagSlugs.join(',')})`);
    }
    const { error: removeError } = await removal;
    if (removeError) throw new Error(removeError.message);

    if (tagSlugs.length === 0) return;

    const { error: addError } = await supabase.from('dish_tag_votes').upsert(
      tagSlugs.map((tag) => ({ user_id: userId, dish_id: dishId, tag })),
      { onConflict: 'user_id,dish_id,tag', ignoreDuplicates: true }
    );
    if (addError) throw new Error(addError.message);
  }

  async function chooseVideo() {
    const uri = await pickVideo();
    if (uri) {
      setNewVideoUri(uri);
      setRemoveExistingVideo(false);
    }
  }

  function toggleFriend(friendId: string) {
    setWentWith((current) =>
      current.includes(friendId)
        ? current.filter((other) => other !== friendId)
        : [...current, friendId]
    );
  }

  function toggleTag(slug: string) {
    setTagSlugs((current) =>
      current.includes(slug)
        ? current.filter((other) => other !== slug)
        : [...current, slug]
    );
  }

  function pickPhoto() {
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => choosePhoto('camera') },
      { text: 'Choose from library', onPress: () => choosePhoto('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function choosePhoto(source: 'camera' | 'library') {
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        source === 'camera'
          ? 'Camera permission needed'
          : 'Photo permission needed',
        source === 'camera'
          ? 'Allow camera access to take a photo for your review.'
          : 'Allow photo access to add a photo to your review.'
      );
      return;
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled) {
      return;
    }

    setNewPhotoUri(
      result.assets[0].uri
    );

    setRemoveExistingPhoto(false);
  }

  async function uploadPhoto(
    uri: string,
    userId: string
  ) {
    const uriParts =
      uri.split('.');

    const rawExtension =
      uriParts[
        uriParts.length - 1
      ]?.toLowerCase();

    const extension =
      rawExtension === 'png'
        ? 'png'
        : rawExtension === 'webp'
        ? 'webp'
        : 'jpg';

    const contentType =
      extension === 'png'
        ? 'image/png'
        : extension === 'webp'
        ? 'image/webp'
        : 'image/jpeg';

    const filePath =
      `${userId}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}.${extension}`;

    const response =
      await fetch(uri);

    const arrayBuffer =
      await response.arrayBuffer();

    const { error } =
      await supabase.storage
        .from('review-photos')
        .upload(
          filePath,
          arrayBuffer,
          {
            contentType,
            upsert: false,
          }
        );

    if (error) {
      throw new Error(
        error.message
      );
    }

    return filePath;
  }

  function handleRemovePhoto() {
    setNewPhotoUri(null);

    if (existingPhotoPath) {
      setRemoveExistingPhoto(true);
    }
  }

  function isValidDate(date: string) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date);
  }

  async function saveReview() {
    if (!id || saving) {
      return;
    }

    if (
      rating < 0.5 ||
      rating > 5
    ) {
      Alert.alert(
        'Rating required',
        'Choose a rating.'
      );

      return;
    }

    if (!isValidDate(dateEaten)) {
      Alert.alert(
        'Invalid date',
        'Enter the date as YYYY-MM-DD.'
      );

      return;
    }

    setSaving(true);

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      setSaving(false);

      Alert.alert(
        'Error',
        'You must be signed in.'
      );

      return;
    }

    let uploadedPhotoPath:
      | string
      | null = null;
    let uploadedVideoPath: string | null = null;

    try {
      let finalPhotoPath =
        existingPhotoPath;

      if (newPhotoUri) {
        uploadedPhotoPath =
          await uploadPhoto(
            newPhotoUri,
            user.id
          );

        finalPhotoPath =
          uploadedPhotoPath;
      } else if (
        removeExistingPhoto
      ) {
        finalPhotoPath = null;
      }

      if (newVideoUri) {
        uploadedVideoPath = await uploadVideo(newVideoUri, user.id);
      }
      // Only sent when the video changed, so saving works on databases
      // without the column too.
      const videoChange = uploadedVideoPath
        ? { video_path: uploadedVideoPath }
        : removeExistingVideo
          ? { video_path: null }
          : {};

      const trimmedReview =
        reviewText.trim();

      const flavorDishes =
        await resolveFlavorDishes();

      const { error } =
        await supabase
          .from('reviews')
          .update({
            rating,
            review_text:
              trimmedReview.length > 0
                ? trimmedReview
                : null,
            date_eaten:
              dateEaten,
            photo_path:
              finalPhotoPath,
            ...videoChange,
            ...(flavorDishes
              ? { dish_id: flavorDishes.dishId }
              : {}),
          })
          .eq('id', id)
          .eq(
            'user_id',
            user.id
          );

      if (error) {
        const uploaded = [uploadedPhotoPath, uploadedVideoPath].filter(
          (path): path is string => Boolean(path)
        );
        if (uploaded.length > 0) {
          await supabase.storage.from('review-photos').remove(uploaded);
        }

        throw new Error(
          error.message
        );
      }

      // The flavors listed on the review are replaced all at once.
      if (flavorDishes) {
        const { error: clearError } = await supabase
          .from('review_flavors')
          .delete()
          .eq('review_id', id);

        if (clearError) throw new Error(clearError.message);

        if (flavorDishes.flavorIds.length > 0) {
          const { error: flavorsError } = await supabase
            .from('review_flavors')
            .insert(
              flavorDishes.flavorIds.map((flavorId) => ({
                review_id: id,
                dish_id: flavorId,
              }))
            );

          if (flavorsError) throw new Error(flavorsError.message);
        }
      }

      await saveWentWith(user.id);
      await saveTagVotes(user.id, flavorDishes?.dishId ?? reviewDishId);

      const replacingPhoto =
        existingPhotoPath &&
        uploadedPhotoPath;

      const deletingPhoto =
        existingPhotoPath &&
        removeExistingPhoto &&
        !uploadedPhotoPath;

      if (
        replacingPhoto ||
        deletingPhoto
      ) {
        await supabase.storage
          .from('review-photos')
          .remove([
            existingPhotoPath,
          ]);
      }

      // The old video goes once it's been replaced or removed.
      if (
        existingVideoPath &&
        (uploadedVideoPath || removeExistingVideo)
      ) {
        await supabase.storage
          .from('review-photos')
          .remove([existingVideoPath]);
      }

      router.back();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Something went wrong.';

      Alert.alert(
        'Update error',
        message
      );
    } finally {
      setSaving(false);
    }
  }

  // A new video plays from the phone; a saved one from storage.
  const shownVideo = newVideoUri
    ? newVideoUri
    : existingVideoPath && !removeExistingVideo
      ? getPhotoUrl(existingVideoPath)
      : null;

  // The header follows the flavor picked below.
  const pickedLabels = [
    ...flavors
      .filter((flavor) => flavor.label && selectedKeys.includes(flavor.nameKey))
      .map((flavor) => flavor.label!),
    ...newFlavors,
  ];
  const rootFlavorName =
    flavors.find((flavor) => flavor.label === null)?.name ?? dishName;
  const displayedDishName =
    flavors.length === 0 && newFlavors.length === 0
      ? dishName
      : pickedLabels.length === 0
        ? rootFlavorName
        : pickedLabels.length === 1
          ? (flavors.find(
              (flavor) => flavor.label === pickedLabels[0]
            )?.name ?? `${pickedLabels[0]} ${rootFlavorName}`)
          : `${rootFlavorName} · ${pickedLabels.join(', ')}`;

  const displayedPhotoUri =
    newPhotoUri
      ? newPhotoUri
      : existingPhotoPath &&
        !removeExistingPhoto
      ? getPhotoUrl(
          existingPhotoPath
        )
      : null;

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={
        Platform.OS === 'ios'
          ? 'padding'
          : undefined
      }
    >
      <ScrollView
        contentContainerStyle={
          styles.container
        }
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>
          Edit Review
        </Text>

        <Text style={styles.dishName}>
          {displayedDishName}
        </Text>

        <Text
          style={styles.restaurantName}
        >
          {restaurantName}
        </Text>

        <View style={styles.section}>
          <Text style={styles.label}>
            Rating
          </Text>

          <View
            style={
              styles.ratingGrid
            }
          >
            {ratingOptions.map(
              (option) => {
                // Scores from comparisons (4.37) highlight
                // their half-star (4.5).
                const selected =
                  Math.round(rating * 2) / 2 ===
                  option;

                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.ratingButton,
                      selected &&
                        styles.ratingButtonSelected,
                    ]}
                    onPress={() =>
                      setRating(option)
                    }
                  >
                    <Text
                      style={[
                        styles.ratingButtonText,
                        selected &&
                          styles.ratingButtonTextSelected,
                      ]}
                    >
                      {option}★
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </View>
        </View>

        {reviewDish ? (
          <View style={styles.section}>
            <Text style={styles.label}>Flavor or type</Text>
            <Text style={styles.flavorHint}>
              Pick more than one if it had a few.
            </Text>

            <View style={styles.ratingGrid}>
              {flavors.map((flavor) => {
                const selected = flavor.label
                  ? selectedKeys.includes(flavor.nameKey)
                  : selectedKeys.length === 0 && newFlavors.length === 0;

                return (
                  <TouchableOpacity
                    key={flavor.nameKey}
                    style={[
                      styles.ratingButton,
                      selected && styles.ratingButtonSelected,
                    ]}
                    onPress={() => {
                      if (!flavor.label) {
                        setSelectedKeys([]);
                        setNewFlavors([]);
                        return;
                      }
                      setSelectedKeys((current) =>
                        current.includes(flavor.nameKey)
                          ? current.filter((key) => key !== flavor.nameKey)
                          : [...current, flavor.nameKey]
                      );
                    }}
                  >
                    <Text
                      style={[
                        styles.ratingButtonText,
                        selected && styles.ratingButtonTextSelected,
                      ]}
                    >
                      {flavor.label ?? 'Plain'}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              {newFlavors.map((flavor) => (
                <TouchableOpacity
                  key={`new-${flavor}`}
                  style={[styles.ratingButton, styles.ratingButtonSelected]}
                  onPress={() =>
                    setNewFlavors((current) =>
                      current.filter((other) => other !== flavor)
                    )
                  }
                >
                  <Text
                    style={[
                      styles.ratingButtonText,
                      styles.ratingButtonTextSelected,
                    ]}
                  >
                    {flavor}
                  </Text>
                </TouchableOpacity>
              ))}

              {flavorDraft === null ? (
                <TouchableOpacity
                  style={styles.ratingButton}
                  onPress={() => setFlavorDraft('')}
                >
                  <Text style={styles.ratingButtonText}>+ New</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {flavorDraft !== null ? (
              <View style={styles.flavorInputRow}>
                <TextInput
                  style={styles.flavorInput}
                  value={flavorDraft}
                  onChangeText={setFlavorDraft}
                  onSubmitEditing={addFlavor}
                  autoCorrect={false}
                  placeholder="Like Pistachio or Steak"
                  placeholderTextColor={Palette.textMuted}
                  maxLength={40}
                  autoFocus
                />
                <TouchableOpacity onPress={addFlavor}>
                  <Text style={styles.flavorAddText}>Add</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.label}>
            Review
          </Text>

          <TextInput
            style={
              styles.reviewInput
            }
            value={reviewText}
            onChangeText={
              setReviewText
            }
            placeholder="What did you think?"
            placeholderTextColor={Palette.textMuted}
            multiline
            maxLength={1000}
            textAlignVertical="top"
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>
            Photo
          </Text>

          {displayedPhotoUri ? (
            <View
              style={
                styles.photoArea
              }
            >
              <Image
                source={{
                  uri: displayedPhotoUri,
                }}
                style={
                  styles.photoPreview
                }
                resizeMode="cover"
              />

              <View
                style={
                  styles.photoActions
                }
              >
                <TouchableOpacity
                  style={
                    styles.photoActionButton
                  }
                  onPress={pickPhoto}
                  disabled={saving}
                >
                  <Text
                    style={
                      styles.changePhotoText
                    }
                  >
                    Change Photo
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={
                    styles.photoActionButton
                  }
                  onPress={
                    handleRemovePhoto
                  }
                  disabled={saving}
                >
                  <Text
                    style={
                      styles.removePhotoText
                    }
                  >
                    Remove
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={
                styles.addPhotoButton
              }
              onPress={pickPhoto}
              disabled={saving}
            >
              <Text
                style={
                  styles.addPhotoIcon
                }
              >
                +
              </Text>

              <View>
                <Text
                  style={
                    styles.addPhotoTitle
                  }
                >
                  Add Photo
                </Text>

                <Text
                  style={
                    styles.addPhotoSubtitle
                  }
                >
                  Optional
                </Text>
              </View>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Video</Text>
          {shownVideo ? (
            <View>
              <ReviewVideo uri={shownVideo} active />
              <View style={styles.videoActions}>
                <TouchableOpacity onPress={chooseVideo} disabled={saving}>
                  <Text style={styles.changePhotoText}>Change Video</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setNewVideoUri(null);
                    if (existingVideoPath) setRemoveExistingVideo(true);
                  }}
                  disabled={saving}
                >
                  <Text style={styles.removePhotoText}>Remove</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.addVideoButton}
              onPress={chooseVideo}
              disabled={saving}
            >
              <Text style={styles.addVideoText}>
                🎥 Add a video of you trying it
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Went with</Text>
          {friends.length === 0 ? (
            <Text style={styles.flavorHint}>
              Follow each other with someone to tag them.
            </Text>
          ) : (
            <>
              <Text style={styles.flavorHint}>
                Changes every dish from this visit.
              </Text>
              <View style={styles.ratingGrid}>
                {friends.map((friend) => {
                  const selected = wentWith.includes(friend.id);
                  return (
                    <TouchableOpacity
                      key={friend.id}
                      style={[
                        styles.ratingButton,
                        selected && styles.ratingButtonSelected,
                      ]}
                      onPress={() => toggleFriend(friend.id)}
                    >
                      <Text
                        style={[
                          styles.ratingButtonText,
                          selected && styles.ratingButtonTextSelected,
                        ]}
                      >
                        @{friend.username}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}
        </View>

        {allTags.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Tags</Text>
            <View style={styles.ratingGrid}>
              {allTags.map((tag) => {
                const selected = tagSlugs.includes(tag.slug);
                return (
                  <TouchableOpacity
                    key={tag.slug}
                    style={[
                      styles.ratingButton,
                      selected && styles.ratingButtonSelected,
                    ]}
                    onPress={() => toggleTag(tag.slug)}
                  >
                    <Text
                      style={[
                        styles.ratingButtonText,
                        selected && styles.ratingButtonTextSelected,
                      ]}
                    >
                      {tag.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.label}>
            Date eaten
          </Text>

          <View style={styles.datePicker}>
            <DateTimePicker
              value={
                isValidDate(dateEaten)
                  ? new Date(`${dateEaten}T12:00:00`)
                  : new Date()
              }
              mode="date"
              display="compact"
              maximumDate={new Date()}
              themeVariant="dark"
              accentColor={Palette.accent}
              onValueChange={(_event, date) => {
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const day = String(date.getDate()).padStart(2, '0');
                setDateEaten(`${date.getFullYear()}-${month}-${day}`);
              }}
            />
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.saveButton,
            saving &&
              styles.saveButtonDisabled,
          ]}
          onPress={saveReview}
          disabled={saving}
        >
          <Text
            style={
              styles.saveButtonText
            }
          >
            {saving
              ? newPhotoUri || newVideoUri
                ? 'Uploading & Saving...'
                : 'Saving...'
              : 'Save Changes'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.cancelButton}
          onPress={() =>
            router.back()
          }
          disabled={saving}
        >
          <Text
            style={
              styles.cancelButtonText
            }
          >
            Cancel
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  videoActions: {
    flexDirection: 'row',
    gap: 20,
    marginTop: 10,
  },
  addVideoButton: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Palette.borderStrong,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  addVideoText: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  datePicker: {
    alignItems: 'flex-start',
    marginTop: 4,
  },
  screen: {
    flex: 1,
    backgroundColor: Palette.background,
  },
  container: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 70,
    paddingBottom: 50,
    backgroundColor: Palette.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Palette.background,
  },
  title: {
    color: Palette.text,
    fontSize: 30,
    fontWeight: '700',
  },
  dishName: {
    color: Palette.text,
    fontSize: 20,
    fontWeight: '600',
    marginTop: 16,
  },
  restaurantName: {
    fontSize: 14,
    color: Palette.textSecondary,
    marginTop: 4,
  },
  section: {
    marginTop: 28,
  },
  label: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
  },
  ratingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  ratingButton: {
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Palette.background,
  },
  ratingButtonSelected: {
    backgroundColor: Palette.accent,
    borderColor: Palette.accent,
  },
  ratingButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.text,
  },
  ratingButtonTextSelected: {
    color: Palette.text,
  },
  flavorHint: {
    fontSize: 13,
    color: Palette.textMuted,
    marginTop: -4,
    marginBottom: 10,
  },
  flavorInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  flavorInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: Palette.text,
  },
  flavorAddText: {
    color: Palette.accent,
    fontSize: 15,
    fontWeight: '600',
  },
  reviewInput: {
    minHeight: 140,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    lineHeight: 22,
    color: Palette.text,
    backgroundColor: Palette.background,
  },
  photoArea: {
    marginTop: 2,
  },
  photoPreview: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 14,
    backgroundColor: Palette.elevated,
  },
  photoActions: {
    flexDirection: 'row',
    marginTop: 10,
    gap: 18,
  },
  photoActionButton: {
    paddingVertical: 6,
  },
  changePhotoText: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  removePhotoText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.danger,
  },
  addPhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    padding: 16,
  },
  addPhotoIcon: {
    color: Palette.text,
    fontSize: 28,
    marginRight: 14,
    fontWeight: '300',
  },
  addPhotoTitle: {
    color: Palette.text,
    fontSize: 15,
    fontWeight: '700',
  },
  addPhotoSubtitle: {
    fontSize: 12,
    color: Palette.textMuted,
    marginTop: 2,
  },
  saveButton: {
    backgroundColor: Palette.accent,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 32,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
});