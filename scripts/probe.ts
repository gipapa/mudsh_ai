// Local verification entry point for the same built runtime shipped to Pages.
import {openDungeon} from "./node-session.ts";
import {messages} from "../src/en.ts";
const world = await openDungeon({seed:Number(process.env.MUD_SEED || 0),completed:0});
try {
  for (const line of process.argv.slice(2)) {
    console.log("> " + line);
    console.log(await world.run(line));
    for (const ending of world.completions.splice(0)) console.log(messages.objectiveComplete + "\n\n" + ending);
  }
} finally {
  await world.close();
}
