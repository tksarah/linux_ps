import { DEFAULT_SCENARIO_ID, SCENARIOS } from "./scenarios.js";

const STATE_LEGEND = {
  R: "実行中または実行待ち",
  S: "スリープ状態",
  D: "割り込み不可能なスリープ状態",
  T: "停止中",
  Z: "ゾンビ"
};

const SIGNALS = {
  HUP: { name: "SIGHUP", number: 1 },
  SIGHUP: { name: "SIGHUP", number: 1 },
  "1": { name: "SIGHUP", number: 1 },
  INT: { name: "SIGINT", number: 2 },
  SIGINT: { name: "SIGINT", number: 2 },
  "2": { name: "SIGINT", number: 2 },
  KILL: { name: "SIGKILL", number: 9 },
  SIGKILL: { name: "SIGKILL", number: 9 },
  "9": { name: "SIGKILL", number: 9 },
  TERM: { name: "SIGTERM", number: 15 },
  SIGTERM: { name: "SIGTERM", number: 15 },
  "15": { name: "SIGTERM", number: 15 },
  CONT: { name: "SIGCONT", number: 18 },
  SIGCONT: { name: "SIGCONT", number: 18 },
  "18": { name: "SIGCONT", number: 18 },
  STOP: { name: "SIGSTOP", number: 19 },
  SIGSTOP: { name: "SIGSTOP", number: 19 },
  "19": { name: "SIGSTOP", number: 19 }
};

function clonePlain(value) {
  return JSON.parse(JSON.stringify(value));
}

function uniquePush(list, value) {
  if (!list.includes(value)) {
    list.push(value);
  }
}

function pad(value, width, align = "right") {
  const text = String(value);
  if (text.length >= width) {
    return text;
  }
  const fill = " ".repeat(width - text.length);
  return align === "left" ? `${text}${fill}` : `${fill}${text}`;
}

function firstState(stat) {
  return String(stat || "?").charAt(0);
}

function computePriority(process) {
  return 80 + Number(process.nice || 0);
}

function isVisibleProcess(process) {
  return process.stat !== "X";
}

function isRunningProcess(process) {
  return isVisibleProcess(process) && firstState(process.stat) !== "Z";
}

function sameTtyProcess(process, state) {
  return process.tty === state.config.tty && isVisibleProcess(process);
}

function visibleProcesses(state) {
  return state.processes.filter(isVisibleProcess).sort((a, b) => a.pid - b.pid);
}

function findScenario(id) {
  return SCENARIOS.find((scenario) => scenario.id === id) || SCENARIOS[0];
}

function findProcess(state, pid) {
  return state.processes.find((process) => process.pid === Number(pid) && isVisibleProcess(process));
}

function findJob(state, id) {
  return state.jobs.find((job) => job.id === Number(id));
}

