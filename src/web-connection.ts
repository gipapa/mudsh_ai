import type {CampaignSave} from "./campaign.ts";
import type {createWebGame, GameRequest, GameUpdate} from "./web-game.ts";

// unkernel runs one kernel per thread. Finish stopping a page session before starting its replacement.
let pageShutdown: Promise<unknown> | undefined;

export function connectWebGame(save: CampaignSave, receive: (update: GameUpdate) => void) {
  let worker: Worker | undefined;
  let page: ReturnType<typeof createWebGame> | undefined;
  let closed = false;
  let workerProblems: string[] = [];
  const initial = {save};

  async function startOnPage() {
    try {
      const {createWebGame} = await import("./web-game.ts");
      await pageShutdown;
      if (closed) return;
      page = createWebGame(new URL("./unkernel/",import.meta.url),data=>{
        if ("unsupported" in data) {
          receive({...data,unsupported:[
            ...workerProblems.map(problem => "Worker: " + problem),
            ...data.unsupported.map(problem => "Page: " + problem),
          ]});
        } else receive(data);
      });
      await page.handle(initial);
    } catch (error) {
      if (!closed) receive({error:String(error)});
    }
  }

  try {
    const moduleUrl = new URL(import.meta.url);
    const workerUrl = new URL("./worker.js",moduleUrl);
    workerUrl.search = moduleUrl.search;
    const thread = new Worker(workerUrl,{type:"module"});
    worker = thread;
    let responded = false;
    function moveToPage(problems: string[]) {
      workerProblems = problems;
      thread.terminate();
      worker = undefined;
      void startOnPage();
    }
    thread.onerror = event => {
      if (closed || worker !== thread) return;
      if (responded) receive({error:"The Linux worker stopped responding."});
      else moveToPage([event.message || "Unable to load the module Worker."]);
    };
    thread.onmessage = ({data}: MessageEvent<GameUpdate>) => {
      if (closed || worker !== thread) return;
      if ("unsupported" in data) {
        // Some browsers expose JSPI on the page but not inside a Worker.
        moveToPage(data.unsupported);
      } else {
        responded = true;
        receive(data);
      }
    };
    thread.postMessage(initial);
  } catch {
    workerProblems = ["Unable to create a module Worker."];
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
