import {
  createLabState,
  executeCommand,
  getProcessRows,
  getProgress,
  getScenario,
  getVirtualFiles,
  listScenarios
} from "./engine.js";

const STORAGE_KEY = "linux-process-lab";
const TERMINAL_KEY = "linux-process-lab-terminal";
const defaultTerminal = { mode: "embedded", left: 780, top: 140, width: 580, height: 440, minimized: false };

let state = createLabState(loadScenarioId());
let historyIndex = 0;
let terminalSettings = loadTerminalSettings();

const terminalLines = [];

const $ = (selector) => document.querySelector(selector);

const elements = {
  scenarioList: $("#scenarioList"),
  guideTitle: $("#guideTitle"),
  guideDescription: $("#guideDescription"),
  stepList: $("#stepList"),
  goalList: $("#goalList"),
  progressFill: $("#progressFill"),
  progressText: $("#progressText"),
  processBody: $("#processBody"),
  stateLegend: $("#stateLegend"),
  processTree: $("#processTree"),
  signalHistory: $("#signalHistory"),
  virtualFiles: $("#virtualFiles"),
  terminal: $("#terminal"),
  terminalToolbar: $("#terminalToolbar"),
  terminalOutput: $("#terminalOutput"),
  terminalForm: $("#terminalForm"),
  terminalInput: $("#terminalInput"),
  terminalResize: $("#terminalResize"),
  modeButton: $("#modeButton"),
  minimizeButton: $("#minimizeButton"),
  resetTerminalButton: $("#resetTerminalButton"),
  resetScenarioButton: $("#resetScenarioButton"),
  commandShelf: $("#commandShelf"),
  signalButtons: $("#signalButtons")
};

function loadScenarioId() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}").scenarioId || undefined;
  } catch {
    return undefined;
  }
}

function saveScenarioId() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ scenarioId: state.scenarioId }));
}

function loadTerminalSettings() {
  try {
    return { ...defaultTerminal, ...JSON.parse(localStorage.getItem(TERMINAL_KEY) || "{}") };
  } catch {
    return { ...defaultTerminal };
  }
}