function tokenize(input) {
  const tokens = [];
  let current = "";
  let quote = null;

  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (char === "'" || char === "\"") {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (current) {
    tokens.push(current);
  }

  return tokens;
}

function stripBackground(tokens) {
  if (tokens[tokens.length - 1] === "&") {
    return { tokens: tokens.slice(0, -1), background: true };
  }

  const last = tokens[tokens.length - 1] || "";
  if (last.endsWith("&") && last.length > 1) {
    return {
      tokens: [...tokens.slice(0, -1), last.slice(0, -1)],
      background: true
    };
  }

  return { tokens, background: false };
}

function normalizeCommand(input) {
  return input.trim().replace(/\s+/g, " ");
}

function createProcess(state, options) {
  const process = {
    pid: state.runtime.nextPid++,
    ppid: state.runtime.shellPid,
    user: state.config.user,
    tty: state.config.tty,
    stat: options.stat || "S",
    start: state.runtime.clock,
    time: "0:00",
    command: options.command,
    cpu: options.cpu ?? 0.0,
    mem: options.mem ?? 0.0,
    vsz: options.vsz ?? 3060,
    rss: options.rss ?? 1664,
    nice: options.nice ?? 0,
    termResistant: options.termResistant || false
  };
  state.processes.push(process);
  return process;
}

function createJob(state, process, mode) {
  const job = {
    id: state.runtime.nextJobId++,
    pid: process.pid,
    command: process.command,
    state: "Running",
    mode
  };
  state.jobs.push(job);
  if (mode === "foreground") {
    state.foregroundJob = job.id;
  }
  return job;
}

function setProcessTerminated(state, process, reason) {
  process.stat = "X";
  process.cpu = 0;
  process.mem = 0;
  const job = state.jobs.find((entry) => entry.pid === process.pid);
  if (job) {
    job.state = reason || "Terminated";
    job.mode = "background";
  }
  if (state.foregroundJob === job?.id) {
    state.foregroundJob = null;
  }
}

function updateJobProcessState(state, job, signalName) {
  const process = findProcess(state, job.pid);
  if (!process) {
    return;
  }

  if (signalName === "SIGSTOP") {
    process.stat = "T";
    job.state = "Stopped";
    job.mode = "background";
    state.foregroundJob = null;
  }

  if (signalName === "SIGCONT") {
    process.stat = process.command.startsWith("gzip") ? "R" : "S";
    job.state = "Running";
  }
}

function normalizeSignal(raw) {
  if (!raw) {
    return SIGNALS.TERM;
  }
  const key = raw.replace(/^-+/, "").toUpperCase();
  return SIGNALS[key] || SIGNALS[`SIG${key}`] || null;
}

function formatPsBasic(state) {
  const rows = sameTtyRows(state);
  const pid = state.runtime.nextPid;
  const psRow = { pid, tty: state.config.tty, time: "0:00", command: "ps" };
  return [
    `${pad("PID", 6)} ${pad("TTY", 7, "left")} ${pad("TIME", 8)} CMD`,
    ...[...rows, psRow].map((process) =>
      `${pad(process.pid, 6)} ${pad(process.tty, 7, "left")} ${pad(process.time, 8)} ${process.command}`
    )
  ].join("\n");
}

function sameTtyRows(state) {
  return visibleProcesses(state)
    .filter((process) => sameTtyProcess(process, state))
    .filter((process) => firstState(process.stat) !== "Z" || process.zombie);
}

function formatPsAux(state) {
  const header = "USER       PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND";
  const rows = visibleProcesses(state).map((process) => [
    pad(process.user, 8, "left"),
    pad(process.pid, 5),
    pad(process.cpu.toFixed(1), 4),
    pad(process.mem.toFixed(1), 4),
    pad(process.vsz, 6),
    pad(process.rss, 5),
    pad(process.tty, 8, "left"),
    pad(process.stat, 4, "left"),
    pad(process.start, 5, "left"),
    pad(process.time, 6),
    process.command
  ].join(" "));
  return [header, ...rows].join("\n");
}

function formatPsLong(state) {
  const header = "F S   UID   PID  PPID  C PRI  NI ADDR SZ WCHAN  TTY          TIME CMD";
  const rows = sameTtyRows(state)
    .filter((process) => firstState(process.stat) !== "Z")
    .map((process) => {
      const uid = process.user === "root" ? 0 : 1000;
      return [
        pad("0", 1),
        firstState(process.stat),
        pad(uid, 5),
        pad(process.pid, 5),
        pad(process.ppid, 5),
        pad(Math.round(process.cpu / 10), 2),
        pad(computePriority(process), 3),
        pad(process.nice, 3),
        "-",
        pad(Math.round(process.vsz / 4), 5),
        "-",
        pad(process.tty, 8, "left"),
        pad(process.time, 8),
        process.command
      ].join(" ");
    });
  return [header, ...rows].join("\n");
}

function formatTop(state) {
  const processes = visibleProcesses(state);
  const tasks = {
    total: processes.length,
    running: processes.filter((process) => firstState(process.stat) === "R").length,
    sleeping: processes.filter((process) => firstState(process.stat) === "S").length,
    stopped: processes.filter((process) => firstState(process.stat) === "T").length,
    zombie: processes.filter((process) => firstState(process.stat) === "Z").length
  };
  const cpuTotal = processes.reduce((sum, process) => sum + process.cpu, 0);
  const rows = processes
    .slice()
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 8)
    .map((process) => [
      pad(process.pid, 5),
      pad(process.user, 8, "left"),
      pad(computePriority(process), 2),
      pad(process.nice, 3),
      pad(process.vsz, 7),
      pad(process.rss, 6),
      pad(process.stat, 2, "left"),
      pad(process.cpu.toFixed(1), 5),
      pad(process.mem.toFixed(1), 5),
      pad(process.time, 7),
      process.command
    ].join(" "));

  return [
    `top - ${state.runtime.clock}:00 up  1:02,  1 user,  load average: ${state.runtime.loadAverage.map((value) => value.toFixed(2)).join(", ")}`,
    `Tasks: ${tasks.total} total, ${tasks.running} running, ${tasks.sleeping} sleeping, ${tasks.stopped} stopped, ${tasks.zombie} zombie`,
    `%Cpu(s): ${Math.min(cpuTotal, 99.9).toFixed(1)} us, ${(100 - Math.min(cpuTotal, 99.9)).toFixed(1)} id`,
    "  PID USER      PR  NI     VIRT    RES S  %CPU  %MEM    TIME+ COMMAND",
    ...rows
  ].join("\n");
}

