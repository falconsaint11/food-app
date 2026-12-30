import type { PickOption } from '@/components/top-picks-editor';
import { loadDishPickOptions } from '@/lib/dish-picks';
import { loadRestaurantOptions } from '@/lib/restaurant-picks';

// Until someone arranges their own top 4, it's filled with their
// highest-rated picks. Saving a ranking in the editor replaces this.

export const AUTO_PICK_COUNT = 4;

// Highest rating first; options come newest first, so ties keep the most
// recent.
export function autoPickKeys(options: PickOption[]) {
  return options
    .filter((option) => option.rating !== null)
    .map((option, index) => ({ option, index }))
    .sort(
      (a, b) =>
        (b.option.rating ?? 0) - (a.option.rating ?? 0) || a.index - b.index
    )
    .slice(0, AUTO_PICK_COUNT)
    .map(({ option }) => option.key);
}

// The editor starts from the auto picks when nothing is saved yet.
export function withAutoPicks(result: {
  options: PickOption[];
  selectedKeys: string[];
}) {
  return result.selectedKeys.length > 0
    ? result
    : { ...result, selectedKeys: autoPickKeys(result.options) };
}

type AutoDish = {
  id: string;
  rank: number;
  dishes: {
    id: string;
    name: string;
    discontinued_at: string | null;
    restaurants: { id: string; name: string } | null;
  };
};

type AutoRestaurant = {
  id: string;
  rank: number;
  restaurants: {
    id: string;
    name: string;
    city: string | null;
    brand_id: string | null;
  };
};

export async function fetchAutoTopDishes(
  userId: string,
  kind: 'dishes' | 'drinks'
): Promise<AutoDish[]> {
  const { options } = await loadDishPickOptions(userId, kind);
  const byKey = new Map(options.map((option) => [option.key, option]));

  return autoPickKeys(options).map((key, index) => {
    const option = byKey.get(key)!;
    return {
      id: `auto-${key}`,
      rank: index + 1,
      dishes: {
        id: option.key,
        name: option.name,
        discontinued_at: null,
        restaurants: option.subtitle ? { id: '', name: option.subtitle } : null,
      },
    };
  });
}

export async function fetchAutoTopRestaurants(
  userId: string
): Promise<AutoRestaurant[]> {
  const { options } = await loadRestaurantOptions(userId);
  const byKey = new Map(options.map((option) => [option.key, option]));

  return autoPickKeys(options).map((key, index) => {
    const option = byKey.get(key)!;
    return {
      id: `auto-${key}`,
      rank: index + 1,
      restaurants: {
        id: option.saveId,
        name: option.name,
        city: option.subtitle,
        // The key is the brand when the restaurant has one.
        brand_id: key !== option.saveId ? key : null,
      },
    };
  });
}
