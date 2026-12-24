import {one,q} from '../db.js';
import {logger} from './logger.js';

export const plans = [
  {id:'pilot',name:'Free pilot',monthlyInr:0,conversations:500},
  {id:'starter',name:'Starter',monthlyInr:7999,conversations:300},
  {id:'growth',name:'Growth',monthlyInr:14999,conversations:null},
];

const tokens=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const rate=n=>Number.isFinite(n)&&n>=0;

export function measureUsage(provider,data,prices){
  const gemini=provider==='gemini';
  const usage=(gemini?data.usageMetadata:data.usage)||{};
  const input=tokens(gemini?usage.promptTokenCount:usage.input_tokens);
  const output=tokens(gemini?usage.candidatesTokenCount:usage.output_tokens);
  const extra=tokens(gemini?(usage.thoughtsTokenCount??0):0);
  const cached=gemini?usage.cachedContentTokenCount:
    usage.cache_creation_input_tokens||usage.cache_read_input_tokens;
  const inputTokens=input===null?null:input+(gemini?0:(usage.cache_creation_input_tokens||0)+(usage.cache_read_input_tokens||0));
  const outputTokens=output===null||extra===null?null:output+extra;
  const priced=!cached && inputTokens!==null && outputTokens!==null &&
    rate(prices?.input) && rate(prices?.output);
  const usd=priced?(inputTokens*prices.input+outputTokens*prices.output)/1e6:null;
  return {inputTokens,outputTokens,usd};
}

export async function recordUsage(businessId,provider,model,purpose,data){
  if(!businessId)return;
  try{
    let rates;
    try{rates=JSON.parse(process.env.AI_RATES_USD_PER_MILLION||'{}')}
    catch{logger.error('Invalid AI rates. Recording tokens without cost.')}
    const {inputTokens,outputTokens,usd}=measureUsage(provider,data,rates?.[provider+':'+model]);
    await q(`INSERT INTO ai_usage_events
      (business_id,provider,model,purpose,input_tokens,output_tokens,estimated_usd)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,[businessId,provider,model,purpose,inputTokens,outputTokens,usd]);
  }catch(e){
    // Metering cannot cause a second provider call or suppress a customer reply.
    logger.error('AI usage recording failed',{provider,model,code:e.code||e.name});
  }
}

export async function planSummary(businessId){
  const business=await one(`SELECT b.plan,r.plan AS requested,r.requested_at
    FROM businesses b LEFT JOIN plan_requests r ON b.id=r.business_id WHERE b.id=$1`,[businessId]);
  const usage=await one(`WITH period AS (
      SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS start
    ) SELECT
      (SELECT count(*)::int FROM conversations,period WHERE business_id=$1 AND created_at>=period.start) AS conversations,
      (SELECT count(*)::int FROM messages m JOIN conversations c ON c.id=m.conversation_id,period
        WHERE c.business_id=$1 AND m.sender='ai' AND m.created_at>=period.start) AS ai_messages,
      count(*)::int AS calls, count(*) FILTER (WHERE purpose='intent')::int AS intent_calls,
      sum(input_tokens)::float8 AS input_tokens,sum(output_tokens)::float8 AS output_tokens,
      count(*) FILTER (WHERE estimated_usd IS NULL)::int AS unpriced,
      sum(estimated_usd)::float8 AS estimated_usd
    FROM ai_usage_events,period WHERE business_id=$1 AND created_at>=period.start`,[businessId]);
  const limit=plans.find(p=>p.id===business.plan)?.conversations;
  const status=!limit?'open':usage.conversations>=limit?'reached':
    usage.conversations>=limit*0.8?'near':'normal';
  return {...business,plans,usage,status};
}
