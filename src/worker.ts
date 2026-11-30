import {createWebGame, type GameRequest} from "./web-game.ts";

const game = createWebGame(new URL("./unkernel/", import.meta.url), update => self.postMessage(update));
self.onmessage = ({data}: MessageEvent<GameRequest>) => { void game.handle(data); };