function saveTerminalSettings() {
  localStorage.setItem(TERMINAL_KEY, JSON.stringify(terminalSettings));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function insertCommand(command) {
  elements.terminalInput.value = command;
  elements.terminalInput.focus();
  elements.terminalInput.setSelectionRange(command.length, command.length);
}

function chip(command, label = command) {
  return `<button class="command-chip" type="button" data-command="${escapeHtml(command)}">${escapeHtml(label)}</button>`;
}

function renderScenarios() {
  const scenarios = listScenarios();
  elements.scenarioList.innerHTML = scenarios.map((scenario) => `
    <button class="scenario-tab ${scenario.id === state.scenarioId ? "active" : ""}" type="button" data-scenario="${scenario.id}">
      <span>${escapeHtml(scenario.title)}</span>
      <small>${escapeHtml(scenario.level)}</small>
    </button>
  `).join("");
}

function renderGuide() {
  const progress = getProgress(state);
  const { scenario } = progress;
  elements.guideTitle.textContent = scenario.title;
  elements.guideDescription.textContent = scenario.guide.summary;
  elements.progressFill.style.width = `${progress.percent}%`;
  elements.progressText.textContent = `${progress.completed}/${progress.total}`;

  elements.stepList.innerHTML = progress.steps.map((step) => `
    <article class="step ${step.done ? "done" : ""}">
      <div class="step-head">
        <span class="phase">${escapeHtml(step.phase)}</span>
        <strong>${escapeHtml(step.purpose)}</strong>
      </div>
      <p>${escapeHtml(step.expected)}</p>
      <div class="chip-row">${step.commands.map((command) => chip(command)).join("")}</div>
    </article>
  `).join("");

  elements.goalList.innerHTML = progress.goals.map((goal) => `
    <li class="${goal.done ? "done" : ""}">
      <span class="check">${goal.done ? "✓" : ""}</span>
      <span>${escapeHtml(goal.text)}</span>
    </li>
  `).join("");
}

function renderProcesses() {
  const rows = getProcessRows(state);
  elements.processBody.innerHTML = rows.map((process) => `
    <tr class="state-${escapeHtml(process.stateKey)}">
      <td>${process.pid}</td>
      <td>${process.ppid}</td>
      <td>${escapeHtml(process.user)}</td>
      <td><span class="stat-pill">${escapeHtml(process.stat)}</span></td>
      <td>${process.pri}</td>
      <td>${process.nice}</td>
      <td>${process.cpu.toFixed(1)}</td>
      <td>${process.rss}</td>
      <td>${escapeHtml(process.command)}</td>
    </tr>
  `).join("");

  const counts = rows.reduce((summary, process) => {
    summary[process.stateKey] = (summary[process.stateKey] || 0) + 1;
    return summary;
  }, {});
  const labels = [
    ["R", "実行/実行待ち"],
    ["S", "待機"],
    ["D", "割り込み不可"],
    ["T", "停止"],
    ["Z", "ゾンビ"]
  ];
  elements.stateLegend.innerHTML = labels.map(([key, label]) => `
    <div class="legend-item state-${key}">
      <b>${key}</b>
      <span>${label}</span>
      <strong>${counts[key] || 0}</strong>
    </div>
  `).join("");

  renderProcessTree(rows);
}

function renderProcessTree(rows) {
  const children = new Map();
  rows.forEach((process) => {
    const list = children.get(process.ppid) || [];
    list.push(process);
    children.set(process.ppid, list);
  });

  function walk(parentPid, depth = 0) {
    return (children.get(parentPid) || [])
      .sort((a, b) => a.pid - b.pid)
      .map((process) => `
        <div class="tree-row" style="--depth:${depth}">
          <span>${process.pid}</span>
          <b>${escapeHtml(process.command)}</b>
          <em>${escapeHtml(process.stat)}</em>
        </div>
        ${walk(process.pid, depth + 1)}
      `).join("");
  }

  elements.processTree.innerHTML = walk(0) || "<p>表示できるプロセスがありません。</p>";
}

function renderSignalsAndFiles() {
  elements.signalHistory.innerHTML = state.signalHistory.length
    ? state.signalHistory.slice().reverse().map((entry) => `
      <li>
        <strong>${escapeHtml(entry.signal)}</strong>
        <span>PID ${entry.pid}</span>
        <small>${escapeHtml(entry.source)}</small>
      </li>
    `).join("")
    : "<li class=\"empty\">まだシグナルは送られていません。</li>";

  elements.virtualFiles.innerHTML = getVirtualFiles(state).map((file) => `
    <article class="file-card">
      <div>
        <strong>${escapeHtml(file.path)}</strong>
        <span>${escapeHtml(file.title)}</span>
        <p>${escapeHtml(file.preview)}</p>
      </div>
      ${chip(`cat ${file.path}`, "cat")}
    </article>
  `).join("");
}

function renderCommandShelf() {
  const scenario = getScenario(state.scenarioId);
  const commands = Array.from(new Set([
    "help",
    "ps",
    "ps aux",
    "top",
    "ps -l",
    ...scenario.guide.steps.flatMap((step) => step.commands)
  ]));
  elements.commandShelf.innerHTML = commands.map((command) => chip(command)).join("");
  elements.signalButtons.innerHTML = [
    ["ctrl+c", "Ctrl+C"],
    ["ctrl+z", "Ctrl+Z"],
    ["kill -STOP 7302", "STOP"],
    ["kill -CONT 7302", "CONT"],
    ["kill -15 7302", "TERM"],
    ["kill -9 7302", "KILL"]
  ].map(([command, label]) => chip(command, label)).join("");
}

function renderTerminal() {
  elements.terminalOutput.innerHTML = terminalLines.map((line) => `
    <div class="terminal-entry ${line.kind}">
      ${line.kind === "input" ? `<span class="prompt">student@lab:~$</span> ` : ""}
      <pre>${escapeHtml(line.text)}</pre>
    </div>
  `).join("");
  elements.terminalOutput.scrollTop = elements.terminalOutput.scrollHeight;
}

function renderTerminalChrome() {
  const terminal = elements.terminal;
  terminal.classList.toggle("floating", terminalSettings.mode === "floating");
  terminal.classList.toggle("embedded", terminalSettings.mode !== "floating");
  terminal.classList.toggle("minimized", terminalSettings.minimized);
  elements.modeButton.textContent = terminalSettings.mode === "floating" ? "埋め込み" : "浮動";
  elements.minimizeButton.textContent = terminalSettings.minimized ? "展開" : "最小化";

  if (terminalSettings.mode === "floating") {
    clampTerminal();
    Object.assign(terminal.style, {
      left: `${terminalSettings.left}px`,
      top: `${terminalSettings.top}px`,
      width: `${terminalSettings.width}px`,
      height: terminalSettings.minimized ? "48px" : `${terminalSettings.height}px`
    });
  } else {
    terminal.removeAttribute("style");
  }
}

function render() {
  renderScenarios();
  renderGuide();
  renderProcesses();
  renderSignalsAndFiles();
  renderCommandShelf();
  renderTerminal();
  renderTerminalChrome();
}

function appendTerminal(kind, text) {
  terminalLines.push({ kind, text });
  if (terminalLines.length > 120) {
    terminalLines.shift();
  }
}

function runCommand(command) {
  const clean = command.trim();
  if (!clean) {
    return;
  }
  appendTerminal("input", clean);
  const result = executeCommand(state, clean);
  state = result.state;
  if (result.clear) {
    terminalLines.length = 0;
  } else if (result.output) {
    appendTerminal("output", result.output);
  }
  historyIndex = state.commands.length;
  saveScenarioId();
  render();
}

function getTerminalSignalShortcut(event) {
  if (event.isComposing || !event.ctrlKey || event.altKey || event.metaKey) {
    return null;
  }

  const key = event.key.toLowerCase();
  const code = event.code || "";
  if (key === "c" || code === "KeyC") {
    return "ctrl+c";
  }
  if (key === "z" || code === "KeyZ") {
    return "ctrl+z";
  }
  return null;
}

function handleTerminalSignalShortcut(event) {
  if (document.activeElement !== elements.terminalInput) {
    return false;
  }

  const signalCommand = getTerminalSignalShortcut(event);
  if (!signalCommand) {
    return false;
  }

  event.preventDefault();
  event.stopPropagation();
  elements.terminalInput.value = "";
  runCommand(signalCommand);
  return true;
}

function handleTerminalCopy(event) {
  if (document.activeElement !== elements.terminalInput) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  elements.terminalInput.value = "";
  runCommand("ctrl+c");
}

function switchScenario(scenarioId) {
  state = createLabState(scenarioId);
  terminalLines.length = 0;
  appendTerminal("output", `${getScenario(scenarioId).title} を開始しました。help で使えるコマンドを確認できます。`);
  saveScenarioId();
  render();
  elements.terminalInput.focus();
}

function clampTerminal() {
  const margin = 12;
  const maxWidth = Math.max(320, window.innerWidth - margin * 2);
  const maxHeight = Math.max(260, window.innerHeight - margin * 2);
  terminalSettings.width = Math.min(Math.max(360, terminalSettings.width), maxWidth);
  terminalSettings.height = Math.min(Math.max(260, terminalSettings.height), maxHeight);
  terminalSettings.left = Math.min(Math.max(margin, terminalSettings.left), window.innerWidth - terminalSettings.width - margin);
  terminalSettings.top = Math.min(Math.max(margin, terminalSettings.top), window.innerHeight - 60);
}

function setupTerminalDrag() {
  let drag = null;
  elements.terminalToolbar.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button") || terminalSettings.mode !== "floating") {
      return;
    }
    drag = {
      x: event.clientX,
      y: event.clientY,
      left: terminalSettings.left,
      top: terminalSettings.top
    };
    elements.terminalToolbar.setPointerCapture(event.pointerId);
  });

  elements.terminalToolbar.addEventListener("pointermove", (event) => {
    if (!drag) {
      return;
    }
    terminalSettings.left = drag.left + event.clientX - drag.x;
    terminalSettings.top = drag.top + event.clientY - drag.y;
    renderTerminalChrome();
  });

  elements.terminalToolbar.addEventListener("pointerup", () => {
    if (!drag) {
      return;
    }
    drag = null;
    saveTerminalSettings();
  });
}

