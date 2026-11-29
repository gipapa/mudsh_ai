import { createDungeon } from "./session.ts";
import { playTurn, type Progress, type SpriteHistory } from "./sprite.ts";
import { route } from "./world.ts";
import { isHelpCommand } from "./object-text.ts";
import { defaultSpriteOptions } from "./sprite-options.ts";
import { checkSupport, createKernel, openDistroDisk } from "unkernel/web";
let game: Awaited<ReturnType<typeof createDungeon>>;
let history: SpriteHistory = [];
self.onmessage = async ({data}) => {
  let output = "";
  let offline = false;
  let failed = false;
  let help = false;
  let speaker: string | undefined;
  try {
    if ("save" in data) {
      const support = await checkSupport();
      if (!support.ok) throw Error("This browser cannot start Linux. " + support.problems.join(" "));
      const assets = new URL("./unkernel/", self.location.href);
      self.postMessage({boot: "Downloading Linux…"});
      game = await createDungeon(data.save, async () => {
        const distro = await openDistroDisk(new URL("mudsh.erofs", assets).href, {prefetch: Infinity});
        return createKernel({
          kernel: new URL("unkernel.wasm.gz", assets),
          distro,
          cpus: 1,
          memoryMiB: 128,
          onProgress: ({stage}) => self.postMessage({
            boot: stage === "download" ? "Downloading Linux…" : "Starting Linux…",
          }),
        });
      });
    }
    else {
      if (data.resetHistory) history = [];
      const mode = route(data.line,!!data.config);
      const spriteTurn = mode === "sprite";
      help = mode === "mud" && isHelpCommand(data.line);
      if (spriteTurn) speaker = data.config.options?.name ?? defaultSpriteOptions.name;
      const progress: Progress = (stage,text)=>self.postMessage({stage,text,speaker});
      const advanced = spriteTurn && data.config.options?.mode === "advanced";
      if (advanced) progress("thinking");
      const result = advanced
        ? await (await import("./sprite-agent.ts")).playAdvancedTurn(game,data.line,data.config,progress,history)
        : await playTurn(game,data.line,data.config,progress,history);
      output = result.output;
      offline = !!result.offline;
    }
  } catch (error) { failed = true; output = String(error); }
  if (!game) {
    self.postMessage({error: output || "Unable to open the dungeon."});
    return;
  }
  const endings = game.completions.splice(0);
  const status = {output,ended:game.ended,offline,failed,help,speaker,endings,save:game.save};
  try {
    const room = await game.survey();
    self.postMessage({...status,room});
  } catch {
    // A shell script may remove or move the directory it started in.
    game.move("/");
    try {
      self.postMessage({...status,output:output + "\nPrevious room unavailable; returned to /.",room:await game.survey()});
    } catch {
      self.postMessage({error: "The Linux session stopped responding."});
    }
  }
};
