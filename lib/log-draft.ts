import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';

import type { DishEntry } from '@/components/log-dish-card';

// The Log screen saves what you've filled in to the phone as you go, so you
// can rate dishes as they come out and post once at the end. Closing the
// app or switching tabs keeps it.

export type LogDraft = {
  savedAt: string;
  restaurant: {
    name: string;
    selectedRestaurantId: string | null;
    googlePlaceId: string | null;
    manual: boolean;
    atManual: boolean;
    isFoodTruck: boolean;
    website: string | null;
    address: string;
    city: string;
    state: string;
    latitude: number | null;
    longitude: number | null;
  };
  dishes: DishEntry[];
  restaurantRating: number;
  restaurantNotes: string;
  restaurantPhotoUri: string | null;
  dateEaten: string;
  selectedFriends: string[];
};

// A draft older than this is from another meal.
const MAX_AGE_MS = 1000 * 60 * 60 * 18;

function draftKey(userId: string) {
  return `log-draft:${userId}`;
}

// A photo can be cleaned up by the system after it was picked; drop it
// rather than fail when posting.
function keepIfExists(uri: string | null) {
  if (!uri) return null;
  try {
    return new File(uri).exists ? uri : null;
  } catch {
    return null;
  }
}

export async function loadLogDraft(userId: string): Promise<LogDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(draftKey(userId));
    if (!raw) return null;

    const draft = JSON.parse(raw) as LogDraft;
    if (Date.now() - new Date(draft.savedAt).getTime() > MAX_AGE_MS) {
      await AsyncStorage.removeItem(draftKey(userId));
      return null;
    }

    return {
      ...draft,
      restaurantPhotoUri: keepIfExists(draft.restaurantPhotoUri),
      dishes: draft.dishes.map((dish) => ({
        ...dish,
        photoUri: keepIfExists(dish.photoUri),
        videoUri: keepIfExists(dish.videoUri ?? null),
      })),
    };
  } catch (error) {
    console.log('Could not load the log draft:', error);
    return null;
  }
}

export async function saveLogDraft(userId: string, draft: LogDraft) {
  try {
    await AsyncStorage.setItem(draftKey(userId), JSON.stringify(draft));
  } catch (error) {
    console.log('Could not save the log draft:', error);
  }
}

export async function clearLogDraft(userId: string) {
  try {
    await AsyncStorage.removeItem(draftKey(userId));
  } catch (error) {
    console.log('Could not clear the log draft:', error);
  }
}
