import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

// Endpoint yang boleh diakses tanpa token (login & health check).
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
