import type { Types } from 'mongoose';
import type { Role } from './utils/constants.js';

export interface AuthUser {
  id: string;
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  role: Role;
  name: string;
  email: string;
  phone: string;
  jti: string;
  exp: number;
}

declare global {
   
  namespace Express {
    interface Request {
      user?: AuthUser;
      requestId?: string;
    }
  }
}

export {};
