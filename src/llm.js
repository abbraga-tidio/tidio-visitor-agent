import Anthropic from '@anthropic-ai/sdk';
import { config, profile } from './config.js';
import { seededRng, pick } from './util.js';

const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;

const LANG_NAMES = {
  en: 'English', pl: 'Polish', de: 'German', es: 'Spanish', fr: 'French', pt: 'Portuguese',
  it: 'Italian', nl: 'Dutch', cs: 'Czech', sv: 'Swedish', da: 'Danish', fi: 'Finnish', ro: 'Romanian',
};
export const langName = (code) => LANG_NAMES[code] ?? code;

async function ask(system, user, maxTokens = 600) {
  if (!client) throw new Error('ANTHROPIC_API_KEY not set');
  const res = await client.messages.create({
    model: config.model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
  });
  return res.content.map((c) => c.text ?? '').join('').trim();
}

function json(text) {
  const m = text.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : text);
}

const store = () => `${profile.site.brand}, ${profile.site.description}`;
const catalogText = (catalog) => catalog.length
  ? catalog.map((p) => `- ${p.name}${p.price || p.note ? ` (${[p.price, p.note].filter(Boolean).join(', ')})` : ''}`).join('\n')
  : '(product list unknown — keep product references generic)';

// Fills {product} / {sold_out_product} in a scenario goal with a real catalog item.
function resolveGoal(scenario, catalog, seed) {
  const rng = seededRng(String(seed));
  const product = catalog.length ? pick(rng, catalog) : null;
  const soldOut = catalog.filter((p) => /sold out|unavailable/i.test(p.note ?? ''));
  const soldProduct = soldOut.length ? pick(rng, soldOut) : product;
  const goal = scenario.goal
    .replaceAll('{product}', product?.name ?? 'a product')
    .replaceAll('{sold_out_product}', soldProduct?.name ?? 'a product');
  const focus = scenario.goal.includes('{sold_out_product}') ? soldProduct : scenario.goal.includes('{product}') ? product : null;
  return { ...scenario, goal, product: focus?.name };
}

export async function makePersona(visit, catalog) {
  const raw = profile.scenarios.find((s) => s.id === visit.scenario);
  if (!raw) throw new Error(`Unknown scenario ${visit.scenario} in profile ${profile.name}`);
  const scenario = resolveGoal(raw, catalog, visit.seed);
  const fallback = {
    firstName: 'Alex', lastName: 'Morgan', city: 'Madrid', country: 'ES',
    backstory: 'Found the shop through a friend.', interestedIn: scenario.product ?? catalog[0]?.name ?? 'a product',
  };
  if (!client) return { ...fallback, scenario };
  const out = await ask(
    'You create realistic, varied online-shopper personas for testing a customer-support chat. Reply with JSON only.',
    `Store: ${store()}. Catalog:\n${catalogText(catalog)}\n\n` +
    `Create one shopper. Language: ${langName(visit.lang)}. Mood: ${visit.mood}. Device: ${visit.device}.\n` +
    `Their goal: ${scenario.goal}\n` +
    `Use a name and city plausible for the language. Random seed for variety: ${visit.seed}.\n` +
    `JSON keys: firstName, lastName, city, country (ISO2), backstory (1 sentence), interestedIn (a catalog product name` +
    (scenario.product ? `; use "${scenario.product}"` : '') + `).`,
    300,
  );
  return { ...fallback, ...json(out), scenario };
}

const personaSystem = (p, visit) =>
  `You are role-playing a real shopper on the web shop of ${store()}, talking to its support chat or email.\n` +
  `You are ${p.firstName} ${p.lastName} from ${p.city}. ${p.backstory}\n` +
  `Mood: ${visit.mood}. Write in ${langName(visit.lang)}.\n` +
  `Your goal: ${p.scenario.goal} Product of interest: ${p.interestedIn}.\n` +
  `Write like a real person typing: short, casual, occasional typo, no sign-offs in chat, never mention being an AI or a test.`;

// Decide the next chat message given what the widget currently shows.
export async function nextChatMessage(p, visit, transcript, turn) {
  if (!client) return { message: turn === 0 ? `hi, quick question about ${p.interestedIn}` : '', end: turn > 0 };
  const out = await ask(
    personaSystem(p, visit),
    `This is the chat so far (as visible in the widget, may include UI text — ignore it):\n"""\n${transcript || '(empty)'}\n"""\n` +
    `Turn ${turn + 1} of at most ${config.chat.maxTurns}. Decide your next move.\n` +
    `- If the chat is empty, write your opening message.\n` +
    `- If your question was answered or you lost interest, you may say a short thanks/bye and end, or just end silently.\n` +
    `- If the bot offers buttons/quick replies, you may answer with the exact button text.\n` +
    `- If asked for your email, give ${p.email}.\n` +
    `Reply JSON only: {"message": string ("" to send nothing), "end": boolean, "satisfied": boolean}`,
    300,
  );
  return json(out);
}

export async function writeEmail(p, visit, chatTranscript) {
  if (!client) return { subject: 'Question about my order', body: `Hello, where is my order #1012? Thanks, ${p.firstName}` };
  const out = await ask(
    personaSystem(p, visit),
    `Write an email to the shop's support address.` +
    (chatTranscript ? ` You already tried the website chat and were not fully satisfied; reference that briefly. Chat was:\n"""\n${chatTranscript}\n"""` : '') +
    `\nEmails can be longer than chat and can have a sign-off with your first name. Reply JSON only: {"subject": string, "body": string}`,
    600,
  );
  return json(out);
}
