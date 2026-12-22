// Loaded by vitest before any test module: deterministic config for the suite.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-definitely-longer-than-32-chars';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_SALT_ROUNDS = '10';
process.env.REDIS_URL = 'memory://';
process.env.SMTP_HOST = '';
process.env.CLOUDINARY_URL = '';
process.env.RATE_LIMIT_AUTH_MAX = '1000';
process.env.RATE_LIMIT_API_MAX = '100000';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.API_URL = 'http://localhost:5000';
