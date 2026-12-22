import type { Types } from 'mongoose';
import { ServiceCategory } from '../models/ServiceCategory.js';
import { Shop } from '../models/Shop.js';
import { AppError } from '../utils/AppError.js';
import { CacheNS, cached, invalidate } from './cache.service.js';

export interface ShopSettings {
  _id: string;
  name: string;
  slug: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  taxRate: number;
  dailyCapacity: number;
  slotCapacity: number;
  slots: string[];
  workingDays: number[];
  openingHours: string;
}

export async function getShop(shopId: Types.ObjectId | string): Promise<ShopSettings> {
  return cached(CacheNS.shop(String(shopId)), 'settings', 600, async () => {
    const shop = await Shop.findById(shopId).lean();
    if (!shop) throw AppError.notFound('Shop');
    return { ...shop, _id: String(shop._id) } as unknown as ShopSettings;
  });
}

/** Single-shop deployment: public visitors and new registrations belong to the first shop. */
let defaultShopId: string | null = null;
export async function getDefaultShop(): Promise<ShopSettings> {
  if (!defaultShopId) {
    const shop = await Shop.findOne().sort({ createdAt: 1 }).select('_id').lean();
    if (!shop) throw new AppError(503, 'The garage has not been set up yet. Run the seed script.', 'SHOP_NOT_CONFIGURED');
    defaultShopId = String(shop._id);
  }
  return getShop(defaultShopId);
}

export async function updateShop(shopId: Types.ObjectId, patch: Partial<ShopSettings>) {
  const shop = await Shop.findByIdAndUpdate(shopId, { $set: patch }, { returnDocument: 'after', runValidators: true }).lean();
  if (!shop) throw AppError.notFound('Shop');
  await invalidate(CacheNS.shop(String(shopId)), CacheNS.analytics(String(shopId)));
  return shop;
}

export async function listCategories(shopId: Types.ObjectId | string, includeInactive = false) {
  return cached(CacheNS.categories(String(shopId)), includeInactive ? 'all' : 'active', 3600, () =>
    ServiceCategory.find({ shopId, ...(includeInactive ? {} : { active: true }) })
      .sort({ name: 1 })
      .lean(),
  );
}

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
