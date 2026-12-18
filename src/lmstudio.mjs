/**
 * A model served by LM Studio's OpenAI-compatible HTTP API (the config's `lmstudio`), for `skulkr scour scan`: one
 * prompt in, the streamed reply out, and each way the server fails told apart.
 */
import http from 'node:http';
import https from 'node:https';

/** A request that failed: `down` (nothing answers, or the connection dropped), `model` (none set, offered, or loaded),
 *  `timeout`, `context` (the prompt outgrew the model's context, or may have), `reply` (the reply outgrew what the prompt
 *  left of it), `unfinished` (a reply short of its closing line), or `http` (any other error answer). */
export class LmStudioError extends Error {
  /** @param {'down' | 'model' | 'timeout' | 'context' | 'reply' | 'unfinished' | 'http'} kind @param {string} message */
  constructor(kind, message) {
    super(message);
    this.name = 'LmStudioError';
    this.kind = kind;
  }
}

/** English and code run about 3.5 characters a token; a count under one token per this many means the prompt was cut. */
const LEAST_TOKENS_PER_CHARS = 6;

/** The most minutes a model listing may take. */
const LIST_TIMEOUT_MIN = 0.5;

/** The message inside an error answer's JSON, or its text. */
const messageIn = (text) => {
  try {
    const { error, message } = JSON.parse(text);
    return String(error?.message ?? error ?? message ?? text);
  } catch {
    return text.trim();
  }
};

const refusal = (message, status) => {
  const kind = /not loaded|no models? loaded|failed to load/i.test(message) ? 'model' : /context/i.test(message) ? 'context' : 'http';
  return new LmStudioError(kind, `LM Studio answered ${status}: ${message || 'no message'}`);
};

/**
 * One request to `path` under `lm.baseUrl`, its answer's text handed to `onText` as it comes. One timer bounds the
 * whole of it, where `fetch` gives up five minutes into a silence a long think can pass.
 */
const request = (lm, path, { body, timeoutMin = lm.timeoutMin, onText }) => new Promise((done, fail) => {
  const url = new URL(`${lm.baseUrl.replace(/\/+$/, '')}${path}`);
  const payload = body && JSON.stringify(body);
  const req = (url.protocol === 'https:' ? https : http).request(url, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {},
  });
  let settled = false;
  let answered = false;
  const finish = (settle, value) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    settle(value);
    req.destroy();
  };
  const timer = setTimeout(() => finish(fail, new LmStudioError('timeout', `LM Studio at ${lm.baseUrl} had not finished after ${timeoutMin} minutes`)), timeoutMin * 60_000);
  const broke = (error) => {
    const why = error.code ?? error.message;
    finish(fail, new LmStudioError('down', answered
      ? `LM Studio at ${lm.baseUrl} dropped the connection (${why})`
      : `nothing answers at ${lm.baseUrl} (${why}); start LM Studio's server there, on the network if it is another machine`));
  };
  req.on('error', broke);
  req.on('response', (res) => {
    answered = true;
    const ok = res.statusCode >= 200 && res.statusCode < 300;
    let refused = '';
    res.setEncoding('utf8');
    res.on('data', (text) => {
      if (settled) return;
      try {
        if (ok) onText(text);
        else refused += text;
      } catch (error) {
        finish(fail, error);
      }
    });
    res.on('error', broke);
    res.on('end', () => (ok ? finish(done) : finish(fail, refusal(messageIn(refused), res.statusCode))));
  });
  req.end(payload || undefined);
});

/** The ids of the models the server offers. */
export const listModels = async (lm) => {
  let text = '';
  await request(lm, '/models', { timeoutMin: Math.min(lm.timeoutMin, LIST_TIMEOUT_MIN), onText: (t) => { text += t; } });
  try {
    return JSON.parse(text).data.map((m) => m.id);
  } catch {
    throw new LmStudioError('http', `${lm.baseUrl}/models did not answer with a list of models`);
  }
};

/** Throws unless the server offers `lm.model`. */
export const requireModel = async (lm) => {
  const offered = await listModels(lm);
  if (lm.model && offered.includes(lm.model)) return;
  const list = offered.length ? `it offers ${offered.join(', ')}` : 'it offers none';
  throw new LmStudioError('model', lm.model ? `LM Studio at ${lm.baseUrl} has no model ${lm.model}; ${list}` : `no model set: set lmstudio.model in the config, or SKULKR_MODEL. At ${lm.baseUrl}, ${list}`);
};

