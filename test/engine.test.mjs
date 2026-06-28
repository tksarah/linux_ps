import assert from "node:assert/strict";
import test from "node:test";
import { createLabState, executeCommand, getProcessRows, getProgress, listScenarios } from "../src/engine.js";
import { SCENARIOS } from "../src/scenarios.js";

function run(state, command) {
  return executeCommand(state, command).state;
}

function runWithOutput(state, command) {
  const result = executeCommand(state, command);
  return { state: result.state, output: result.output };
}

test("all scenario guide commands complete their guide steps", () => {
  for (const scenario of SCENARIOS) {
    let state = createLabState(scenario.id);
    for (const step of scenario.guide.steps) {
      for (const command of step.commands) {
        state = run(state, command);
      }
      assert.equal(step.isDone(state), true, `${scenario.id} step ${step.id}`);
    }
  }
});

test("ps, ps aux, and top mark only exact observations", () => {
  let state = createLabState("observe-processes");
  state = run(state, "ps auxbad");
  let progress = getProgress(state);
  assert.equal(progress.goals.find((goal) => goal.id === "detail-columns").done, false);

  state = run(state, "ps");
  state = run(state, "ps aux");
  state = run(state, "top");
  progress = getProgress(state);
  assert.equal(progress.percent, 100);
});

test("zombie processes remain visible after SIGKILL and record the learning failure", () => {
  let state = createLabState("process-states");
  state = run(state, "cat /proc/2412/status");
  const result = runWithOutput(state, "kill -9 2412");
  state = result.state;
  assert.match(result.output, /ゾンビ/);
  assert.equal(Boolean(getProcessRows(state).find((process) => process.pid === 2412 && process.stateKey === "Z")), true);
  assert.equal(state.failures.includes("kill:zombie:2412"), true);
});

test("nice starts a lower-priority gzip process and renice permission is enforced", () => {
  let state = createLabState("priority-control");
  state = run(state, "ps -l");
  state = run(state, "nice -n 10 gzip largefile.txt &");

  const niceProcess = getProcessRows(state).find((process) => process.command === "gzip largefile.txt" && process.nice === 10);
  assert.equal(Boolean(niceProcess), true);
  assert.equal(state.successes.includes("nice:gzip:10"), true);

  const failed = runWithOutput(state, "renice -n -5 -p 5201");
  state = failed.state;
  assert.match(failed.output, /sudo/);
  assert.equal(state.failures.includes("renice:permission:5201"), true);
  assert.equal(getProcessRows(state).find((process) => process.pid === 5201).nice, 0);

  state = run(state, "sudo renice -n -5 -p 5201");
  const adjusted = getProcessRows(state).find((process) => process.pid === 5201);
  assert.equal(adjusted.nice, -5);
  assert.equal(adjusted.pri, 75);
});

test("job control moves a job between background, foreground, stopped, and terminated", () => {
  let state = createLabState("jobs-and-signals");
  state = run(state, "sleep 60 &");
  state = run(state, "jobs");
  assert.equal(state.jobs[0].state, "Running");
  assert.equal(state.jobs[0].mode, "background");

  state = run(state, "fg %1");
  assert.equal(state.foregroundJob, 1);
  state = run(state, "ctrl+z");
  assert.equal(state.jobs[0].state, "Stopped");

  state = run(state, "bg %1");
  assert.equal(state.jobs[0].state, "Running");
  assert.equal(state.jobs[0].mode, "background");

  state = run(state, "kill %1");
  assert.equal(state.jobs[0].state, "Terminated");
  assert.equal(Boolean(getProcessRows(state).find((process) => process.pid === state.jobs[0].pid)), false);
});

test("SIGTERM can be ignored and SIGKILL removes the process", () => {
  let state = createLabState("jobs-and-signals");
  let result = runWithOutput(state, "kill -15 7302");
  state = result.state;
  assert.match(result.output, /拒否/);
  assert.equal(Boolean(getProcessRows(state).find((process) => process.pid === 7302)), true);

  result = runWithOutput(state, "kill -9 7302");
  state = result.state;
  assert.match(result.output, /SIGKILL/);
  assert.equal(Boolean(getProcessRows(state).find((process) => process.pid === 7302)), false);
});

test("invalid PID, invalid job, unknown command, and non-sudo renice do not complete goals", () => {
  let state = createLabState("jobs-and-signals");
  state = run(state, "kill 99999");
  state = run(state, "fg %9");
  state = run(state, "definitely-not-a-command");
  assert.equal(getProgress(state).goals.every((goal) => goal.done === false), true);

  state = createLabState("priority-control");
  state = run(state, "renice -n -5 -p 5201");
  const progress = getProgress(state);
  assert.equal(progress.goals.find((goal) => goal.id === "renice-existing").done, false);
});
