/** The running build, as stamped at build time. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const APP_COMMIT: string = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'unknown';
export const SOURCE_URL = 'https://github.com/FulgerX2007/Safe-Office-Tools';
