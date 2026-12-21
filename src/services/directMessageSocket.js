const MAX_BACKOFF_MS = 15000;
const HEARTBEAT_MS = 25000;
const SEND_TIMEOUT_MS = 8000;

export function buildDirectMessageWsUrl(path = '/api/v1/ws/direct-messages') {
  if (typeof window === 'undefined' || !window.location?.host) return '';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

export function createDirectMessageSocket(handlers = {}) {
  let socket = null;
  let closed = false;
  let attempt = 0;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  const pendingSends = new Map();

  function setStatus(status) {
    handlers.onStatus?.(status);
  }

  function clearHeartbeat() {
    if (heartbeatTimer) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function clearReconnect() {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function rejectPending(reason) {
    for (const [reqId, entry] of pendingSends.entries()) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pendingSends.delete(reqId);
    }
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer) return;
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempt, 4));
    attempt += 1;
    setStatus('reconnecting');
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function handleFrame(frame) {
    if (!frame || typeof frame !== 'object') return;
    if (frame.type === 'connected') {
      attempt = 0;
      setStatus('connected');
      handlers.onConnected?.(frame);
      return;
    }
    if (frame.type === 'ack') {
      const pending = pendingSends.get(frame.clientRequestId);
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingSends.delete(frame.clientRequestId);
        pending.resolve(frame.message);
      }
      if (frame.message) handlers.onMessage?.(frame.message, frame);
      return;
    }
    if (frame.type === 'message') {
      if (frame.message) handlers.onMessage?.(frame.message, frame);
      return;
    }
    if (frame.type === 'unread') {
      handlers.onUnread?.(frame.unreadCount, frame);
      return;
    }
    if (frame.type === 'read') {
      handlers.onRead?.(frame);
      return;
    }
    if (frame.type === 'error') {
      const pending = frame.clientRequestId
        ? pendingSends.get(frame.clientRequestId)
        : null;
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingSends.delete(frame.clientRequestId);
        const err = new Error(frame.message || '发送失败');
        err.code = frame.code;
        err.retryAfter = frame.retryAfter;
        pending.reject(err);
      } else {
        handlers.onError?.(frame);
      }
    }
  }

  function connect() {
    if (
      closed ||
      typeof window === 'undefined' ||
      typeof WebSocket !== 'function'
    ) {
      setStatus('fallback');
      return;
    }
    const url = buildDirectMessageWsUrl();
    if (!url) {
      setStatus('fallback');
      return;
    }
    if (
      socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    clearReconnect();
    setStatus('connecting');
    try {
      const ws = new WebSocket(url);
      socket = ws;
      ws.addEventListener('open', () => {
        if (closed || socket !== ws) return;
        attempt = 0;
        clearHeartbeat();
        heartbeatTimer = window.setInterval(() => {
          if (socket === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, HEARTBEAT_MS);
      });
      ws.addEventListener('message', (event) => {
        if (closed || socket !== ws) return;
        try {
          handleFrame(JSON.parse(event.data));
        } catch {
          /* Ignore malformed push frames gracefully. */
        }
      });
      ws.addEventListener('close', (event) => {
        if (socket !== ws) return;
        clearHeartbeat();
        socket = null;
        rejectPending('实时连接已断开，切换 HTTP 重试');
        if (closed || event?.code === 1008 || event?.code === 4401) {
          setStatus('fallback');
          return;
        }
        scheduleReconnect();
      });
      ws.addEventListener('error', () => {
        if (closed || socket !== ws) return;
        setStatus('reconnecting');
      });
    } catch {
      setStatus('fallback');
      scheduleReconnect();
    }
  }

  function isOpen() {
    return (
      typeof WebSocket === 'function' &&
      Boolean(socket) &&
      socket.readyState === WebSocket.OPEN
    );
  }

  function sendMessage({ conversationId, content, clientRequestId }) {
    if (!isOpen()) return null;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pendingSends.delete(clientRequestId);
        reject(new Error('实时发送超时'));
      }, SEND_TIMEOUT_MS);
      pendingSends.set(clientRequestId, { resolve, reject, timer });
      try {
        socket.send(
          JSON.stringify({
            type: 'send',
            conversationId,
            content,
            clientRequestId,
          }),
        );
      } catch (err) {
        window.clearTimeout(timer);
        pendingSends.delete(clientRequestId);
        reject(err);
      }
    });
  }

  function markRead(conversationId) {
    if (!isOpen() || !conversationId) return false;
    try {
      socket.send(JSON.stringify({ type: 'read', conversationId }));
      return true;
    } catch {
      return false;
    }
  }

  function disconnect() {
    closed = true;
    clearReconnect();
    clearHeartbeat();
    rejectPending('连接已关闭');
    const current = socket;
    socket = null;
    if (current) {
      try {
        current.close(1000, 'leave');
      } catch {
        /* Ignore close failures. */
      }
    }
  }

  return {
    connect,
    disconnect,
    isOpen,
    sendMessage,
    markRead,
  };
}

const listeners = new Set();
let sharedClient = null;
let sharedStatus = 'fallback';

function emitShared(type, payload) {
  for (const listener of listeners) {
    try {
      listener(type, payload);
    } catch {
      /* Listener errors must not break WebSocket delivery. */
    }
  }
}

export const sharedDirectMessageSocket = {
  start() {
    if (sharedClient) return;
    sharedClient = createDirectMessageSocket({
      onStatus(status) {
        sharedStatus = status;
        emitShared('status', status);
      },
      onConnected(frame) {
        emitShared('connected', frame);
      },
      onMessage(message, frame) {
        emitShared('message', { message, frame });
      },
      onUnread(unreadCount, frame) {
        emitShared('unread', { unreadCount, frame });
      },
      onRead(frame) {
        emitShared('read', frame);
      },
      onError(frame) {
        emitShared('error', frame);
      },
    });
    sharedClient.connect();
  },
  stop() {
    if (!sharedClient) return;
    sharedClient.disconnect();
    sharedClient = null;
    sharedStatus = 'fallback';
    emitShared('status', 'fallback');
  },
  isOpen() {
    return Boolean(sharedClient?.isOpen());
  },
  status() {
    return sharedStatus;
  },
  sendMessage(payload) {
    return sharedClient ? sharedClient.sendMessage(payload) : null;
  },
  markRead(conversationId) {
    return sharedClient ? sharedClient.markRead(conversationId) : false;
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
