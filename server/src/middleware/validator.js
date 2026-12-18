import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time');
export const settingsSchema = z.object({
  ai: z.object({
    tone: z.enum(['friendly','formal','short']), reply_delay_sec: z.number().min(0).max(30),
    summary_language: z.string().min(1).max(30), qualify: z.array(z.string().max(30)).max(20),
    max_ai_replies: z.number().int().min(3).max(100), handoff_keywords: z.array(z.string().max(100)).max(30),
    pause_on_handoff: z.boolean(), after_hours_note: z.string().max(1000),
  }),
  media_catalog: z.object({
    max_images_per_reply: z.number().int().min(0).max(10),
    share_prices: z.boolean(),
  }),
  teams: z.object({ manager_can_view_payroll: z.boolean(), auto_assign: z.boolean() }),
  privacy: z.object({
    customer_days: z.number().int().min(0).max(3650),
    audit_days: z.number().int().min(0).max(3650),
    failed_job_days: z.number().int().min(1).max(365),
  }),
  positive_customers: z.object({
    label: z.string().trim().min(1).max(40),
    positive_score_threshold: z.number().int().min(0).max(1000),
    score_rules: z.object({ budget_shared: z.number().int().min(0).max(500) }),
    themes: z.array(z.object({
      id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/),
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().min(1).max(500),
      enabled: z.boolean(),
      confidence_threshold: z.number().int().min(0).max(100),
      points: z.number().int().min(0).max(500),
    })).min(1).max(30).superRefine((themes, ctx) => {
      if (new Set(themes.map(theme => theme.id)).size !== themes.length) {
        ctx.addIssue({ code: 'custom', message: 'Theme IDs must be unique' });
      }
    }),
  }),
  hours: z.object({start:time,end:time,days:z.array(z.enum(['mon','tue','wed','thu','fri','sat','sun'])).max(7)}),
  followups:z.object({enabled:z.boolean(),after_hours:z.number().min(1).max(23),max:z.number().int().min(1).max(3)}),
  alerts:z.object({hot_whatsapp:z.boolean(),owner_needed_whatsapp:z.boolean(),new_lead_whatsapp:z.boolean(),daily_summary:z.boolean(),daily_summary_time:time,email:z.string().max(254)}),
  integrations:z.object({webhook_url:z.string().trim().max(2048),google_sheet_url:z.string().max(2048),crm:z.string().max(50)}),
});

export const updatePositiveCustomerSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid positive customer ID') }),
  body: z.object({
    status: z.enum(['new', 'done', 'booked', 'not_interested']).optional(),
    theme_id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/).optional(),
    assigned_to: z.string().uuid().nullable().optional(),
  }).refine(body => Object.keys(body).length > 0, 'At least one field is required'),
});

const teamRole = z.enum(['manager','sales_executive','support']);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date');
const money = z.number().finite().min(0).max(1000000000);

export const acceptInviteSchema = z.object({
  body: z.object({
    token: z.string().min(32).max(200),
    password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  }),
});

export const inviteLookupSchema = z.object({
  body: z.object({ token: z.string().min(32).max(200) }),
});

export const createTeamMemberSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().email().trim().toLowerCase().max(254),
    phone: z.string().trim().max(30).optional().default(''),
    role: teamRole,
    joining_date: dateOnly.optional(),
    monthly_salary: money.optional().default(0),
    monthly_incentive: money.optional().default(0),
    monthly_deductions: money.optional().default(0),
  }).refine(body => body.monthly_salary + body.monthly_incentive >= body.monthly_deductions, {
    message: 'Deductions cannot exceed salary plus incentives',
  }),
});

export const updateTeamMemberSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid team member ID') }),
  body: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    email: z.string().email().trim().toLowerCase().max(254).optional(),
    phone: z.string().trim().max(30).optional(),
    role: teamRole.optional(),
    joining_date: dateOnly.optional(),
    account_status: z.enum(['active','inactive']).optional(),
    monthly_salary: money.optional(),
    monthly_incentive: money.optional(),
    monthly_deductions: money.optional(),
  }).refine(body => Object.keys(body).length > 0, 'At least one field is required'),
});

export const teamMonthSchema = z.object({
  query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must use YYYY-MM format').optional() }),
});

export const salaryPaymentSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid team member ID') }),
  body: z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must use YYYY-MM format'),
    status: z.enum(['pending','paid']),
    payment_date: dateOnly.nullable().optional(),
    payment_mode: z.enum(['cash','bank_transfer','upi','cheque','other']).optional().default(''),
    notes: z.string().trim().max(1000).optional().default(''),
  }).refine(body => body.status !== 'paid' || !!body.payment_date, {
    message: 'A payment date is required when marking salary paid',
  }),
});

export const callLogsSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid conversation ID') }),
  query: z.object({ offset: z.coerce.number().int().min(0).max(100000).default(0) }),
});

export const createCallLogSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid conversation ID') }),
  body: z.object({ via: z.enum(['phone', 'whatsapp', 'auto']) }),
});

export const updateCallLogSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid call log ID') }),
  body: z.object({
    status: z.enum(['connected', 'missed', 'no_answer']),
    duration_seconds: z.number().int().min(0).max(86400).nullable().optional(),
  }).refine(body => body.status !== 'connected' || Number.isInteger(body.duration_seconds), {
    message: 'Enter the connected call duration in seconds',
  }),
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
    password: z.string().min(1, 'Password is required').max(200),
  }),
});

export const signupSchema = z.object({
  body: z.object({
    name: z.string().trim().max(100).optional(),
    businessName: z.string().min(2, 'Business name must be at least 2 characters').trim(),
    email: z.string().email('Invalid email address').trim().toLowerCase(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(200),
    industry: z.string().optional(),
    city: z.string().optional(),
    phone: z.string().trim().max(30).optional(),
  }),
});

export const accountEmailSchema = z.object({
  body: z.object({ email: z.string().email('Invalid email address').trim().toLowerCase() }),
});
export const accountTokenSchema = z.object({
  body: z.object({ token: z.string().min(32).max(200) }),
});
export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(32).max(200),
    password: z.string().min(8, 'Password must be at least 8 characters').max(200),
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
    assigned_to: z.string().uuid().nullable().optional(),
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