/**
 * The context, in tokens, `lm.model` is loaded with, or null when the server does not say: it is in LM Studio's own
 * listing, beside the OpenAI one, and not every version gives it.
 */
export const contextOf = async (lm) => {
  let text = '';
  try {
    await request({ ...lm, baseUrl: new URL(lm.baseUrl).origin }, '/api/v0/models', { timeoutMin: Math.min(lm.timeoutMin, LIST_TIMEOUT_MIN), onText: (t) => { text += t; } });
    return JSON.parse(text).data.find((m) => m.id === lm.model)?.loaded_context_length ?? null;
  } catch {
    return null;
  }
};

/** A `</think>` that ends its line, as a model's own does; one quoted in a finding has text or a backtick after it. */
const CLOSES = /<\/think>[ \t]*(?=\r?\n|$)/;

/**
 * A reply without the model's thinking: each `<think>` that starts a line, to its close, or to the end in a reply cut
 * short. Some templates open the thinking before the reply starts, so a close with no open cuts all before it.
 */
const withoutThinking = (text) => {
  const open = /^[ \t]*<think>/m.exec(text);
  const opened = CLOSES.exec(open ? text.slice(0, open.index) : text);
  if (opened) return withoutThinking(text.slice(opened.index + opened[0].length));
  if (!open) return text;
  const inside = text.slice(open.index + open[0].length);
  const close = CLOSES.exec(inside) ?? /<\/think>/.exec(inside);
  return text.slice(0, open.index) + (close ? withoutThinking(inside.slice(close.index + close[0].length)) : '');
};

/** One event of a streamed reply. */
const eventIn = (data) => {
  try {
    return JSON.parse(data);
  } catch {
    throw new LmStudioError('http', `LM Studio sent a line that is not JSON: ${data.slice(0, 100)}`);
  }
};

/** `prompt` answered by `lm.model`: `{ text, promptTokens, outputTokens, seconds }`. A reply with no token count is
 *  refused, since only the count shows the server read the whole prompt. */
export const complete = async (lm, prompt) => {
  const started = Date.now();
  let text = '';
  let pending = '';
  let usage = null;
  let finish = null;
  let begun = false;
  const read = (line) => {
    const data = /^data:\s*(.*)$/.exec(line)?.[1];
    if (!data || data === '[DONE]') return;
    const event = eventIn(data);
    if (event.error) {
      const error = refusal(messageIn(data), 'an error');
      throw begun && error.kind === 'context' ? new LmStudioError('reply', error.message) : error;
    }
    usage = event.usage ?? usage;
    const choice = event.choices?.[0];
    text += choice?.delta?.content ?? '';
    begun ||= Boolean(choice?.delta?.content || choice?.delta?.reasoning_content);
    finish = choice?.finish_reason ?? finish;
  };
  await request(lm, '/chat/completions', {
    body: { model: lm.model, messages: [{ role: 'user', content: prompt }], stream: true, stream_options: { include_usage: true } },
    onText: (chunk) => {
      const lines = (pending + chunk).split(/\r?\n/);
      pending = lines.pop() ?? '';
      lines.forEach(read);
    },
  });
  if (!finish) throw new LmStudioError('down', `LM Studio at ${lm.baseUrl} ended its reply unfinished`);
  if (finish === 'length') throw new LmStudioError('reply', 'the reply ran out of context before it finished; load the model with a longer context, or lower lmstudio.bundleTokens');
  if (!usage) throw new LmStudioError('context', 'the reply came with no token count, so nothing shows the server read the whole prompt');
  if (usage.prompt_tokens < prompt.length / LEAST_TOKENS_PER_CHARS) {
    throw new LmStudioError('context', `the prompt was cut: the server read ${usage.prompt_tokens} tokens of ${prompt.length} characters; load the model with a longer context, or lower lmstudio.bundleTokens`);
  }
  return { text: withoutThinking(text), promptTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens, seconds: (Date.now() - started) / 1000 };
};
