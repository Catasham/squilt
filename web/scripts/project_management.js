// Loading, saving and editing project data.
import { state, STAGE } from "/scripts/state.js";

export const PROJECT_PATH = "/project-data";
export const ASSET_PATH = "/project/assets";

// Names actors can't use because scripts need them for something else.
const RESERVED_NAMES = new Set([
    // Python keywords
    "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class",
    "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global",
    "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise",
    "return", "try", "while", "with", "yield", "match", "case",
    // Squilt globals (see web/lib/squilt.py)
    "Actor", "WIDTH", "HEIGHT", "math", "random", "instant", "key_pressed", "mouse_x", "mouse_y",
    "mouse_position", "mouse_down", "broadcast", "wait", "timer", "reset_timer",
    "delta_time", "pick_random", "set_background", "stop", "get_actor", "all_actors",
    "stop_all_sounds", "draw_line", "draw_rect", "draw_circle", "draw_text", "clear_drawing",
    "on_start", "loop", "on_click", "on_key_down", "on_key_up", "on_mouse_down",
    "on_mouse_up", "on_message", "on_clone_start",
    // common builtins
    "print", "input", "len", "range", "int", "float", "str", "list", "dict", "set", "tuple",
    "type", "object", "self", "min", "max", "abs", "round", "sum", "open", "id", "super",
]);

// ---- base64 code storage (UTF-8 safe) -------------------------------------
export function encodeCode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

export function decodeCode(encoded) {
    if (!encoded) return "";
    try {
        const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    } catch (error) {
        console.error("Could not decode code", error);
        return "";
    }
}

// ---- server ---------------------------------------------------------------
export async function fetchProject() {
    const response = await fetch(PROJECT_PATH, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return normalizeProject(await response.json());
}

export async function uploadProject(project) {
    const response = await fetch(PROJECT_PATH, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(project),
    });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return response.json();
}

export async function uploadAsset(file) {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(ASSET_PATH, { method: "POST", body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP error! status: ${response.status}`);
    return data; // { file, name }
}

export function assetUrl(file) {
    return `${ASSET_PATH}/${encodeURIComponent(file)}`;
}

// Fill in anything older project files are missing.
export function normalizeProject(project) {
    project.name ??= "My Project";
    project["project-type"] ??= "2d";
    project["main-script"] ??= { code: "" };
    project.actors ??= {};
    let layer = 0;
    for (const actor of Object.values(project.actors)) {
        actor.x ??= 240;
        actor.y ??= 180;
        actor.direction ??= 90;
        actor.scale ??= 1;
        actor.visible ??= true;
        actor["costume-number"] ??= 0;
        actor.layer ??= actor.hierchy ?? layer;
        delete actor.hierchy;
        actor.code ??= "";
        actor.costumes ??= {};
        actor.sounds ??= {};
        layer++;
    }
    if (!(project["selected-actor"] in project.actors)) project["selected-actor"] = STAGE;
    return project;
}

// ---- actors ---------------------------------------------------------------
// Returns an error message, or null if `name` can be used for an actor.
export function validateActorName(name, currentName = null) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        return "Actor names can only use letters, numbers and _, and can't start with a number.";
    }
    if (RESERVED_NAMES.has(name)) return `"${name}" is already used by Python or Squilt.`;
    if (name !== currentName && name in state.project.actors) return `There is already an actor called "${name}".`;
    return null;
}

export function uniqueActorName(base = "actor") {
    let i = 1;
    let name = base;
    while (name in state.project.actors || RESERVED_NAMES.has(name)) name = `${base}${++i}`;
    return name;
}

export function addActor(name, code) {
    const layers = Object.values(state.project.actors).map((a) => a.layer);
    state.project.actors[name] = {
        x: 240 + Math.round(Math.random() * 120 - 60),
        y: 180 + Math.round(Math.random() * 80 - 40),
        direction: 90,
        scale: 1,
        visible: true,
        "costume-number": 0,
        layer: layers.length ? Math.max(...layers) + 1 : 0,
        code: encodeCode(code),
        costumes: {},
        sounds: {},
    };
}

// Rename keeping the actor's position in the list.
export function renameActor(oldName, newName) {
    const renamed = {};
    for (const [name, data] of Object.entries(state.project.actors)) {
        renamed[name === oldName ? newName : name] = data;
    }
    state.project.actors = renamed;
    if (state.project["selected-actor"] === oldName) state.project["selected-actor"] = newName;
}

export function deleteActor(name) {
    delete state.project.actors[name];
}

export function costumeUrl(actor) {
    const files = Object.values(actor.costumes || {});
    if (!files.length) return "";
    const index = Math.min(actor["costume-number"] || 0, files.length - 1);
    return assetUrl(files[index]);
}

// Everything the Python engine needs to run the project, with code decoded.
export function buildRunPayload(project) {
    return {
        stage: { code: decodeCode(project["main-script"].code) },
        actors: Object.entries(project.actors).map(([name, a]) => ({
            name,
            x: a.x,
            y: a.y,
            direction: a.direction,
            scale: a.scale,
            visible: a.visible,
            layer: a.layer,
            costume: a["costume-number"],
            code: decodeCode(a.code),
            costumes: Object.entries(a.costumes).map(([n, file]) => ({ name: n, url: assetUrl(file) })),
            sounds: Object.entries(a.sounds).map(([n, file]) => ({ name: n, url: assetUrl(file) })),
        })),
    };
}
