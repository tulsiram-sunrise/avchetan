import { ScreenTimePage } from '../../src/ui/screen-time-page';
import { Segments } from '../../src/ui/segments';
import TrendsScreen from '../trends';

/** Insights (docs/product/new-look.md §2): Trends and Screen time in one tab. */
export default function InsightsScreen() {
  return (
    <Segments
      pages={[
        { title: 'Trends', page: TrendsScreen, counts: 'trends' },
        { title: 'Screen time', page: ScreenTimePage, counts: 'screen-time' },
      ]}
    />
  );
}
