import { API_URL, clearSession } from "./client.js";

const listeners = new Set();

export function subscribeRealtimeEvents(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitEvent(eventPayload) {
  for (const listener of listeners) {
    try {
      listener(eventPayload);
    } catch {
      // Isola falhas individuais de inscritos
    }
  }
}

function dispatchSseBlock(rawBlock) {
  if (!rawBlock) return;
  const lines = rawBlock.split(/\r?\n/);
  const dataLines = [];
  let eventName = "message";

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0 || eventName === "connected") {
    return;
  }

  try {
    const parsed = JSON.parse(dataLines.join("\n"));
    if (parsed && typeof parsed === "object") {
      emitEvent(parsed);
    }
  } catch {
    // Ignora frames malformados
  }
}

export function startRealtimeStream(token) {
  if (!token) return () => {};

  let stopped = false;
  let activeController = null;
  let reconnectTimer = null;
  let retryDelayMs = 1000;

  async function connect() {
    if (stopped) return;
    activeController = new AbortController();

    try {
      const response = await fetch(`${API_URL}/events/stream`, {
        method: "GET",
        headers: {
          Accept: "text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        signal: activeController.signal,
      });

      if (!response.ok || !response.body) {
        if (response.status === 401 || response.status === 403) {
          if (response.status === 401 && typeof window !== "undefined") {
            clearSession();
            window.dispatchEvent(new CustomEvent("abacachat:unauthorized"));
          }
          return;
        }
        throw new Error(`HTTP ${response.status}`);
      }

      retryDelayMs = 1000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      try {
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            dispatchSseBlock(block);
          }
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // Ignora erro ao cancelar reader encerrado
        }
        reader.releaseLock();
      }
    } catch (err) {
      if (stopped || err?.name === "AbortError") return;
    }

    if (!stopped) {
      reconnectTimer = setTimeout(() => {
        retryDelayMs = Math.min(retryDelayMs * 2, 10000);
        void connect();
      }, retryDelayMs);
    }
  }

  void connect();

  return () => {
    stopped = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }
    if (activeController) {
      activeController.abort();
    }
  };
}
