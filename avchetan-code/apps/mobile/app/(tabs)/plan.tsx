import { Segments } from '../../src/ui/segments';
import RoutinesScreen from '../routines';
import TasksScreen from './tasks';

/** Plan (docs/product/new-look.md §2): Tasks and Routines in one tab. */
export default function PlanScreen() {
  return (
    <Segments
      pages={[
        { title: 'Tasks', page: TasksScreen, counts: 'tasks' },
        { title: 'Routines', page: RoutinesScreen, counts: 'routines' },
      ]}
    />
  );
}
