import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time');
export const settingsSchema = z.object({
  ai: z.object({
    tone: z.enum(['friendly','formal','short']), reply_delay_sec: z.number().min(0).max(30),
    summary_language: z.string().min(1).max(30), qualify: z.array(z.string().max(30)).max(20),
    max_ai_replies: z.number().int().min(3).max(100), handoff_keywords: z.array(z.string().max(100)).max(30),
    pause_on_handoff: z.boolean(), after_hours_note: z.string().max(1000),
  }),
  hours: z.object({start:time,end:time,days:z.array(z.enum(['mon','tue','wed','thu','fri','sat','sun'])).max(7)}),
  followups:z.object({enabled:z.boolean(),after_hours:z.number().min(1).max(23),max:z.number().int().min(1).max(3)}),
  alerts:z.object({hot_whatsapp:z.boolean(),owner_needed_whatsapp:z.boolean(),new_lead_whatsapp:z.boolean(),daily_summary:z.boolean(),daily_summary_time:time,email:z.string().max(254)}),
  integrations:z.object({webhook_url:z.string().trim().max(2048),google_sheet_url:z.string().max(2048),crm:z.string().max(50)}),
});

export const validate = (schema) => (req, res, next) => {
  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    // Replace with sanitized/validated data
    if (parsed.body) req.body = parsed.body;
    if (parsed.query) req.query = parsed.query;
    if (parsed.params) req.params = parsed.params;
    next();
  } catch (err) {
    if (err instanceof z.ZodError) {
      const messages = err.issues.map(e => `${e.path.join('.')}: ${e.message}`).join(', ');
      return res.status(400).json({ error: `Validation error: ${messages}` });
    }
    return res.status(400).json({ error: 'Invalid request data' });
  }
};

// ----------------- Auth Schemas -----------------
export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').trim().toLowerCase(),
    password: z.string().min(1, 'Password is required'),
  }),
});

export const signupSchema = z.object({
  body: z.object({
    name: z.string().trim().max(100).optional(),
    businessName: z.string().min(2, 'Business name must be at least 2 characters').trim(),
    email: z.string().email('Invalid email address').trim().toLowerCase(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    industry: z.string().optional(),
    city: z.string().optional(),
    phone: z.string().trim().max(30).optional(),
  }),
});

// ----------------- Widget Schemas -----------------
export const widgetMessageSchema = z.object({
  params: z.object({
    key: z.string().min(10, 'Invalid widget key'),
  }),
  body: z.object({
    visitorId: z.string().min(1, 'visitorId is required').max(100),
    text: z.string().min(1, 'Message text is required').max(2000),
    name: z.string().max(100).optional(),
  }),
});

// ----------------- Conversation Schemas -----------------
export const updateConversationSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid conversation ID'),
  }),
  body: z.object({
    ai_enabled: z.boolean().optional(),
    tag: z.enum(['hot', 'warm', 'cold', 'new']).optional(),
  }),
});

export const sendMessageSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid conversation ID'),
  }),
  body: z.object({
    text: z.string().min(1, 'Message cannot be empty').max(4000),
  }),
});
