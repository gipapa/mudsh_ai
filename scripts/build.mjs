import { build } from "esbuild";
import { createHash } from "node:crypto";
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// node-pty 1.1.0 ships the macOS prebuilt spawn helper without its execute bit.
if (process.platform === "darwin") {
  const helper = new URL(`prebuilds/darwin-${process.arch}/spawn-helper`,import.meta.resolve("node-pty/package.json"));
  await chmod(fileURLToPath(helper),0o755).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
}

await rm("dist/chunks", {recursive: true, force: true});
await rm("dist/session.js", {force: true});
await rm("dist/licenses", {recursive: true, force: true});
await mkdir("dist/licenses", {recursive: true});
await mkdir("dist/unkernel", {recursive: true});
await build({entryPoints: ["src/app.ts","src/worker.ts"], outdir:"dist", bundle:true,
  format:"esm", splitting:true, platform:"browser", target:"es2022", minify:true, legalComments:"eof",
  chunkNames:"chunks/[name]-[hash]", alias:{"node:zlib":resolve("src/zlib.ts")}});
await build({entryPoints:["src/native.ts"], outfile:"dist-native/game.mjs", bundle:true, platform:"node",
  target:"node24", format:"esm", legalComments:"eof"});
await build({entryPoints:["src/native-console.ts"], outfile:"dist-native/console.mjs", bundle:true, platform:"node",
  packages:"external", target:"node24", format:"esm", legalComments:"eof"});
for (const file of ["Dockerfile","shell.bash","play.bash","bridge.bash","terminal.bash"]) await copyFile("native/" + file, "dist-native/" + file);
await writeFile("dist-native/node-path",process.execPath + "\n");
for (const file of ["style.css","LICENSE","isolation-worker.js"]) await copyFile(file, "dist/" + file);
const revision = createHash("sha256").update(await readFile("dist/app.js")).update(await readFile("dist/worker.js"))
  .digest("hex").slice(0,12);
const index = (await readFile("index.html","utf8")).replace('src="./app.js"','src="./app.js?v=' + revision + '"');
await writeFile("dist/index.html",index);
const kernel = await readFile(new URL(import.meta.resolve("unkernel/unkernel.wasm")));
await writeFile("dist/unkernel/unkernel.wasm.gz", gzipSync(kernel,{level:9}));
for (const file of ["LICENSE","LICENSE-MIT","THIRD-PARTY.md"]) {
  await copyFile("node_modules/unkernel/" + file, "dist/licenses/unkernel-" + file);
}
await copyFile("licenses/pi.txt","dist/licenses/pi.txt");
await copyFile("node_modules/fflate/LICENSE","dist/licenses/fflate.txt");
await copyFile("node_modules/fflate/LICENSE","dist-native/fflate-LICENSE");
for (const [name, file] of [
  ["openai","LICENSE"], ["typebox","license"], ["ignore","LICENSE-MIT"],
  ["partial-json","LICENSE"],
]) {
  await copyFile(`node_modules/${name}/${file}`,`dist/licenses/${name}.txt`);
}
await copyFile("THIRD_PARTY.md","dist/licenses/credits.txt");
await writeFile("dist/.nojekyll","");