function formatJobs(state) {
  uniquePush(state.observations, "jobs:list");
  const rows = state.jobs.filter((job) => job.state !== "Removed");
  if (!rows.length) {
    return "現在のジョブはありません。";
  }

  return rows.map((job) => {
    const marker = state.foregroundJob === job.id ? "+" : " ";
    const suffix = job.state === "Running" && job.mode === "background" ? " &" : "";
    return `[${job.id}]${marker} ${pad(job.state, 10, "left")} ${job.command}${suffix}`;
  }).join("\n");
}

function formatProcessStatus(state, pid) {
  const process = findProcess(state, pid);
  if (!process) {
    return `cat: /proc/${pid}/status: そのようなプロセスはありません`;
  }
  uniquePush(state.observations, `cat:/proc/${pid}/status`);
  const stateKey = firstState(process.stat);
  return [
    `Name:\t${process.command.split(" ")[0]}`,
    `State:\t${stateKey} (${STATE_LEGEND[stateKey] || "不明"})`,
    `Pid:\t${process.pid}`,
    `PPid:\t${process.ppid}`,
    `Uid:\t${process.user === "root" ? 0 : 1000}`,
    `VmRSS:\t${process.rss} kB`,
    `Nice:\t${process.nice}`,
    process.zombie ? "Note:\t終了済みですが、親プロセスが終了通知を回収していません。" : "Note:\t実行中または待機中の通常プロセスです。"
  ].join("\n");
}

function formatProcessTree(state) {
  uniquePush(state.observations, "cat:/proc/process-tree");
  const byParent = new Map();
  visibleProcesses(state).forEach((process) => {
    const list = byParent.get(process.ppid) || [];
    list.push(process);
    byParent.set(process.ppid, list);
  });

  function walk(parentPid, depth) {
    return (byParent.get(parentPid) || [])
      .sort((a, b) => a.pid - b.pid)
      .flatMap((process) => [
        `${"  ".repeat(depth)}${process.pid} ${process.command} [${process.stat}]`,
        ...walk(process.pid, depth + 1)
      ]);
  }

  return walk(0, 0).join("\n");
}

function formatSignalTable(state) {
  uniquePush(state.observations, "cat:/proc/signals");
  return state.config.signals
    .map((signal) => `${pad(signal.name, 8, "left")} ${pad(signal.number, 2)} ${signal.meaning}`)
    .join("\n");
}

function readVirtualFile(state, path) {
  if (/^\/proc\/\d+\/status$/.test(path)) {
    return formatProcessStatus(state, Number(path.split("/")[2]));
  }

  if (path === "/proc/loadavg") {
    uniquePush(state.observations, "cat:/proc/loadavg");
    const runnable = visibleProcesses(state).filter((process) => firstState(process.stat) === "R").length;
    return `${state.runtime.loadAverage.map((value) => value.toFixed(2)).join(" ")} ${runnable}/${visibleProcesses(state).length} ${state.runtime.nextPid}`;
  }

  if (path === "/proc/process-tree") {
    return formatProcessTree(state);
  }

  if (path === "/proc/signals") {
    return formatSignalTable(state);
  }

  if (path === "/proc/jobs") {
    return formatJobs(state);
  }

  if (path === "/etc/process-lab-notes") {
    uniquePush(state.observations, "cat:/etc/process-lab-notes");
    return [
      "プロセス: Linux カーネルが管理する実行中のプログラム。",
      "ジョブ: シェルが扱う作業単位。内部には PID を持つプロセスがいる。",
      "nice 値: -20 が最も優先、0 が標準、19 が最も後回し。",
      "kill: プロセスへシグナルを送るコマンド。常に即終了を意味するわけではない。"
    ].join("\n");
  }

  return `cat: ${path}: そのような仮想ファイルはありません`;
}

