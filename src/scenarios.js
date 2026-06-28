const COMMON_SIGNALS = [
  { name: "SIGHUP", number: 1, meaning: "ハングアップ。デーモンの再読み込みに使われることがある。" },
  { name: "SIGINT", number: 2, meaning: "割り込み。Ctrl+C と同等。" },
  { name: "SIGKILL", number: 9, meaning: "強制終了。プロセスは拒否できない。" },
  { name: "SIGTERM", number: 15, meaning: "丁寧な終了要求。拒否されることがある。" },
  { name: "SIGCONT", number: 18, meaning: "停止中のプロセスを再開する。" },
  { name: "SIGSTOP", number: 19, meaning: "一時停止。Ctrl+Z と同等。" }
];

function baseProcesses(overrides = {}) {
  const processes = [
    {
      pid: 1,
      ppid: 0,
      user: "root",
      tty: "?",
      stat: "Ss",
      start: "09:10",
      time: "0:19",
      command: "/sbin/init",
      cpu: 0.2,
      mem: 0.1,
      vsz: 165776,
      rss: 10744,
      nice: 0
    },
    {
      pid: 36,
      ppid: 1,
      user: "root",
      tty: "?",
      stat: "S<s",
      start: "09:10",
      time: "0:00",
      command: "/lib/systemd/systemd-journald",
      cpu: 0.0,
      mem: 0.1,
      vsz: 47820,
      rss: 13956,
      nice: -5
    },
    {
      pid: 395,
      ppid: 1,
      user: "student",
      tty: "pts/0",
      stat: "Ss",
      start: "09:14",
      time: "0:00",
      command: "bash",
      cpu: 0.0,
      mem: 0.0,
      vsz: 22976,
      rss: 5760,
      nice: 0
    },
    {
      pid: 2408,
      ppid: 395,
      user: "student",
      tty: "pts/0",
      stat: "R",
      start: "09:31",
      time: "0:04",
      command: "python cpu_task.py",
      cpu: 61.2,
      mem: 0.8,
      vsz: 152992,
      rss: 32768,
      nice: 0
    },
    {
      pid: 2410,
      ppid: 395,
      user: "student",
      tty: "pts/0",
      stat: "S",
      start: "09:32",
      time: "0:00",
      command: "sleep 300",
      cpu: 0.0,
      mem: 0.0,
      vsz: 3060,
      rss: 1664,
      nice: 0
    },
    {
      pid: 2411,
      ppid: 395,
      user: "student",
      tty: "pts/0",
      stat: "D",
      start: "09:32",
      time: "0:01",
      command: "backup_wait --disk",
      cpu: 0.1,
      mem: 0.2,
      vsz: 34588,
      rss: 8192,
      nice: 0
    },
    {
      pid: 2412,
      ppid: 395,
      user: "student",
      tty: "pts/0",
      stat: "Z",
      start: "09:33",
      time: "0:00",
      command: "old_worker <defunct>",
      cpu: 0.0,
      mem: 0.0,
      vsz: 0,
      rss: 0,
      nice: 0,
      zombie: true
    }
  ];

  return processes.map((process) => ({ ...process, ...(overrides[process.pid] || {}) }));
}

const priorityProcesses = [
  ...baseProcesses({
    2408: { stat: "S", cpu: 1.4, command: "python report.py" },
    2411: { stat: "S", cpu: 0.0, command: "rsync --archive /data /backup" }
  }),
  {
    pid: 5201,
    ppid: 395,
    user: "student",
    tty: "pts/0",
    stat: "R",
    start: "09:36",
    time: "0:08",
    command: "gzip largefile.txt",
    cpu: 87.5,
    mem: 0.7,
    vsz: 88244,
    rss: 28400,
    nice: 0
  }
];

