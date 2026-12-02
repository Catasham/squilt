// The stage canvas: shows a preview of the actors while the project is stopped
// (drag them to set their starting positions) and forwards mouse/keyboard
// input to the Python engine while it is running.
import { state, STAGE, on, emit, markDirty } from "/scripts/state.js";
import { costumeUrl } from "/scripts/project_management.js";
import { selectActor } from "/scripts/project/actors.js";

const canvas = document.getElementById("canvas-output");
const renderer = window.SquiltRenderer;
const engine = () => window.SquiltEngine;

// ---- preview while stopped ------------------------------------------------
function sortedActors() {
    return Object.entries(state.project.actors).sort((a, b) => a[1].layer - b[1].layer);
}

export function renderPreview() {
    if (state.running || !state.project) return;
    renderer.begin("#ffffff");
    for (const [name, actor] of sortedActors()) {
        const url = costumeUrl(actor);
        const alpha = actor.visible ? 1 : 0.3;
        renderer.drawActor(url, actor.x, actor.y, actor.direction - 90, actor.scale, alpha, false, name);
        if (name === state.selected) drawSelection(url, actor);
    }
}

function drawSelection(url, actor) {
    const ctx = renderer.ctx;
    const w = renderer.imageWidth(url) * actor.scale;
    const h = renderer.imageHeight(url) * actor.scale;
    ctx.save();
    ctx.strokeStyle = "#7d5fb0";
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(actor.x - w / 2 - 3, actor.y - h / 2 - 3, w + 6, h + 6);
    ctx.restore();
}

function actorAt(x, y) {
    const actors = sortedActors().reverse();
    for (const [name, actor] of actors) {
        const url = costumeUrl(actor);
        const w = renderer.imageWidth(url) * actor.scale;
        const h = renderer.imageHeight(url) * actor.scale;
        if (Math.abs(x - actor.x) <= w / 2 && Math.abs(y - actor.y) <= h / 2) return name;
    }
    return null;
}

// ---- input ----------------------------------------------------------------
// Canvas coordinates, whatever size the canvas is displayed at.
function stagePoint(event) {
    const rect = canvas.getBoundingClientRect();
    return [
        Math.round(((event.clientX - rect.left) / rect.width) * renderer.width),
        Math.round(((event.clientY - rect.top) / rect.height) * renderer.height),
    ];
}

const KEY_NAMES = {
    " ": "space", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    Enter: "enter", Escape: "escape", Backspace: "backspace", Tab: "tab", Shift: "shift",
    Control: "ctrl", Alt: "alt", Meta: "meta", Delete: "delete",
};

export function keyName(event) {
    return KEY_NAMES[event.key] || event.key.toLowerCase();
}

function isTyping(event) {
    const target = event.target;
    return target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
}

let drag = null;

function setupInput() {
    canvas.addEventListener("pointerdown", (event) => {
        const [x, y] = stagePoint(event);
        canvas.focus();
        if (state.running) {
            canvas.setPointerCapture(event.pointerId);
            engine().mouseDown(x, y);
            return;
        }
        const name = actorAt(x, y);
        if (name) {
            const actor = state.project.actors[name];
            drag = { name, dx: actor.x - x, dy: actor.y - y, moved: false };
            canvas.setPointerCapture(event.pointerId);
            if (state.selected !== name) selectActor(name);
        }
    });

    canvas.addEventListener("pointermove", (event) => {
        const [x, y] = stagePoint(event);
        if (state.running) {
            engine().mouseMove(x, y);
            return;
        }
        if (drag) {
            const actor = state.project.actors[drag.name];
            actor.x = Math.round(x + drag.dx);
            actor.y = Math.round(y + drag.dy);
            drag.moved = true;
            renderPreview();
        }
        canvas.style.cursor = actorAt(x, y) ? "grab" : "default";
    });

    canvas.addEventListener("pointerup", (event) => {
        const [x, y] = stagePoint(event);
        if (state.running) {
            engine().mouseUp(x, y);
            return;
        }
        if (drag && drag.moved) {
            markDirty();
            emit("actor-moved", drag.name);
        }
        drag = null;
    });

    // Keys go to the project unless you're typing in the editor or a text box.
    document.addEventListener("keydown", (event) => {
        if (!state.running || isTyping(event) || event.ctrlKey || event.metaKey) return;
        if (["space", "up", "down", "left", "right"].includes(keyName(event))) event.preventDefault();
        engine().keyDown(keyName(event));
    });
    document.addEventListener("keyup", (event) => {
        if (!state.running) return;
        engine().keyUp(keyName(event));
    });
    // Release held keys if the window loses focus, so actors don't keep moving.
    window.addEventListener("blur", () => {
        if (!state.running) return;
        for (const key of Object.values(KEY_NAMES)) engine().keyUp(key);
    });
}

// ---- stage size buttons ---------------------------------------------------
function setupSizeButtons() {
    document.getElementById("shrink-screen").addEventListener("click", () => {
        document.body.classList.toggle("small-stage");
    });
    document.getElementById("expand-screen").addEventListener("click", enterFullscreen);
    document.getElementById("exit-fullscreen").addEventListener("click", exitFullscreen);
    // Esc leaves the window-filling fallback (real fullscreen handles Esc itself).
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && document.body.classList.contains("stage-maximized")) exitFullscreen();
    });
}

// Real fullscreen when the browser allows it; otherwise (or if the browser
// never answers, as some embedded browsers do) the stage fills the window.
function enterFullscreen() {
    const container = document.querySelector(".canvas-output-container");
    const fallback = setTimeout(() => {
        if (!document.fullscreenElement) document.body.classList.add("stage-maximized");
    }, 500);
    if (!container.requestFullscreen) return;
    container.requestFullscreen().catch(() => {}).finally(() => {
        if (document.fullscreenElement) clearTimeout(fallback);
    });
    canvas.focus();
}

function exitFullscreen() {
    document.body.classList.remove("stage-maximized");
    if (document.fullscreenElement) document.exitFullscreen();
    canvas.focus();
}

export function setupStage() {
    canvas.tabIndex = 0;
    setupInput();
    setupSizeButtons();
    renderer.onImageLoaded = () => renderPreview();
    // Resizing clears the canvas; a running project redraws on its next frame.
    renderer.onResize = () => renderPreview();
    on("project-changed", renderPreview);
    on("selection-changed", renderPreview);

    // Stop context menu
    canvas.addEventListener('contextmenu', (event) => {
        event.preventDefault();
    });
}