function runPs(state, tokens) {
  const args = tokens.slice(1);
  if (!args.length) {
    uniquePush(state.observations, "ps:basic");
    return formatPsBasic(state);
  }

  if (args.length === 1 && args[0] === "aux") {
    uniquePush(state.observations, "ps:aux");
    return formatPsAux(state);
  }

  if (args.length === 1 && args[0] === "-l") {
    uniquePush(state.observations, "ps:long");
    return formatPsLong(state);
  }

  return `ps: 対応していないオプションです: ${args.join(" ")}\n使える例: ps, ps aux, ps -l`;
}

function runTop(state) {
  uniquePush(state.observations, "top:snapshot");
  return formatTop(state);
}

function runSleep(state, tokens, background) {
  const seconds = Number(tokens[1] || 60);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "sleep: 時間は正の数で指定してください";
  }
  const process = createProcess(state, {
    command: `sleep ${seconds}`,
    stat: "S",
    cpu: 0.0,
    mem: 0.0,
    vsz: 3060,
    rss: 1664
  });
  const job = createJob(state, process, background ? "background" : "foreground");
  uniquePush(state.successes, background ? "job:background-created" : "job:foreground-created");

  if (background) {
    return `[${job.id}] ${process.pid}`;
  }

  return `sleep ${seconds} をフォアグラウンドで実行中です。ctrl+z または ctrl+c を試してください。`;
}

function runGzip(state, tokens, background, nice = 0) {
  const target = tokens[1] || "largefile.txt";
  const process = createProcess(state, {
    command: `gzip ${target}`,
    stat: "R",
    cpu: nice > 0 ? 29.5 : 82.4,
    mem: 0.7,
    vsz: 88244,
    rss: 28400,
    nice
  });
  const job = createJob(state, process, background ? "background" : "foreground");
  if (nice !== 0) {
    uniquePush(state.successes, `nice:gzip:${nice}`);
  }

  if (background) {
    return `[${job.id}] ${process.pid}\nNI=${nice} で gzip ${target} を起動しました。`;
  }

  return `gzip ${target} をフォアグラウンドで実行中です。ctrl+z または ctrl+c を試してください。`;
}

function runNice(state, tokens, background, isSudo = false) {
  let index = 1;
  let niceValue = 10;
  if (tokens[index] === "-n") {
    niceValue = Number(tokens[index + 1]);
    index += 2;
  } else if (/^-?\d+$/.test(tokens[index] || "")) {
    niceValue = Number(tokens[index]);
    index += 1;
  }

  if (!Number.isInteger(niceValue) || niceValue < -20 || niceValue > 19) {
    return "nice: nice値は -20 から 19 の整数で指定してください";
  }

  if (niceValue < 0 && !isSudo) {
    uniquePush(state.failures, "nice:permission");
    return "nice: 優先度を上げる負の nice 値には sudo が必要です";
  }

  const commandTokens = tokens.slice(index);
  if (!commandTokens.length) {
    return "nice: 実行するコマンドを指定してください";
  }

  if (commandTokens[0] === "gzip") {
    return runGzip(state, commandTokens, background, niceValue);
  }

  return `nice: このラボでは ${commandTokens[0]} の起動は未対応です`;
}

function parseRenice(tokens) {
  let niceValue = null;
  let pid = null;

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === "-n") {
      niceValue = Number(tokens[index + 1]);
      index += 1;
      continue;
    }
    if (token === "-p") {
      pid = Number(tokens[index + 1]);
      index += 1;
      continue;
    }
    if (niceValue === null && /^-?\d+$/.test(token)) {
      niceValue = Number(token);
    }
  }

  return { niceValue, pid };
}

