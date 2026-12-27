import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { askForGoalNotices, goalNoticesAllowed } from '../services/goal-notices';

const ALLOWED_KEY = ['settings', 'goal_notices_allowed'] as const;

/** Whether Android lets this phone notify about goals. */
export const useGoalNoticesAllowed = () =>
  useQuery({ queryKey: ALLOWED_KEY, queryFn: goalNoticesAllowed });

export function useAskForGoalNotices() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: askForGoalNotices,
    onSettled: () => client.invalidateQueries({ queryKey: ALLOWED_KEY }),
  });
}
