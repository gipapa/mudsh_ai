import type {KernelInstance, Subprocess} from "unkernel/web";
import {startPath, type WorldIO} from "./world.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const guest = {user: "user", cwd: "/"};
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const fromBase64 = (value: string) => decoder.decode(Uint8Array.from(atob(value), byte => byte.charCodeAt(0)));
const outputLimit = 65536;
const commandTimeout = 8000;
const guestTimeout = 10000;

function resolve(cwd: string, path: string) {
  const parts: string[] = [];
  for (const segment of (path.startsWith("/") ? path : cwd + "/" + path).split("/")) {
    if (segment === "..") parts.pop();
    else if (segment && segment !== ".") parts.push(segment);
  }
  return "/" + parts.join("/");
}

async function openShell(vm: KernelInstance, cwd: string) {
  const token = crypto.randomUUID();
  const process = await vm.spawn("/bin/bash", ["-c",
    'ulimit -f 16384; ulimit -u 96; exec /bin/bash /opt/mudsh/bridge.bash web "$1" /dev/null',
    "mudsh", token], {...guest, cwd, pty: false, env: {HOME: startPath, LC_ALL: "C"}, timeout: guestTimeout});
  const stdin = process.stdin.getWriter();
  const stdout = process.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let errors = "";
  void process.stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream<string>({
    write(text) { errors = (errors + text).slice(-8192); },
  })).catch(() => undefined);
  let buffer = "";

  async function readField() {
    for (;;) {
      const end = buffer.indexOf("\0");
      if (end >= 0) {
        const field = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        return field;
      }
      if (buffer.length > 512 * 1024) throw Error("Invalid Bash reply size.");
      const {done, value} = await stdout.read();
      if (done) throw Error(errors.trim() || "Bash closed the command pipe.");
      buffer += value;
    }
  }

  async function request(mode: "capture" | "inspect", script: string) {
    await stdin.write(encoder.encode(mode + "\0" + script + "\0"));
    if (await readField() !== "" || await readField() !== token) throw Error("Invalid Bash reply.");
    const exitCode = Number(await readField());
    const cwd = await readField();
    const stdout = fromBase64(await readField());
    const stderr = fromBase64(await readField());
    return {exitCode, cwd, stdout, stderr};
  }
  return {process, cwd, request};
}

export function guestWorld(vm: KernelInstance) {
  let shell: Awaited<ReturnType<typeof openShell>> | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  function discard(process?: Subprocess) {
    if (!process) return;
    process.kill("KILL");
    void process.close().catch(() => undefined);
  }

  async function run(script: string, cwd: string) {
    if (script.includes("\0") || cwd.includes("\0") || encoder.encode(script).length > 8192) {
      return {cwd, exitCode: 2, stdout: "", stderr: "Invalid or oversized Bash command.\n"};
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      shell ??= await openShell(vm, cwd);
      const active = shell;
      const execute = async () => {
        if (active.cwd !== cwd) {
          const moved = await active.request("inspect", "builtin cd -- " + quote(cwd));
          active.cwd = moved.cwd;
          if (moved.exitCode !== 0) return moved;
        }
        const result = await active.request("capture", script);
        active.cwd = result.cwd;
        const truncate = (text: string) => text.length > outputLimit
          ? text.slice(0, outputLimit) + "\n[Shell output truncated]\n" : text;
        return {...result, stdout: truncate(result.stdout), stderr: truncate(result.stderr)};
      };
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Bash command timed out.")), commandTimeout);
      });
      return await Promise.race([execute(), deadline]);
    } catch (error) {
      discard(shell?.process);
      shell = undefined;
      return {cwd, exitCode: 1, stdout: "", stderr: (error instanceof Error ? error.message : String(error)) + "\n"};
    } finally {
      clearTimeout(timer);
    }
  }

  async function exec(script: string, args: string[], input?: string | Uint8Array) {
    return vm.exec("/bin/bash", ["-c", script, "mudsh", ...args], {
      ...guest, input, signal: AbortSignal.timeout(guestTimeout), maxBuffer: 256 * 1024,
      env: {LC_ALL: "C"},
    });
  }
  const io: WorldIO = {
    resolve,
    shell(script, cwd) {
      const next = pending.then(() => run(script, cwd));
      pending = next.catch(() => undefined);
      return next;
    },
    async list(path) {
      const result = await exec([
        '[[ -d $1 && -r $1 && -x $1 ]] || exit 1',
        'shopt -s nullglob dotglob',
        'for item in "$1"/*; do',
        '  type=f; [[ ! -d $item ]] || type=d',
        '  printf "%s\\0%s\\0" "$type" "${item##*/}"',
        'done',
      ].join("\n"), [path]);
      if (result.exitCode !== 0) throw Error("Unable to list " + path);
      const fields = result.stdout.split("\0");
      const entries = [];
      for (let i = 0; i + 1 < fields.length; i += 2) entries.push({name: fields[i + 1], directory: fields[i] === "d"});
      return entries;
    },
    async read(path) {
      const result = await exec([
        '[[ -f $1 ]] || exit 1',
        'size=$(stat -Lc %s -- "$1") || exit 1',
        '(( size <= 65536 )) || exit 2',
        'head -c 65537 -- "$1"',
      ].join("\n"), [path]);
      if (result.exitCode === 2 || result.stdout.length > 65536) return "Use a shell tool such as head or grep to inspect this large object.";
      if (result.exitCode !== 0) throw Error("Unable to read " + path);
      return result.stdout.includes("\0") ? "Use a shell tool such as file, strings or exiftool to inspect this object." : result.stdout;
    },
  };
  return {io, exec};
}
