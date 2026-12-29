// Optional diagnostic samples only. Correctness checks never depend on elapsed time.
export function rangeTiming(input: HTMLInputElement, chat: HTMLElement) {
  if (import.meta.env.VITE_SCIENT_RANGE_BENCH !== "1") return;
  const samples: number[] = [];
  const edits: {
    keyToInput: number;
    requestToReply: number;
    replyToOwner: number;
    keyToOwner: number;
  }[] = [];
  let key = 0,
    typed = 0,
    request = 0,
    reply = 0,
    chatKey = 0,
    jump = 0,
    ready = 0;
  input.addEventListener("keydown", (e) => {
    key = e.timeStamp;
  });
  input.addEventListener("input", () => {
    typed = performance.now();
  });
  chat.addEventListener("keydown", (e) => {
    chatKey = e.timeStamp;
  });
  chat.addEventListener("input", () => {
    samples.push(performance.now() - chatKey);
  });
  return {
    jump() {
      jump = performance.now();
    },
    ready() {
      ready = performance.now();
    },
    request() {
      request = performance.now();
    },
    reply() {
      reply = performance.now();
    },
    published() {
      const now = performance.now();
      edits.push({
        keyToInput: typed - key,
        requestToReply: reply - request,
        replyToOwner: now - reply,
        keyToOwner: now - key,
      });
    },
    report() {
      console.info("Range worker (ms)", {
        jumpToReady: ready - jump,
        edits,
        idleChatKeyToInput: samples.slice(0, 10),
        busyChatKeyToInput: samples.slice(10),
      });
    },
  };
}
