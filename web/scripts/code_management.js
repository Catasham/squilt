// Running and stopping the project, and the console output.
import { state, emit } from "/scripts/state.js";
import { buildRunPayload } from "/scripts/project_management.js";
import { syncCodeToProject } from "/scripts/project/project_code.js";
import { renderPreview } from "/scripts/stage.js";

const consoleOutput = document.getElementById("console-output");
const runButton = document.getElementById("run-button");
const stopButton = document.getElementById("stop-button");
const MAX_CONSOLE_LINES = 500;

// ---- console --------------------------------------------------------------
let currentLine = null;
let currentKind = null;

function newLine(kind) {
    currentLine = document.createElement("div");
    currentLine.className = "console-line" +
        (kind === "err" ? " console-error" : kind === "note" ? " console-note" : "");
    consoleOutput.appendChild(currentLine);
    currentKind = kind;
    while (consoleOutput.childElementCount > MAX_CONSOLE_LINES) consoleOutput.firstChild.remove();
}

// print() sends text in pieces ("hello", "\n"), so build lines up as they come.
export function consoleWrite(text, kind = "out") {
    const parts = String(text).split("\n");
    parts.forEach((part, i) => {
        if (i > 0) currentLine = null;
        if (part === "") return;
        if (!currentLine || currentKind !== kind) newLine(kind);
        currentLine.textContent += part;
    });
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

export function clearConsole() {
    consoleOutput.replaceChildren();
    currentLine = null;
}

window.squiltConsoleWrite = consoleWrite;

// ---- run state ------------------------------------------------------------
// Called by the engine whenever the project starts or stops.
window.squiltOnRunState = (running) => {
    state.running = Boolean(running);
    runButton.classList.toggle("active", state.running);
    document.body.classList.toggle("project-running", state.running);
    emit("run-state", state.running);
};

function engineReady() {
    if (window.SquiltEngine && window.SquiltEngine.ready) return Promise.resolve();
    return new Promise((resolve) => {
        document.addEventListener("squilt-engine-ready", resolve, { once: true });
    });
}

export async function runProject() {
    syncCodeToProject();
    clearConsole();
    const payload = buildRunPayload(state.project);
    const urls = payload.actors.flatMap((a) => a.costumes.map((c) => c.url));
    runButton.classList.add("loading");
    await Promise.all([engineReady(), window.SquiltRenderer.preload(urls)]);
    runButton.classList.remove("loading");
    window.SquiltEngine.run(JSON.stringify(payload));
    document.getElementById("canvas-output").focus();
}

export function stopProject() {
    if (window.SquiltEngine && window.SquiltEngine.ready) window.SquiltEngine.stop();
    window.squiltOnRunState(false);
    renderPreview();
}

export function setupRunControls() {
    runButton.addEventListener("click", runProject);
    stopButton.addEventListener("click", stopProject);
}
