/** A stand-in for LM Studio's HTTP server, for tests. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach } from 'vitest';

const open: (() => void)[] = [];
afterEach(() => { for (const close of open.splice(0)) close(); });

/** A server answering every request with `answer`, handed the request's parsed body; its base URL and what it was sent. */
export const serve = async (answer: (res: ServerResponse, body: any, req: IncomingMessage) => void) => {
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
export const event = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
export const delta = (d: object, finish: string | null = null) => event({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
export const usage = (prompt: number, completion = 5) => event({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: completion } });
export const reply = (text: string, { prompt = 100 } = {}) => `${delta({ content: text })}${delta({}, 'stop')}${usage(prompt)}data: [DONE]\n\n`;
export const models = (...ids: string[]) => (res: ServerResponse) => res.end(JSON.stringify({ data: ids.map((id) => ({ id })) }));
