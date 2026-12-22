import { ServiceCategory } from '../models/ServiceCategory.js';
import { CacheNS, invalidate } from '../services/cache.service.js';
import { getDefaultShop, getShop, listCategories, slugify, updateShop } from '../services/shop.service.js';
import { AppError } from '../utils/AppError.js';
import { handler } from '../utils/validate.js';
import { idParams } from '../validators/common.js';
import { categorySchema, updateCategorySchema, updateShopSchema } from '../validators/shop.validators.js';
import { z } from 'zod';

/** Public garage profile for the landing page — contains no customer data (NFR 5.7). */
export const getPublicShop = handler({}, async () => {
  const shop = await getDefaultShop();
  const categories = await listCategories(shop._id);
  return {
    shop: {
      name: shop.name,
      tagline: shop.tagline,
      address: shop.address,
      phone: shop.phone,
      email: shop.email,
      openingHours: shop.openingHours,
      currency: shop.currency,
      slots: shop.slots,
      workingDays: shop.workingDays,
    },
    categories: categories.map((c) => ({ _id: c._id, name: c.name, description: c.description, basePrice: c.basePrice, estimatedHours: c.estimatedHours })),
  };
});

export const getSettings = handler({}, async ({ user }) => ({ shop: await getShop(user.shopId) }));

export const patchSettings = handler({ body: updateShopSchema }, async ({ user, body }) => ({ shop: await updateShop(user.shopId, body) }));

export const getCategories = handler({ query: z.object({ all: z.enum(['true', 'false']).optional() }) }, async ({ user, query }) => ({
  categories: await listCategories(user.shopId, user.role === 'admin' && query.all === 'true'),
}));

export const createCategory = handler({ body: categorySchema }, async ({ user, body, res }) => {
  const category = await ServiceCategory.create({ ...body, shopId: user.shopId, slug: slugify(body.name) });
  await invalidate(CacheNS.categories(String(user.shopId)));
  res.status(201);
  return { category };
});

export const updateCategory = handler({ params: idParams, body: updateCategorySchema }, async ({ user, params, body }) => {
  const patch = { ...body, ...(body.name ? { slug: slugify(body.name) } : {}) };
  const category = await ServiceCategory.findOneAndUpdate({ _id: params.id, shopId: user.shopId }, { $set: patch }, { returnDocument: 'after', runValidators: true });
  if (!category) throw AppError.notFound('Service category');
  await invalidate(CacheNS.categories(String(user.shopId)), CacheNS.analytics(String(user.shopId)));
  return { category };
});
