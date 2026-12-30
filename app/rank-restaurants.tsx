import { TopPicksEditor } from '@/components/top-picks-editor';
import { withAutoPicks } from '@/lib/auto-picks';
import { loadRestaurantOptions } from '@/lib/restaurant-picks';

export default function RankRestaurantsScreen() {
  return (
    <TopPicksEditor
      noun="restaurants"
      rankingTable="restaurant_rankings"
      idColumn="restaurant_id"
      loadOptions={(userId) =>
        loadRestaurantOptions(userId).then(withAutoPicks)
      }
    />
  );
}