function runRenice(state, tokens, isSudo = false) {
  const { niceValue, pid } = parseRenice(tokens);
  if (!Number.isInteger(niceValue) || niceValue < -20 || niceValue > 19 || !Number.isInteger(pid)) {
    return "renice: 使い方: renice -n <nice値> -p <PID>";
  }

  const process = findProcess(state, pid);
  if (!process) {
    uniquePush(state.failures, `renice:not-found:${pid}`);
    return `renice: ${pid}: そのようなプロセスはありません`;
  }

  if (firstState(process.stat) === "Z") {
    uniquePush(state.failures, `renice:zombie:${pid}`);
    return `renice: ${pid}: ゾンビプロセスの優先度は変更できません`;
  }

  if (niceValue < process.nice && !isSudo) {
    uniquePush(state.failures, `renice:permission:${pid}`);
    return `renice: ${pid}: 優先度を上げるには sudo が必要です`;
  }

  const oldNice = process.nice;
  process.nice = niceValue;
  process.cpu = niceValue > oldNice ? Math.max(0.1, process.cpu * 0.45) : Math.min(95.0, process.cpu * 1.2);
  uniquePush(state.successes, `renice:${pid}:${niceValue}`);
  return `${pid} (process ID) old priority ${oldNice}, new priority ${niceValue}`;
}

function runFg(state, tokens) {
  const id = parseJobId(tokens[1]);
  const job = findJob(state, id);
  if (!job || job.state === "Terminated") {
    uniquePush(state.failures, `fg:not-found:${tokens[1] || ""}`);
    return `fg: ${tokens[1] || ""}: そのようなジョブはありません`;
  }

  const process = findProcess(state, job.pid);
  if (!process) {
    job.state = "Terminated";
    return `fg: %${id}: プロセスはすでに終了しています`;
  }

  job.mode = "foreground";
  job.state = "Running";
  process.stat = process.command.startsWith("gzip") ? "R" : "S";
  state.foregroundJob = job.id;
  uniquePush(state.successes, `fg:%${id}`);
  return `${job.command}\nフォアグラウンドに戻しました。ctrl+z または ctrl+c を試せます。`;
}

function runBg(state, tokens) {
  const id = parseJobId(tokens[1]);
  const job = findJob(state, id);
  if (!job || job.state === "Terminated") {
    uniquePush(state.failures, `bg:not-found:${tokens[1] || ""}`);
    return `bg: ${tokens[1] || ""}: そのようなジョブはありません`;
  }
  if (job.state !== "Stopped") {
    return `bg: %${id}: ジョブは停止中ではありません`;
  }

  updateJobProcessState(state, job, "SIGCONT");
  job.mode = "background";
  uniquePush(state.successes, "signal:SIGCONT");
  recordSignal(state, "SIGCONT", job.pid, "bg");
  return `[${job.id}]+ ${job.command} &`;
}

function parseJobId(raw) {
  if (!raw) {
    return 1;
  }
  return Number(String(raw).replace(/^%/, ""));
}

function resolveTarget(state, rawTarget) {
  if (!rawTarget) {
    return { error: "kill: 対象 PID または %ジョブ番号を指定してください" };
  }

  if (String(rawTarget).startsWith("%")) {
    const job = findJob(state, parseJobId(rawTarget));
    if (!job || job.state === "Terminated") {
      return { error: `kill: ${rawTarget}: そのようなジョブはありません` };
    }
    const process = findProcess(state, job.pid);
    if (!process) {
      job.state = "Terminated";
      return { error: `kill: ${rawTarget}: プロセスはすでに終了しています` };
    }
    return { process, job };
  }

  const pid = Number(rawTarget);
  if (!Number.isInteger(pid)) {
    return { error: `kill: ${rawTarget}: PID または %ジョブ番号を指定してください` };
  }

  const process = findProcess(state, pid);
  if (!process) {
    return { error: `kill: (${pid}) - そのようなプロセスはありません` };
  }
  return { process, job: state.jobs.find((entry) => entry.pid === pid) || null };
}

function recordSignal(state, signalName, pid, source) {
  state.signalHistory.push({
    signal: signalName,
    pid,
    source,
    at: state.runtime.clock
  });
}

