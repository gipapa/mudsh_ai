import type {CampaignSave} from "./campaign.ts";
import type {createWebGame, GameRequest, GameUpdate} from "./web-game.ts";

// unkernel runs one kernel per thread. Finish stopping a page session before starting its replacement.
let pageShutdown: Promise<unknown> | undefined;

export function connectWebGame(save: CampaignSave, receive: (update: GameUpdate) => void) {
  let worker: Worker | undefined;
  let page: ReturnType<typeof createWebGame> | undefined;
  let closed = false;
  const initial = {save};

  async function startOnPage() {
    try {
      const {createWebGame} = await import("./web-game.ts");
      await pageShutdown;
      if (closed) return;
      page = createWebGame(new URL("./unkernel/", import.meta.url), receive);
      await page.handle(initial);
    } catch (error) {
      if (!closed) receive({error:String(error)});
    }
  }

  try {
    const thread = new Worker(new URL("./worker.js", import.meta.url), {type:"module"});
    worker = thread;
    thread.onerror = () => {
      if (!closed && worker === thread) receive({error:"Unable to start the Linux worker."});
    };
    thread.onmessage = ({data}: MessageEvent<GameUpdate>) => {
      if (closed || worker !== thread) return;
      if ("unsupported" in data) {
        // Some browsers expose JSPI on the page but not inside a Worker.
        thread.terminate();
        worker = undefined;
        void startOnPage();
      } else receive(data);
    };
    thread.postMessage(initial);
  } catch {
    worker?.terminate();
    worker = undefined;
    void startOnPage();
  }

  return {
    send(request: GameRequest) {
      if (closed) return;
      if (page) void page.handle(request);
      else worker?.postMessage(request);
    },
    close() {
      if (closed) return;
      closed = true;
      worker?.terminate();
      if (page) pageShutdown = page.close();
    },
  };
}
