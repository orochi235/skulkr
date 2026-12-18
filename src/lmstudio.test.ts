import { describe, expect, it } from 'vitest';
import { complete, contextOf, listModels, requireModel } from './lmstudio.mjs';
import { delta, event, models, reply, serve, usage } from './lmstudioTestKit.ts';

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
    expect((await thinking(reply('<think>a draft on `</think>` tags\n## draft\n</think>\n## real'))).trim()).toBe('## real');
    expect((await thinking(reply('<think></think>## real'))).trim()).toBe('## real');
  });

  it('keeps findings that quote the thinking tags', async () => {
    const text = '## one\n- scenario: text after `</think>` is lost\n\n## two\n- scenario: an unclosed `<think>` cuts the rest\n\n<!-- done: 2 findings -->';
    expect((await complete((await serve((res) => res.end(reply(text)))).lm, 'hi')).text).toBe(text);
    expect((await complete((await serve((res) => res.end(reply(`<think>\ndraft\n</think>\n${text}`)))).lm, 'hi')).text.trim()).toBe(text);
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
    await expect(complete(short.lm, 'hi')).rejects.toMatchObject({ kind: 'reply' });
    const midway = await serve((res) => res.end(delta({ reasoning_content: 'hm' }) + event({ error: { message: 'Reached context length of 8192 tokens' } })));
    await expect(complete(midway.lm, 'hi')).rejects.toMatchObject({ kind: 'reply' });
    const cut = await serve((res) => res.end(reply('<!-- done: 0 findings -->', { prompt: 99 })));
    await expect(complete(cut.lm, 'x'.repeat(600))).rejects.toMatchObject({ kind: 'context', message: expect.stringMatching(/cut/) });
  });

  it('refuses a reply with no token count, since nothing shows the prompt was read whole', async () => {
    const { lm } = await serve((res) => res.end(delta({ content: '<!-- done: 0 findings -->' }) + delta({}, 'stop')));
    await expect(complete(lm, 'hi')).rejects.toMatchObject({ kind: 'context', message: expect.stringMatching(/no token count/) });
  });

  it('refuses a stream that is not JSON', async () => {
    const { lm } = await serve((res) => res.end('data: {"choices\n\n'));
    await expect(complete(lm, 'hi')).rejects.toMatchObject({ kind: 'http' });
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

describe('contextOf', () => {
  it("reads the loaded model's context length beside the OpenAI API, and null when the server does not say", async () => {
    const asked: (string | undefined)[] = [];
    const says = async (status: number, body: unknown) => {
      const { lm } = await serve((res, _body, req) => { asked.push(req.url); res.statusCode = status; res.end(typeof body === 'string' ? body : JSON.stringify(body)); });
      return contextOf(lm);
    };
    expect(await says(200, { data: [{ id: 'n', loaded_context_length: 1 }, { id: 'm', loaded_context_length: 8192 }] })).toBe(8192);
    expect(asked).toEqual(['/api/v0/models']);
    expect(await says(200, { data: [{ id: 'm', max_context_length: 262144 }] })).toBe(null);
    expect(await says(200, 'not JSON')).toBe(null);
    expect(await says(404, {})).toBe(null);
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
