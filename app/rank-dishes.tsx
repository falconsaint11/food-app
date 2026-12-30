import { TopPicksEditor } from '@/components/top-picks-editor';
import { withAutoPicks } from '@/lib/auto-picks';
import { loadDishPickOptions } from '@/lib/dish-picks';

export default function RankDishesScreen() {
  return (
    <TopPicksEditor
      noun="dishes"
      rankingTable="dish_rankings"
      idColumn="dish_id"
      loadOptions={(userId) =>
        loadDishPickOptions(userId, 'dishes').then(withAutoPicks)
      }
    />
  );
}