const signalProcesses = [
  ...baseProcesses({
    2408: { stat: "S", cpu: 2.0, command: "python monitor.py" },
    2411: { stat: "S", cpu: 0.0, command: "backup_wait --idle" }
  }),
  {
    pid: 7302,
    ppid: 395,
    user: "student",
    tty: "pts/0",
    stat: "S",
    start: "09:38",
    time: "0:02",
    command: "demo_backup --ignore-term",
    cpu: 4.4,
    mem: 0.5,
    vsz: 90412,
    rss: 22320,
    nice: 0,
    termResistant: true
  }
];

function baseStart(processes, extra = {}) {
  return {
    config: {
      shell: "bash",
      user: "student",
      tty: "pts/0",
      signals: COMMON_SIGNALS
    },
    runtime: {
      shellPid: 395,
      nextPid: extra.nextPid || 6100,
      nextJobId: 1,
      loadAverage: extra.loadAverage || [0.42, 0.19, 0.05],
      clock: "09:40"
    },
    files: {},
    logs: [],
    processes,
    jobs: [],
    foregroundJob: null
  };
}

function has(state, collection, value) {
  return Array.isArray(state[collection]) && state[collection].includes(value);
}

function activeProcess(state, pid) {
  return state.processes.find((process) => process.pid === pid && process.stat !== "X");
}

function processNice(state, pid) {
  const process = activeProcess(state, pid);
  return process ? process.nice : null;
}

function jobState(state, id) {
  const job = state.jobs.find((entry) => entry.id === id);
  return job ? job.state : null;
}

