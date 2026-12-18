import 'dotenv/config';

const req = (k, fallback) => {
  const v = process.env[k] ?? fallback;
  if (v === undefined) console.warn(`[config] ${k} is not set`);
  return v;
};

const defaultMediaStorageLimits = {
  default: 512 * 1024 * 1024,
  pilot: 512 * 1024 * 1024,
};
let mediaStorageLimits = defaultMediaStorageLimits;
if (process.env.MEDIA_STORAGE_LIMITS) {
  try {
    const parsed = JSON.parse(process.env.MEDIA_STORAGE_LIMITS);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      Object.values(parsed).some(value => !Number.isSafeInteger(value) || value < 1)) {
      throw new Error('MEDIA_STORAGE_LIMITS must map plan names to positive byte limits.');
    }
    mediaStorageLimits = { ...defaultMediaStorageLimits, ...parsed };
  } catch (error) {
    throw new Error(`Invalid MEDIA_STORAGE_LIMITS: ${error.message}`);
  }
}

export const config = {
  port: Number(process.env.PORT || 4000),
  publicUrl: req('PUBLIC_URL', 'http://localhost:4000'),
  clientUrl: req('CLIENT_URL', 'http://localhost:5173'),
  jwtSecret: req('JWT_SECRET', 'dev-secret-change-me'),
  databaseUrl: req('DATABASE_URL'),
  email: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.EMAIL_FROM || '',
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  },
  meta: {
    appId: req('META_APP_ID', ''),
    appSecret: req('META_APP_SECRET', ''),
    graph: `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || 'v21.0'}`,
    verifyToken: req('META_VERIFY_TOKEN', 'leadsathi-verify'),
    waConfigId: process.env.META_WA_CONFIG_ID || '',
    waRegisterPin: process.env.META_WA_REGISTER_PIN || '246810',
    waLeadTemplate: process.env.META_WA_LEAD_TEMPLATE || '',
    waTemplateLang: process.env.META_WA_TEMPLATE_LANG || 'hi',
  },
  calling: {
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || '',
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || '',
    twilioFromNumber: process.env.TWILIO_FROM_NUMBER || '',
  },
  media: {
    supabaseUrl: (process.env.SUPABASE_URL || '').replace(/\/$/, ''),
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    supabaseBucket: process.env.SUPABASE_STORAGE_BUCKET || 'knowledge-media',
    storageLimits: mediaStorageLimits,
  },
};

if (process.env.NODE_ENV === 'production') {
  if (!process.env.JWT_SECRET || config.jwtSecret.length < 32 || /dev-secret|change-this/.test(config.jwtSecret)) throw new Error('Set a random JWT_SECRET of at least 32 characters before production startup.');
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required.');
  if (!/^https:\/\//.test(config.publicUrl) || !/^https:\/\//.test(config.clientUrl)) throw new Error('Production PUBLIC_URL and CLIENT_URL must use HTTPS.');
}
