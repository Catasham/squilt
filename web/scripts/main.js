// Editor entry point: loads the project and wires up the header buttons.
import { state, on } from "/scripts/state.js";
import { fetchProject, uploadProject } from "/scripts/project_management.js";
import { loadAllCode, syncCodeToProject } from "/scripts/project/project_code.js";
import { selectActor } from "/scripts/project/actors.js";
import { loadWorkspace } from "/scripts/workspace_management.js";
import { setupStage, renderPreview } from "/scripts/stage.js";
import { setupRunControls, runProject, stopProject, consoleWrite } from "/scripts/code_management.js";

const AUTOSAVE_MS = 60000;
const saveStatus = document.getElementById("save-status");

const unsavedNotification = document.getElementById("project-notification-unsaved");
const runningNotification = document.getElementById("project-notification-running");
const stoppedNotification = document.getElementById("project-notification-stopped");

const aceElement = document.getElementById("editor");
const runButton = document.getElementById("run-button");
const stopButton = document.getElementById("stop-button");

function setNotification(status) {
    unsavedNotification.hidden = true;
    runningNotification.hidden = true;
    stoppedNotification.hidden = true;

    if (status == "edited") {
        unsavedNotification.hidden = false;
    } else if (status == "running") {
        runningNotification.hidden = false;
    } else if (status == "stopped") {
        stoppedNotification.hidden = false;
    }
}

function setStatus(text) {
    saveStatus.textContent = text;
}

async function save() {
    if (!state.project) return;
    syncCodeToProject();
    state.dirty = false;
    setStatus("Saving…");
    try {
        await uploadProject(state.project);
        setStatus(state.dirty ? "Unsaved changes" : "All changes saved");
    } catch (error) {
        state.dirty = true;
        setStatus("Save failed");
        consoleWrite(`Could not save the project: ${error.message}\n`, "err");
    }
}

async function load() {
    if (state.running) stopProject();
    try {
        state.project = await fetchProject();
    } catch (error) {
        consoleWrite(`Could not load the project: ${error.message}\n`, "err");
        return;
    }
    document.title = `${state.project.name} - Squilt Editor`;
    document.getElementById("project-name").value = state.project.name;
    loadAllCode();
    selectActor(state.project["selected-actor"]);
    state.dirty = false;
    setStatus("All changes saved");
    renderPreview();
}

function setupHeader() {
    document.getElementById("save-button").addEventListener("click", save);
    document.getElementById("load-button").addEventListener("click", () => {
        if (state.dirty && !confirm("Reload the project from the server? Unsaved changes will be lost.")) return;
        load();
    });
    const nameInput = document.getElementById("project-name");
    nameInput.addEventListener("change", () => {
        state.project.name = nameInput.value.trim() || "My Project";
        nameInput.value = state.project.name;
        document.title = `${state.project.name} - Squilt Editor`;
        state.dirty = true;
        setStatus("Unsaved changes");
    });
}

function setupShortcuts() {
    const editor = window.editor;
    editor.commands.addCommand({
        name: "save",
        bindKey: { win: "Ctrl-S", mac: "Command-S" },
        exec: () => save(),
        readOnly: true,
    });
    editor.commands.addCommand({
        name: "run",
        bindKey: { win: "Ctrl-Enter", mac: "Command-Enter" },
        exec: () => runProject(),
        readOnly: true,
    });
    document.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "s") {
            event.preventDefault();
            save();
        }
    });
}

function main() {
    on("dirty", () => setStatus("Unsaved changes"));
    loadWorkspace();
    setupStage();
    setupRunControls();
    setupHeader();
    setupShortcuts();

    setInterval(() => {
        if (state.dirty && !state.running) save();
    }, AUTOSAVE_MS);
    window.addEventListener("beforeunload", (event) => {
        // Ask before leaving with unsaved changes.
        if (state.dirty) event.preventDefault();
    });

    // Notifications
    aceElement.addEventListener("click", (event) => {
        setNotification("edited");
    });
    runButton.addEventListener("click", (event) => {
        setNotification("running");
    });
    stopButton.addEventListener("click", (event) => {
        setNotification("stopped");
    });

    load();
}

main();
