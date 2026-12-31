import { SetMetadata } from '@nestjs/common';
import type { Peran } from '../auth.types';

export const ROLES_KEY = 'roles';

// Batasi endpoint hanya untuk peran tertentu (RBAC). Contoh: @Roles('konsulen').
export const Roles = (...roles: Peran[]) => SetMetadata(ROLES_KEY, roles);