function applySignal(state, process, signal, source, job = null) {
  recordSignal(state, signal.name, process.pid, source);

  if (firstState(process.stat) === "Z") {
    uniquePush(state.failures, `kill:zombie:${process.pid}`);
    return `${signal.name} を ${process.pid} に送りましたが、このプロセスはゾンビです。親プロセスの回収待ちなので kill では消えません。`;
  }

  if (signal.name === "SIGTERM" && process.termResistant) {
    uniquePush(state.failures, `signal:SIGTERM:ignored:${process.pid}`);
    return `${process.pid} (${process.command}) は SIGTERM を受け取りましたが、終了を拒否しました。必要なら kill -9 ${process.pid} を試します。`;
  }

  if (signal.name === "SIGSTOP") {
    process.stat = "T";
    if (job) {
      job.state = "Stopped";
      job.mode = "background";
      if (state.foregroundJob === job.id) {
        state.foregroundJob = null;
      }
    }
    uniquePush(state.successes, "signal:SIGSTOP");
    return `${process.pid} を SIGSTOP で一時停止しました。`;
  }

  if (signal.name === "SIGCONT") {
    process.stat = process.command.startsWith("gzip") ? "R" : "S";
    if (job) {
      job.state = "Running";
    }
    uniquePush(state.successes, "signal:SIGCONT");
    return `${process.pid} を SIGCONT で再開しました。`;
  }

  if (signal.name === "SIGINT" || signal.name === "SIGTERM" || signal.name === "SIGKILL" || signal.name === "SIGHUP") {
    setProcessTerminated(state, process, signal.name === "SIGINT" ? "Interrupt" : "Terminated");
    uniquePush(state.successes, `signal:${signal.name}`);
    return `${process.pid} (${process.command}) に ${signal.name} を送り、プロセスを終了しました。`;
  }

  return `${signal.name} はこのラボでは効果が定義されていません。`;
}

function runKill(state, tokens) {
  let signal = SIGNALS.TERM;
  let targetIndex = 1;
  if ((tokens[1] || "").startsWith("-")) {
    signal = normalizeSignal(tokens[1]);
    targetIndex = 2;
  }

  if (!signal) {
    return `kill: ${tokens[1]}: 未対応のシグナルです`;
  }

  const target = resolveTarget(state, tokens[targetIndex]);
  if (target.error) {
    uniquePush(state.failures, "kill:not-found");
    return target.error;
  }

  return applySignal(state, target.process, signal, "kill", target.job);
}

function runCtrl(state, signalName) {
  const job = state.foregroundJob ? findJob(state, state.foregroundJob) : null;
  if (!job) {
    uniquePush(state.failures, `ctrl:${signalName}:no-foreground`);
    return signalName === "SIGINT"
      ? "^C\nフォアグラウンドジョブはありません。"
      : "^Z\nフォアグラウンドジョブはありません。";
  }

  const process = findProcess(state, job.pid);
  if (!process) {
    state.foregroundJob = null;
    job.state = "Terminated";
    return "フォアグラウンドジョブはすでに終了しています。";
  }

  if (signalName === "SIGSTOP") {
    const output = applySignal(state, process, SIGNALS.STOP, "ctrl+z", job);
    return `^Z\n[${job.id}]+ Stopped ${job.command}\n${output}`;
  }

  const output = applySignal(state, process, SIGNALS.INT, "ctrl+c", job);
  return `^C\n[${job.id}]+ Interrupt ${job.command}\n${output}`;
}

function runCat(state, tokens) {
  const path = tokens[1];
  if (!path) {
    return "cat: 読み取る仮想ファイルを指定してください";
  }
  return readVirtualFile(state, path);
}

function runSudo(state, tokens, background) {
  if (tokens[1] === "renice") {
    return runRenice(state, tokens.slice(1), true);
  }
  if (tokens[1] === "nice") {
    return runNice(state, tokens.slice(1), background, true);
  }
  return `sudo: ${tokens[1] || ""}: このラボでは未対応です`;
}

function helpText() {
  return [
    "使えるコマンド:",
    "  ps | ps aux | ps -l | top",
    "  cat /proc/<PID>/status | cat /proc/loadavg | cat /proc/process-tree | cat /proc/signals",
    "  nice -n <値> gzip largefile.txt &",
    "  renice -n <値> -p <PID> | sudo renice -n <値> -p <PID>",
    "  sleep 60 & | jobs | fg %1 | bg %1",
    "  kill <PID> | kill -9 <PID> | kill -STOP <PID> | kill -CONT <PID> | kill %1",
    "  ctrl+c | ctrl+z | clear | reset"
  ].join("\n");
}

export function createLabState(scenarioId = DEFAULT_SCENARIO_ID) {
  const scenario = findScenario(scenarioId);
  const state = clonePlain(scenario.start);
  state.scenarioId = scenario.id;
  state.commands = [];
  state.observations = [];
  state.successes = [];
  state.failures = [];
  state.signalHistory = [];
  return state;
}

