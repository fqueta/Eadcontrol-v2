import { useQuery } from '@tanstack/react-query';
import { analyticsService } from '@/services/analyticsService';

export function useAnalyticsDashboard(days: number = 30, includeBots: boolean = false) {
  return useQuery({
    queryKey: ['analytics', 'dashboard', days, includeBots],
    queryFn: () => analyticsService.getDashboardStats(days, includeBots),
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
