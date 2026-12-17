// Ask Claude: one turn of the hub's conversation with Claude, sent to the Anthropic API.
//
// The browser (app/js/data/claude.js) owns the conversation, the system prompt and the tool list, and
// runs every tool itself against the data already on the device. Claude's tools only read data or
// propose changes; Keith approves each proposal in the hub before anything is written. So this
// function holds the one thing the browser must never see, the API key, and fixes the model, effort
// and limits so the cost can't drift.
//
// It also keeps a running total of what the month has cost in Firestore (private/claude), so the
// panel can show it. The Anthropic Console's monthly limit is the real cap.
const { defineSecret } = require('firebase-functions/params');

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

// THE MODEL. To upgrade to the top model, change this to 'claude-opus-5-5' and run
// `firebase deploy --only functions`. Nothing else needs to change.
const MODEL = 'claude-sonnet-5-5';
const EFFORT = 'medium';
const MAX_TOKENS = 32000;
const MAX_BODY_CHARS = 9_000_000; // callable requests are capped at 10 MB; photos are resized first

// US dollars per million tokens (December 2026). Only used for the cost shown in the panel:
// the Console's billing is the real figure.
const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};
const PRICE = PRICES[MODEL] || PRICES['claude-opus-5-5'];

let sdk = null; // loaded on first use: the deploy tool times out if loading this file is slow
function client() {
  if (!sdk) {
    const Anthropic = require('@anthropic-ai/sdk');
    sdk = new (Anthropic.default || Anthropic)({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2 });
  }
  return sdk;
}

function costMicros(u = {}) {
  const m = (u.input_tokens || 0) * PRICE.input + (u.output_tokens || 0) * PRICE.output
    + (u.cache_creation_input_tokens || 0) * PRICE.cacheWrite + (u.cache_read_input_tokens || 0) * PRICE.cacheRead;
  return Math.round(m); // tokens x $/M = micro-dollars
}

function friendly(err, HttpsError) {
  const status = err?.status;
  const msg = String(err?.error?.error?.message || err?.message || '');
  if (status === 401 || status === 403) return new HttpsError('failed-precondition', 'Anthropic turned the API key down. Check the ANTHROPIC_API_KEY secret (docs/ASK-CLAUDE-SETUP.md).');
  if (/credit balance|billing|spend limit|usage limit/i.test(msg)) return new HttpsError('resource-exhausted', 'The Anthropic account is out of credit or at its monthly limit. Add credit or raise the limit in the Anthropic Console.');
  if (status === 429) return new HttpsError('resource-exhausted', 'Claude is busy (rate limit). Try again in a minute.');
  if (status === 529 || status === 503) return new HttpsError('unavailable', 'Claude is overloaded right now. Try again in a minute.');
  if (status === 400) return new HttpsError('invalid-argument', `Claude couldn't read that request: ${msg.slice(0, 300)}`);
  return new HttpsError('internal', `Claude didn't answer: ${msg.slice(0, 300) || 'unknown error'}`);
}

exports.claudeAsk = (onCall, HttpsError, owner, fs) => onCall(
  { secrets: [ANTHROPIC_API_KEY], cors: true, region: 'us-central1', maxInstances: 2, timeoutSeconds: 540, memory: '512MiB' },
  async (req) => {
    owner(req);
    const { system, tools, messages } = req.data || {};
    if (typeof system !== 'string' || !Array.isArray(tools) || !Array.isArray(messages) || !messages.length) {
      throw new HttpsError('invalid-argument', 'Expected system, tools and messages.');
    }
    if (tools.length > 40 || JSON.stringify(req.data).length > MAX_BODY_CHARS) {
      throw new HttpsError('invalid-argument', 'That conversation is too big. Start a new chat.');
    }

    let msg;
    try {
      // Streamed so a long answer can't hit an HTTP timeout; we only want the finished message.
      const stream = client().beta.messages.stream({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        thinking: { type: 'adaptive' },
        output_config: { effort: EFFORT },
        // If a safety check wrongly declines, Anthropic retries on its default fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // Cache the system prompt, tools and conversation so follow-up turns cost a fraction.
        cache_control: { type: 'ephemeral' },
        system,
        tools,
        messages,
      });
      msg = await stream.finalMessage();
    } catch (err) {
      console.error('claudeAsk', err?.status, err?.message);
      throw friendly(err, HttpsError);
    }

    const micros = costMicros(msg.usage);
    const month = new Date().toISOString().slice(0, 7);
    let monthMicros = null;
    try {
      const { db, FieldValue } = fs();
      const ref = db.doc('private/claude');
      await ref.set({ months: { [month]: { micros: FieldValue.increment(micros), calls: FieldValue.increment(1) } } }, { merge: true });
      monthMicros = (await ref.get()).get(`months.${month}.micros`) ?? null;
    } catch (err) { console.warn('claude usage tally', err?.message); }

    return {
      content: msg.content,
      stop_reason: msg.stop_reason,
      stop_details: msg.stop_details || null,
      model: msg.model,
      usage: msg.usage,
      costMicros: micros,
      monthMicros,
    };
  },
);
