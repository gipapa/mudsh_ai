import {fileURLToPath} from "node:url";
import {createKernel} from "unkernel/node";
import {createDungeon, createSession} from "../src/session.ts";
import type {CampaignSave} from "../src/campaign.ts";

const distro = fileURLToPath(new URL("../dist/unkernel/mudsh.erofs", import.meta.url));
const boot = () => createKernel({distro, cpus: 1, memoryMiB: 128});

export const openDungeon = (save: CampaignSave) => createDungeon(save, boot);
export const openSession = (seed: number) => createSession(seed, boot);
