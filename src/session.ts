import type {KernelInstance} from "unkernel/web";
import {packTar} from "./campaign-artifacts.ts";
import {campaignRooms, lastOpenRoom, roomFiles, type CampaignSave} from "./campaign.ts";
import {Dungeon} from "./campaign-world.ts";
import {messages, sceneForSeed} from "./en.ts";
import {guestWorld} from "./web-shell.ts";
import {chestCode, Expedition, initialFiles, startPath} from "./world.ts";

async function openWorld(boot: () => Promise<KernelInstance>) {
  const vm = await boot();
  const {io, exec} = guestWorld(vm);
  const close = () => vm.stop();
  const unpack = async (directory: string, files: Record<string, string | Uint8Array>) => {
    const result = await exec([
      'set -e',
      'if [[ $1 == /expedition ]]; then exec tar -xf - -C "$1"; fi',
      'stage=$(mktemp -d /expedition/.room-XXXXXXXX)',
      'trap \'rm -rf -- "$stage"\' EXIT',
      'tar -xf - -C "$stage"',
      'mv -T -- "$stage" "$1"',
    ].join("\n"), [directory], packTar(files));
    if (result.exitCode !== 0) throw Error(result.stderr.trim() || "Unable to prepare the room.");
  };
  return {vm, io, exec, unpack, close};
}

export async function createDungeon(save: CampaignSave, boot: () => Promise<KernelInstance>) {
  const {vm, io, unpack, close} = await openWorld(boot);
  try {
    const prepare = (index: number) => unpack(game.path(index), roomFiles(save.seed, index));
    const game = new Dungeon({
      ...io,
      async list(path) {
        return (await io.list(path)).filter(entry => !entry.name.startsWith(".") &&
          (path !== startPath || !campaignRooms.slice(lastOpenRoom(game.save) + 1).some(room => room.id === entry.name)));
      },
    }, save, prepare);
    await vm.addCommand("mudsh", async ({cwd, args: [verb, ...args], stdout, stderr}) => {
      const result = await game.control(verb, args.join(" "), cwd);
      const writer = (result.code ? stderr : stdout).getWriter();
      await writer.write(result.text + "\n");
      return result.code;
    });
    for (let index = 0; index <= lastOpenRoom(save); index++) await prepare(index);
    return Object.assign(game, {close});
  } catch (error) {
    await close();
    throw error;
  }
}

export async function createSession(seed: number, boot: () => Promise<KernelInstance>) {
  const {vm, io, exec, unpack, close} = await openWorld(boot);
  try {
    const {chest, letter} = sceneForSeed(seed);
    const game = new Expedition({
      ...io,
      async read(path) {
        const contents = await io.read(path);
        if (letter && contents === letter) game.objectiveComplete = true;
        return contents;
      },
      async shell(script, cwd) {
        const result = await io.shell(script, cwd);
        if (letter && result.stdout.includes(letter)) game.objectiveComplete = true;
        return result;
      },
    }, seed);
    if (chest) {
      const path = startPath + "/" + chest.path;
      await vm.addCommand("unlock", async ({cwd, args, stderr}) => {
        let error: string;
        if (cwd !== path.slice(0, path.lastIndexOf("/"))) error = messages.noChest;
        else if (args.length !== 1 || !/^[0-9]{4}$/.test(args[0])) error = messages.unlockUsage;
        else if (args[0] !== chestCode(seed)) error = messages.wrongCode;
        else {
          const result = await exec('[[ -f $1 ]] && cat > "$1"', [path], chest.opened);
          if (result.exitCode === 0) {
            game.objectiveComplete = true;
            return chest.opened;
          }
          error = messages.noChest;
        }
        await stderr.getWriter().write(error + "\n");
        return 1;
      });
    }
    const files = Object.fromEntries(Object.entries(initialFiles(seed)).map(([path, text]) =>
      [path.slice(startPath.length + 1), text]));
    await unpack(startPath, files);
    return Object.assign(game, {close});
  } catch (error) {
    await close();
    throw error;
  }
}
