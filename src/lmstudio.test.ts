import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { complete, listModels, requireModel } from './lmstudio.mjs';

const open: (() => void)[] = [];
afterEach(() => { for (const close of open.splice(0)) close(); });

/** A server answering every request with `answer`, handed the request's parsed body; its base URL and what it was sent. */
const serve = async (answer: (res: ServerResponse, body: any, req: IncomingMessage) => void) => {
  const bodies: any[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (c) => { text += c; });
    req.on('end', () => {
      const body = text ? JSON.parse(text) : null;
      bodies.push(body);
      answer(res, body, req);
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  open.push(() => { server.closeAllConnections(); server.close(); });
  const lm = { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, model: 'm', timeoutMin: 1 };
  return { lm, bodies, server };
};
const event = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
const delta = (d: object, finish: string | null = null) => event({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
const usage = (prompt: number, completion = 5) => event({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: completion } });
const reply = (text: string, { prompt = 100 } = {}) => `${delta({ content: text })}${delta({}, 'stop')}${usage(prompt)}data: [DONE]\n\n`;
const models = (...ids: string[]) => (res: ServerResponse) => res.end(JSON.stringify({ data: ids.map((id) => ({ id })) }));

describe('complete', () => {
  it('joins streamed content, split anywhere, and reads the usage', async () => {
    const bytes = Buffer.from(reply('naïve — ok'));
    const cut = bytes.indexOf(Buffer.from('ï')) + 1;
    const { lm } = await serve((res) => {
      res.write(bytes.subarray(0, cut));
      setTimeout(() => res.end(bytes.subarray(cut)), 10);
    });
    expect(await complete(lm, 'hi')).toMatchObject({ text: 'naïve — ok', promptTokens: 100, outputTokens: 5, seconds: expect.any(Number) });
  });

  it("leaves the model's thinking out", async () => {
    const thinking = async (body: string) => (await complete((await serve((res) => res.end(body))).lm, 'hi')).text;
    expect(await thinking(delta({ reasoning_content: '## draft' }) + reply('## real'))).toBe('## real');
    expect((await thinking(reply('<think>## draft</think>\n## real'))).trim()).toBe('## real');
    expect((await thinking(reply('## draft</think>\n## real'))).trim()).toBe('## real');
    expect(await thinking(reply('<think>## draft'))).toBe('');
  });

  it('sends the prompt as one user message, with no tools', async () => {
    const { lm, bodies } = await serve((res) => res.end(reply('x')));
    await complete(lm, 'hi');
    expect(bodies).toEqual([{ model: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true, stream_options: { include_usage: true } }]);
  });

  it('says to start the server when nothing answers', async () => {
    const { lm, server } = await serve(() => {});
    await new Promise((done) => server.close(done));
    const error = await complete(lm, 'hi').catch((e) => e);
    expect(error).toMatchObject({ kind: 'down' });
    expect(error.message).toContain(lm.baseUrl);
    expect(error.message).toMatch(/start .*server/i);
  });

  it.each([
    [400, { error: 'Model "m" not loaded' }, 'model'],
    [404, { error: { message: 'No models loaded. Please load a model.' } }, 'model'],
    [500, { error: 'Failed to load model' }, 'model'],
    [400, { error: 'tokens to keep is greater than the context length' }, 'context'],
    [500, { error: 'boom' }, 'http'],
  ])('reads a %i saying %j as %s', async (status, body, kind) => {
    const { lm } = await serve((res) => { res.statusCode = status; res.end(JSON.stringify(body)); });
    await expect(complete(lm, 'hi')).rejects.toMatchObject({ kind });
  });

  it('reads an error event inside a 200 stream', async () => {
    const { lm } = await serve((res) => res.end(`event: error\n${event({ error: { message: 'Reached context length of 8192 tokens' } })}`));
    await expect(complete(lm, 'hi')).rejects.toMatchObject({ kind: 'context' });
  });

  it('refuses a reply the context cut short, or one to a prompt the server cut', async () => {
    const short = await serve((res) => res.end(delta({ content: 'x' }, 'length') + usage(100)));
    await expect(complete(short.lm, 'hi')).rejects.toMatchObject({ kind: 'context' });
    const cut = await serve((res) => res.end(reply('<!-- done: 0 findings -->', { prompt: 99 })));
    await expect(complete(cut.lm, 'x'.repeat(600))).rejects.toMatchObject({ kind: 'context', message: expect.stringMatching(/cut/) });
  });

  it('gives up after timeoutMin and closes its connection', async () => {
    let closed = () => {};
    const gone = new Promise<void>((r) => { closed = r; });
    const { lm } = await serve((_res, _body, req) => req.socket.on('close', closed));
    await expect(complete({ ...lm, timeoutMin: 0.001 }, 'hi')).rejects.toMatchObject({ kind: 'timeout' });
    await gone;
  });

  it('reads a connection dropped mid-stream, or a stream that ends unfinished, as down', async () => {
    const dropped = await serve((res) => { res.write(delta({ content: 'x' })); setTimeout(() => res.destroy(), 10); });
    await expect(complete(dropped.lm, 'hi')).rejects.toMatchObject({ kind: 'down' });
    const ended = await serve((res) => res.end(delta({ content: 'x' })));
    await expect(complete(ended.lm, 'hi')).rejects.toMatchObject({ kind: 'down' });
  });
});

describe('requireModel', () => {
  it('passes a model the server offers, and lists what it offers otherwise', async () => {
    const { lm } = await serve(models('m', 'n'));
    expect(await listModels(lm)).toEqual(['m', 'n']);
    await requireModel(lm);
    for (const model of [undefined, 'other']) {
      await expect(requireModel({ ...lm, model })).rejects.toMatchObject({ kind: 'model', message: expect.stringMatching(/m, n/) });
    }
  });
});
