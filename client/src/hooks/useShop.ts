import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { setCurrency } from '../lib/format';
import type { ServiceCategory } from '../lib/types';

export interface PublicShop {
  shop: { name: string; tagline: string; address: string; phone: string; email: string; openingHours: string; currency: string; slots: string[]; workingDays: number[] };
  categories: ServiceCategory[];
}

export function usePublicShop() {
  return useQuery({
    queryKey: ['public-shop'],
    queryFn: async () => {
      const data = await api.get<PublicShop>('/public/shop');
      setCurrency(data.shop.currency);
      return data;
    },
    staleTime: 10 * 60_000,
  });
}