export function resetScenario(scenarioId = DEFAULT_SCENARIO_ID) {
  return createLabState(scenarioId);
}

export function listScenarios() {
  return SCENARIOS.map(({ id, title, level, description }) => ({ id, title, level, description }));
}

export function getScenario(scenarioId) {
  return findScenario(scenarioId);
}

export function getVirtualFiles(state) {
  return [
    { path: "/proc/loadavg", title: "負荷平均", preview: readOnlyLoadAverage(state) },
    { path: "/proc/process-tree", title: "親子関係", preview: "PID と PPID からプロセスの親子関係を生成します。" },
    { path: "/proc/signals", title: "シグナル一覧", preview: "SIGINT / SIGTERM / SIGKILL / SIGSTOP / SIGCONT / SIGHUP" },
    { path: "/etc/process-lab-notes", title: "復習メモ", preview: "プロセス、ジョブ、nice、kill の要点。" }
  ];
}

function readOnlyLoadAverage(state) {
  const runnable = visibleProcesses(state).filter((process) => firstState(process.stat) === "R").length;
  return `${state.runtime.loadAverage.map((value) => value.toFixed(2)).join(" ")} ${runnable}/${visibleProcesses(state).length} ${state.runtime.nextPid}`;
}

export function getProcessRows(state) {
  return visibleProcesses(state).map((process) => ({
    ...process,
    stateKey: firstState(process.stat),
    stateLabel: STATE_LEGEND[firstState(process.stat)] || "不明",
    pri: computePriority(process)
  }));
}

export function getProgress(state) {
  const scenario = findScenario(state.scenarioId);
  const steps = scenario.guide.steps.map((step) => ({ ...step, done: Boolean(step.isDone(state)) }));
  const goals = scenario.goals.map((goal) => ({ ...goal, done: Boolean(goal.isDone(state)) }));
  const completed = [...steps, ...goals].filter((item) => item.done).length;
  const total = steps.length + goals.length;
  return {
    scenario,
    steps,
    goals,
    completed,
    total,
    percent: total ? Math.round((completed / total) * 100) : 0
  };
}

export function executeCommand(currentState, input) {
  const normalized = normalizeCommand(input);
  if (!normalized) {
    return { state: currentState, output: "" };
  }

  const lower = normalized.toLowerCase();
  if (lower === "reset") {
    const state = createLabState(currentState.scenarioId);
    state.commands.push("reset");
    return { state, output: "シナリオを初期状態に戻しました。" };
  }

  const state = currentState;
  state.commands.push(normalized);

  if (lower === "clear") {
    return { state, output: "", clear: true };
  }
  if (lower === "help") {
    return { state, output: helpText() };
  }
  if (["ctrl+c", "ctrl-c", "^c"].includes(lower)) {
    return { state, output: runCtrl(state, "SIGINT") };
  }
  if (["ctrl+z", "ctrl-z", "^z"].includes(lower)) {
    return { state, output: runCtrl(state, "SIGSTOP") };
  }

  const stripped = stripBackground(tokenize(normalized));
  const tokens = stripped.tokens;
  const command = tokens[0];

  if (!command) {
    return { state, output: "" };
  }

  let output;
  switch (command) {
    case "ps":
      output = runPs(state, tokens);
      break;
    case "top":
    case "htop":
      output = runTop(state);
      break;
    case "cat":
      output = runCat(state, tokens);
      break;
    case "sleep":
      output = runSleep(state, tokens, stripped.background);
      break;
    case "gzip":
      output = runGzip(state, tokens, stripped.background);
      break;
    case "nice":
      output = runNice(state, tokens, stripped.background);
      break;
    case "renice":
      output = runRenice(state, tokens);
      break;
    case "jobs":
      output = formatJobs(state);
      break;
    case "fg":
      output = runFg(state, tokens);
      break;
    case "bg":
      output = runBg(state, tokens);
      break;
    case "kill":
      output = runKill(state, tokens);
      break;
    case "sudo":
      output = runSudo(state, tokens, stripped.background);
      break;
    default:
      output = `${command}: command not found\nヒント: help で使えるコマンドを確認できます。`;
      uniquePush(state.failures, `unknown:${command}`);
  }

  return { state, output };
}

export { STATE_LEGEND };
