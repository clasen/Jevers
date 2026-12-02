import { TypeSafe, OpenRouter, Liquid, Perplexity, Cloudflare } from './providers/system-one.js';
import { OpenAIDecisions } from './providers/openai.js';
import { JeversError } from './errors.js';

export const PROVIDERS = {
    typesafe: TypeSafe,
    openrouter: OpenRouter,
    liquid: Liquid,
    perplexity: Perplexity,
    cloudflare: Cloudflare,
    openai: OpenAIDecisions,
};

/**
 * Model shortcuts: the single source for the fluent model methods.
 * Each one lists its routes in fallback order, keyed by provider id.
 * The first route is the native one and is on by default; the rest
 * are switched on with `mix` flags, e.g. { openrouter: true }.
 */
export const SHORTCUTS = {
    jev: {
        typesafe: { model: 'jev-1.14.0', modalities: ['text', 'image'] },
        openrouter: { model: '~typesafe/jev-latest', modalities: ['text', 'image'] },
    },
    d1: {
        liquid: { model: 'd1.2', modalities: ['text', 'image'] },
        openrouter: { model: 'liquid/d1.2', modalities: ['text', 'image'] },
    },
    d1Ultra: {
        liquid: { model: 'd1.3-ultra', modalities: ['text', 'image'] },
        openrouter: { model: 'liquid/d1.3-ultra', modalities: ['text', 'image'] },
    },
    d12Ultra: {
        liquid: { model: 'd1.2-ultra', modalities: ['text', 'image'] },
        openrouter: { model: 'liquid/d1.2-ultra', modalities: ['text', 'image'] },
    },
    d10: {
        liquid: { model: 'd1', modalities: ['text', 'image'] },
        openrouter: { model: 'liquid/d1', modalities: ['text', 'image'] },
    },
    d10Ultra: {
        liquid: { model: 'd1-ultra', modalities: ['text', 'image'] },
        openrouter: { model: 'liquid/d1-ultra', modalities: ['text', 'image'] },
    },
    decider: {
        perplexity: { model: 'pplx-decider-v1.3', modalities: ['text', 'image'] },
        openrouter: { model: 'perplexity/pplx-decider-v1.3:free', modalities: ['text', 'image'] },
    },
    deciderFlash: {
        perplexity: { model: 'pplx-decider-flash-v1.3', modalities: ['text', 'image'] },
        openrouter: { model: 'perplexity/pplx-decider-flash-v1.3:free', modalities: ['text', 'image'] },
    },
    decider12: {
        perplexity: { model: 'pplx-decider-v1.2', modalities: ['text', 'image'] },
        openrouter: { model: 'perplexity/pplx-decider-v1.2', modalities: ['text', 'image'] },
    },
    luna: {
        openai: { model: 'gpt-6-luna', modalities: ['text', 'image'] },
    },
    heygen: {
        openrouter: { model: 'heygen/heygen-decision-1', modalities: ['text', 'image'] },
    },
    clef: {
        cloudflare: { model: 'clef', modalities: ['text', 'image'] },
    },
    clefFlash: {
        cloudflare: { model: 'clef-flash', modalities: ['text', 'image'] },
    },
};

/**
 * The routes a shortcut attaches: { provider, model, modalities }.
 * Flag precedence: native default < instance `mix` < call `mix`.
 * A call-level `model` replaces the native route's model.
 */
export function resolveShortcut(name, { model, mix } = {}, instanceMix = {}, providerOptions = {}) {
    const spec = SHORTCUTS[name];
    if (!spec) throw new JeversError(`Unknown model shortcut "${name}"`);
    const [native] = Object.keys(spec);
    const flags = { [native]: true, ...instanceMix, ...mix };
    return Object.entries(spec)
        .filter(([provider]) => flags[provider])
        .map(([provider, route]) => ({
            provider: new PROVIDERS[provider](providerOptions[provider]),
            model: provider === native && model ? model : route.model,
            modalities: route.modalities,
        }));
}