export const SCENARIOS = [
  {
    id: "observe-processes",
    title: "プロセスを観察する",
    level: "基礎",
    description: "PID、TTY、TIME、CMD と、ps aux / top の読み方を確認します。",
    start: baseStart(baseProcesses(), { loadAverage: [0.28, 0.11, 0.04] }),
    guide: {
      summary: "まずはプロセス一覧を読み、次に詳細表示と負荷の見方へ進みます。",
      steps: [
        {
          id: "ps-basic",
          phase: "観察",
          purpose: "自分の端末で動いているプロセスの PID、TTY、TIME、CMD を読む。",
          commands: ["ps"],
          expected: "bash、sleep、ps などが PID 付きで表示されます。",
          isDone: (state) => has(state, "observations", "ps:basic")
        },
        {
          id: "ps-aux",
          phase: "詳細",
          purpose: "USER、%CPU、%MEM、RSS、STAT、START の意味を確認する。",
          commands: ["ps aux"],
          expected: "root と student のプロセスが一覧になり、STAT に R/S/D/Z などが見えます。",
          isDone: (state) => has(state, "observations", "ps:aux")
        },
        {
          id: "top-load",
          phase: "負荷",
          purpose: "top の load average と Tasks の要約を読む。",
          commands: ["top"],
          expected: "1分、5分、15分の load average と CPU 使用率順の一覧が表示されます。",
          isDone: (state) => has(state, "observations", "top:snapshot")
        }
      ]
    },
    goals: [
      {
        id: "basic-columns",
        text: "ps の基本列 PID / TTY / TIME / CMD を確認した",
        isDone: (state) => has(state, "observations", "ps:basic")
      },
      {
        id: "detail-columns",
        text: "ps aux の USER / %CPU / RSS / STAT を確認した",
        isDone: (state) => has(state, "observations", "ps:aux")
      },
      {
        id: "load-average",
        text: "top の load average を確認した",
        isDone: (state) => has(state, "observations", "top:snapshot")
      }
    ]
  },
  {
    id: "process-states",
    title: "状態 R/S/D/T/Z を読む",
    level: "基礎から中級",
    description: "実行中、待機中、割り込み不可、停止、ゾンビの違いを仮想プロセスで確かめます。",
    start: baseStart(baseProcesses(), { loadAverage: [1.08, 0.66, 0.31] }),
    guide: {
      summary: "STAT 列を読み、ゾンビは kill では消せないことも確認します。",
      steps: [
        {
          id: "state-list",
          phase: "観察",
          purpose: "ps aux で R/S/D/Z の状態を探す。",
          commands: ["ps aux"],
          expected: "R は実行または実行待ち、S は待機、D は割り込み不可、Z はゾンビです。",
          isDone: (state) => has(state, "observations", "ps:aux")
        },
        {
          id: "zombie-status",
          phase: "確認",
          purpose: "ゾンビプロセスの /proc 情報を読む。",
          commands: ["cat /proc/2412/status"],
          expected: "State が Z で、親プロセスの後処理待ちであることが分かります。",
          isDone: (state) => has(state, "observations", "cat:/proc/2412/status")
        },
        {
          id: "zombie-kill",
          phase: "試行",
          purpose: "ゾンビに SIGKILL を送っても通常のプロセスのようには終了できないことを確かめる。",
          commands: ["kill -9 2412"],
          expected: "ゾンビはすでに終了済みなので、親が回収するまで残ると表示されます。",
          isDone: (state) => has(state, "failures", "kill:zombie:2412")
        }
      ]
    },
    goals: [
      {
        id: "read-states",
        text: "STAT 列で R/S/D/Z を確認した",
        isDone: (state) => has(state, "observations", "ps:aux")
      },
      {
        id: "inspect-zombie",
        text: "ゾンビプロセスの状態を /proc で読んだ",
        isDone: (state) => has(state, "observations", "cat:/proc/2412/status")
      },
      {
        id: "understand-zombie",
        text: "ゾンビは kill では片付かないことを確認した",
        isDone: (state) => has(state, "failures", "kill:zombie:2412")
      }
    ]
  },
  {
    id: "priority-control",
    title: "優先度を調整する",
    level: "中級",
    description: "PRI と nice 値の関係、nice と renice の使い分け、権限の違いを体験します。",
    start: baseStart(priorityProcesses, { nextPid: 6200, loadAverage: [2.12, 1.48, 0.72] }),
    guide: {
      summary: "ps -l で PRI/NI を読み、nice と renice で CPU の割り当て優先度を変化させます。",
      steps: [
        {
          id: "inspect-priority",
          phase: "確認",
          purpose: "ps -l で PRI と NI を読む。PRI は小さいほど優先度が高いことに注目する。",
          commands: ["ps -l"],
          expected: "gzip largefile.txt の NI は 0、PRI は 80 と表示されます。",
          isDone: (state) => has(state, "observations", "ps:long")
        },
        {
          id: "nice-new",
          phase: "起動",
          purpose: "新しく起動する gzip に nice 値 10 を付け、優先度を下げる。",
          commands: ["nice -n 10 gzip largefile.txt &", "ps -l"],
          expected: "新しい gzip の NI が 10、PRI が大きめに表示されます。",
          isDone: (state) => has(state, "successes", "nice:gzip:10") && has(state, "observations", "ps:long")
        },
        {
          id: "renice-permission",
          phase: "権限",
          purpose: "通常ユーザーが nice 値を負にして優先度を上げようとすると拒否されることを確かめる。",
          commands: ["renice -n -5 -p 5201"],
          expected: "優先度を上げる操作には sudo が必要だと表示されます。",
          isDone: (state) => has(state, "failures", "renice:permission:5201")
        },
        {
          id: "renice-sudo",
          phase: "調整",
          purpose: "sudo renice で既存プロセスの nice 値を -5 に変更する。",
          commands: ["sudo renice -n -5 -p 5201", "ps -l"],
          expected: "PID 5201 の NI が -5、PRI が小さくなります。",
          isDone: (state) => processNice(state, 5201) === -5 && has(state, "successes", "renice:5201:-5")
        }
      ]
    },
    goals: [
      {
        id: "read-priority",
        text: "ps -l で PRI と NI を確認した",
        isDone: (state) => has(state, "observations", "ps:long")
      },
      {
        id: "nice-process",
        text: "nice -n 10 で新しいプロセスの優先度を下げた",
        isDone: (state) => has(state, "successes", "nice:gzip:10")
      },
      {
        id: "renice-permission",
        text: "負の nice 値には sudo が必要だと確認した",
        isDone: (state) => has(state, "failures", "renice:permission:5201")
      },
      {
        id: "renice-existing",
        text: "sudo renice で既存プロセスの nice 値を変更した",
        isDone: (state) => processNice(state, 5201) === -5
      }
    ]
  },
  {
    id: "jobs-and-signals",
    title: "ジョブとシグナルを操作する",
    level: "中級",
    description: "バックグラウンド、フォアグラウンド、一時停止、再開、終了要求、強制終了を体験します。",
    start: baseStart(signalProcesses, { nextPid: 6300, loadAverage: [0.64, 0.39, 0.12] }),
    guide: {
      summary: "jobs / fg / bg と kill を使い、ジョブとプロセスの違いを手で動かして確認します。",
      steps: [
        {
          id: "background-job",
          phase: "起動",
          purpose: "sleep をバックグラウンドジョブとして起動し、jobs で番号を確認する。",
          commands: ["sleep 60 &", "jobs"],
          expected: "[1] のようなジョブ番号と PID が表示されます。",
          isDone: (state) => has(state, "successes", "job:background-created") && has(state, "observations", "jobs:list")
        },
        {
          id: "stop-foreground",
          phase: "停止",
          purpose: "fg で前面に戻し、Ctrl+Z 相当で一時停止する。",
          commands: ["fg %1", "ctrl+z", "jobs"],
          expected: "ジョブが Stopped になり、プロセスの STAT は T になります。",
          isDone: (state) => has(state, "successes", "signal:SIGSTOP")
        },
        {
          id: "continue-background",
          phase: "再開",
          purpose: "bg で停止中のジョブをバックグラウンド再開する。",
          commands: ["bg %1", "jobs"],
          expected: "ジョブが Running に戻ります。",
          isDone: (state) => has(state, "successes", "signal:SIGCONT")
        },
        {
          id: "terminate-job",
          phase: "終了",
          purpose: "kill %1 でジョブへ SIGTERM を送り、終了させる。",
          commands: ["kill %1", "jobs"],
          expected: "ジョブが Terminated になり、プロセス一覧から消えます。",
          isDone: (state) => jobState(state, 1) === "Terminated" && has(state, "successes", "signal:SIGTERM")
        },
        {
          id: "term-versus-kill",
          phase: "比較",
          purpose: "SIGTERM が拒否される例と、SIGKILL が拒否できない例を比較する。",
          commands: ["kill -15 7302", "kill -9 7302"],
          expected: "demo_backup は SIGTERM を拒否し、SIGKILL で終了します。",
          isDone: (state) => has(state, "failures", "signal:SIGTERM:ignored:7302") && !activeProcess(state, 7302)
        }
      ]
    },
    goals: [
      {
        id: "job-background",
        text: "sleep 60 & を jobs で確認した",
        isDone: (state) => state.jobs.some((job) => job.id === 1) && has(state, "observations", "jobs:list")
      },
      {
        id: "job-stop",
        text: "fg と Ctrl+Z でジョブを一時停止した",
        isDone: (state) => jobState(state, 1) === "Stopped" || has(state, "successes", "signal:SIGSTOP")
      },
      {
        id: "job-bg",
        text: "bg で停止中ジョブを再開した",
        isDone: (state) => has(state, "successes", "signal:SIGCONT")
      },
      {
        id: "job-kill",
        text: "kill %1 でジョブへ SIGTERM を送った",
        isDone: (state) => jobState(state, 1) === "Terminated"
      },
      {
        id: "sigkill-final",
        text: "SIGTERM と SIGKILL の違いを確認した",
        isDone: (state) => has(state, "failures", "signal:SIGTERM:ignored:7302") && !activeProcess(state, 7302)
      }
    ]
  }
];

export const DEFAULT_SCENARIO_ID = SCENARIOS[0].id;
export { COMMON_SIGNALS };
