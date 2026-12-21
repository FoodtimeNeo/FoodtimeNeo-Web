import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDirectMessageSocket } from './directMessageSocket.js';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = MockWebSocket.CONNECTING;
    this.sent = [];
    this.listeners = new Map();
    MockWebSocket.instances.push(this);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  emit(type, event) {
    for (const fn of this.listeners.get(type) || []) fn(event);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.emit('open', {});
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.emit('close', { code: 1000 });
  }
}

let origWebSocket;
beforeEach(() => {
  MockWebSocket.instances = [];
  origWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = MockWebSocket;
  vi.useFakeTimers();
});

afterEach(() => {
  globalThis.WebSocket = origWebSocket;
  vi.useRealTimers();
});

it('通过 WebSocket 双向发送私信、接收 ack/推送并支持心跳和重连', async () => {
  const onMessage = vi.fn();
  const onUnread = vi.fn();
  const onStatus = vi.fn();
  const client = createDirectMessageSocket({ onMessage, onUnread, onStatus });
  client.connect();

  const ws = MockWebSocket.instances[0];
  expect(ws.url).toContain('/api/v1/ws/direct-messages');
  ws.open();
  ws.emit('message', {
    data: JSON.stringify({ type: 'connected', unreadCount: 1 }),
  });
  expect(onStatus).toHaveBeenLastCalledWith('connected');
  expect(client.isOpen()).toBe(true);

  const sendPromise = client.sendMessage({
    conversationId: 'c1',
    content: '哈喽',
    clientRequestId: 'req-1',
  });
  expect(ws.sent).toEqual([
    {
      type: 'send',
      conversationId: 'c1',
      content: '哈喽',
      clientRequestId: 'req-1',
    },
  ]);

  const msg = {
    id: 'm1',
    conversationId: 'c1',
    senderId: 'me',
    content: '哈喽',
    sentAtMs: 1790000000000,
  };
  ws.emit('message', {
    data: JSON.stringify({
      type: 'ack',
      clientRequestId: 'req-1',
      message: msg,
    }),
  });
  await expect(sendPromise).resolves.toEqual(msg);
  expect(onMessage).toHaveBeenCalledWith(msg, expect.any(Object));

  ws.emit('message', {
    data: JSON.stringify({ type: 'unread', unreadCount: 3 }),
  });
  expect(onUnread).toHaveBeenCalledWith(3, expect.any(Object));

  client.markRead('c1');
  expect(ws.sent[1]).toEqual({ type: 'read', conversationId: 'c1' });

  // 非主动关闭时指数退避重连
  ws.emit('close', { code: 1006 });
  expect(onStatus).toHaveBeenLastCalledWith('reconnecting');
  await vi.advanceTimersByTimeAsync(1000);
  expect(MockWebSocket.instances).toHaveLength(2);

  client.disconnect();
});
