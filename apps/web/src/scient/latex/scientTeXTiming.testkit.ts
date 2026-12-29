// Optional diagnostic samples only. Correctness checks never depend on elapsed time.
export function rangeTiming(input: HTMLInputElement, chat: HTMLElement) {
  if (import.meta.env.VITE_SCIENT_RANGE_BENCH !== "1") return;
  const samples: number[] = [];
  const frames: Promise<number>[] = [];
  const workerReady: boolean[] = [];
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
    const start = key;
    // A rendering opportunity, not a compositor presentation timestamp.
    frames.push(
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(performance.now() - start)),
        ),
      ),
    );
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
    request(ready: boolean) {
      workerReady.push(ready);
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
    async report(count: number) {
      console.info("Range worker (ms)", {
        count,
        workerReady,
        keyToSecondFrame: await Promise.all(frames),
        jumpToReady: ready - jump,
        edits,
        idleChatKeyToInput: samples.slice(0, 10),
        busyChatKeyToInput: samples.slice(10),
      });
    },
  };
}
