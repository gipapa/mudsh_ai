import {checkSupport, createKernel, openDistroDisk, type KernelInstance} from "unkernel/web";
import {version as unkernelVersion} from "unkernel/package.json";
import type {CampaignSave} from "./campaign.ts";
import {isHelpCommand} from "./object-text.ts";
import {createDungeon} from "./session.ts";
import {playTurn, type Progress, type SpriteConfig, type SpriteHistory} from "./sprite.ts";
import {defaultSpriteOptions} from "./sprite-options.ts";
import {route, type Room} from "./world.ts";

export type GameRequest = {save: CampaignSave} | {line: string; config?: SpriteConfig; resetHistory?: boolean};
export type UnsupportedRuntime = {
  unsupported: string[];
  unsupportedFeature: "wasm" | "bigint" | "jspi";
  sdkVersion: string;
};
export type GameUpdate =
  | UnsupportedRuntime
  | {error: string}
  | {boot: string}
  | {stage: Parameters<Progress>[0]; text?: string; speaker?: string}
  | {room: Room; output: string; ended: boolean; offline: boolean; failed: boolean;
      help: boolean; speaker?: string; endings: string[]; save: CampaignSave};

export function createWebGame(assets: URL, post: (update: GameUpdate) => void) {
  const lifetime = new AbortController();
  let kernel: Promise<KernelInstance> | undefined;
  let game: Awaited<ReturnType<typeof createDungeon>> | undefined;
  let history: SpriteHistory = [];
  const emit = (update: GameUpdate) => {
    if (!lifetime.signal.aborted) post(update);
  };

  async function handle(data: GameRequest) {
    if (lifetime.signal.aborted) return;
    let output = "";
    let offline = false;
    let failed = false;
    let help = false;
    let speaker: string | undefined;
    try {
      if ("save" in data) {
        const support = await checkSupport();
        if (!support.ok) {
          const unsupportedFeature = !support.wasm ? "wasm" : !support.bigint ? "bigint" : "jspi";
          emit({unsupported:support.problems,unsupportedFeature,sdkVersion:unkernelVersion});
          return;
        }
        lifetime.signal.throwIfAborted();
        emit({boot:"Downloading Linux…"});
        game = await createDungeon(data.save, async () => {
          const distro = await openDistroDisk(new URL("mudsh.erofs", assets).href, {prefetch:Infinity});
          lifetime.signal.throwIfAborted();
          const kernelUrl = new URL("unkernel.wasm.gz",assets);
          kernelUrl.searchParams.set("v",unkernelVersion);
          kernel = createKernel({
            kernel: kernelUrl,
            distro,
            cpus: 1,
            memoryMiB: 128,
            signal: lifetime.signal,
            onProgress: ({stage}) => emit({boot:stage === "download" ? "Downloading Linux…" : "Starting Linux…"}),
          });
          return kernel;
        });
      } else if (game) {
        if (data.resetHistory) history = [];
        const mode = route(data.line,!!data.config);
        const config = mode === "sprite" ? data.config : undefined;
        help = mode === "mud" && isHelpCommand(data.line);
        if (config) speaker = config.options?.name ?? defaultSpriteOptions.name;
        const progress: Progress = (stage,text) => emit({stage,text,speaker});
        const advanced = config?.options?.mode === "advanced";
        if (advanced) progress("thinking");
        const result = advanced
          ? await (await import("./sprite-agent.ts")).playAdvancedTurn(game,data.line,config,progress,history,lifetime.signal)
          : await playTurn(game,data.line,config,progress,history,lifetime.signal);
        output = result.output;
        offline = !!result.offline;
      }
    } catch (error) {
      failed = true;
      output = String(error);
    }
    if (lifetime.signal.aborted) return;
    if (!game) {
      emit({error:output || "Unable to open the dungeon."});
      return;
    }
    const endings = game.completions.splice(0);
    const status = {output,ended:game.ended,offline,failed,help,speaker,endings,save:game.save};
    try {
      emit({...status,room:await game.survey()});
    } catch {
      // A shell script may remove or move the directory it started in.
      game.move("/");
      try {
        emit({...status,output:output + "\nPrevious room unavailable; returned to /.",room:await game.survey()});
      } catch {
        emit({error:"The Linux session stopped responding."});
      }
    }
  }

  function close() {
    lifetime.abort();
    return kernel?.then(vm => vm.stop(), () => undefined);
  }
  return {handle,close};
}