function setupTerminalResize() {
  let resize = null;
  elements.terminalResize.addEventListener("pointerdown", (event) => {
    if (terminalSettings.mode !== "floating" || terminalSettings.minimized) {
      return;
    }
    resize = {
      x: event.clientX,
      y: event.clientY,
      width: terminalSettings.width,
      height: terminalSettings.height
    };
    elements.terminalResize.setPointerCapture(event.pointerId);
  });

  elements.terminalResize.addEventListener("pointermove", (event) => {
    if (!resize) {
      return;
    }
    terminalSettings.width = resize.width + event.clientX - resize.x;
    terminalSettings.height = resize.height + event.clientY - resize.y;
    renderTerminalChrome();
  });

  elements.terminalResize.addEventListener("pointerup", () => {
    if (!resize) {
      return;
    }
    resize = null;
    saveTerminalSettings();
  });
}

function setupEvents() {
  document.addEventListener("keydown", handleTerminalSignalShortcut, true);
  document.addEventListener("copy", handleTerminalCopy, true);

  document.body.addEventListener("click", (event) => {
    const chipButton = event.target.closest("[data-command]");
    if (chipButton) {
      insertCommand(chipButton.dataset.command);
      return;
    }

    const scenarioButton = event.target.closest("[data-scenario]");
    if (scenarioButton) {
      switchScenario(scenarioButton.dataset.scenario);
    }
  });

  elements.terminalForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const command = elements.terminalInput.value;
    elements.terminalInput.value = "";
    runCommand(command);
  });

  elements.terminalInput.addEventListener("keydown", (event) => {
    if (handleTerminalSignalShortcut(event)) {
      return;
    }
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      const command = elements.terminalInput.value;
      elements.terminalInput.value = "";
      runCommand(command);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      historyIndex = Math.max(0, historyIndex - 1);
      elements.terminalInput.value = state.commands[historyIndex] || "";
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      historyIndex = Math.min(state.commands.length, historyIndex + 1);
      elements.terminalInput.value = state.commands[historyIndex] || "";
    }
    if (event.key === "Tab") {
      event.preventDefault();
      completeInput();
    }
  });

  elements.modeButton.addEventListener("click", () => {
    terminalSettings.mode = terminalSettings.mode === "floating" ? "embedded" : "floating";
    terminalSettings.minimized = false;
    saveTerminalSettings();
    renderTerminalChrome();
    elements.terminalInput.focus();
  });

  elements.minimizeButton.addEventListener("click", () => {
    terminalSettings.minimized = !terminalSettings.minimized;
    saveTerminalSettings();
    renderTerminalChrome();
  });

  elements.resetTerminalButton.addEventListener("click", () => {
    terminalSettings = { ...defaultTerminal, left: window.innerWidth - 640, top: 120 };
    terminalSettings.mode = window.innerWidth > 900 ? "floating" : "embedded";
    saveTerminalSettings();
    renderTerminalChrome();
    elements.terminalInput.focus();
  });

  elements.resetScenarioButton.addEventListener("click", () => switchScenario(state.scenarioId));

  window.addEventListener("resize", () => {
    renderTerminalChrome();
    saveTerminalSettings();
  });
}

function completeInput() {
  const current = elements.terminalInput.value.trim();
  if (!current) {
    return;
  }
  const candidates = [
    "ps",
    "ps aux",
    "ps -l",
    "top",
    "jobs",
    "fg %1",
    "bg %1",
    "kill %1",
    "kill -9 7302",
    "cat /proc/signals",
    "cat /proc/process-tree",
    "help",
    "reset"
  ];
  const match = candidates.find((candidate) => candidate.startsWith(current));
  if (match) {
    insertCommand(match);
  }
}

function boot() {
  setupEvents();
  setupTerminalDrag();
  setupTerminalResize();
  appendTerminal("output", `${getScenario(state.scenarioId).title} を開始しました。コマンドチップを選んで Enter、または直接入力してください。`);
  if (window.innerWidth < 900) {
    terminalSettings.mode = "embedded";
  }
  render();
  elements.terminalInput.focus();
}

boot();
