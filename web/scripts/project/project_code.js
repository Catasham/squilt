// One Ace edit session per actor (and one for the stage), so each script keeps
// its own undo history and cursor position while you switch between actors.
import { state, STAGE, markDirty } from "/scripts/state.js";
import { encodeCode, decodeCode } from "/scripts/project_management.js";

const editor = window.editor;
const sessions = new Map();

function createSession(code) {
    const session = ace.createEditSession(code, "ace/mode/python");
    session.setTabSize(4);
    session.setUseSoftTabs(true);
    session.on("change", () => markDirty());
    return session;
}

function codeFor(name) {
    if (name === STAGE) return decodeCode(state.project["main-script"].code);
    return decodeCode(state.project.actors[name].code);
}

// Build fresh sessions from the project (after loading it).
export function loadAllCode() {
    sessions.clear();
    sessions.set(STAGE, createSession(codeFor(STAGE)));
    for (const name of Object.keys(state.project.actors)) {
        sessions.set(name, createSession(codeFor(name)));
    }
}

export function addSession(name, code) {
    sessions.set(name, createSession(code));
}

export function renameSession(oldName, newName) {
    sessions.set(newName, sessions.get(oldName));
    sessions.delete(oldName);
}

export function deleteSession(name) {
    sessions.delete(name);
}

export function showCode(name) {
    if (!sessions.has(name)) sessions.set(name, createSession(codeFor(name)));
    editor.setSession(sessions.get(name));
    editor.setReadOnly(false);
}

// Copy all editor sessions back into the project JSON.
export function syncCodeToProject() {
    for (const [name, session] of sessions) {
        const encoded = encodeCode(session.getValue());
        if (name === STAGE) state.project["main-script"].code = encoded;
        else if (state.project.actors[name]) state.project.actors[name].code = encoded;
    }
}

// Insert a toolbox snippet at the cursor, matching the current indentation.
export function insertSnippet(code, inline = false) {
    // Stage functions have no `self`.
    if (state.selected === STAGE) code = code.replace(/\(self, /g, "(").replace(/\(self\)/g, "()");
    const pos = editor.getCursorPosition();
    const line = editor.session.getLine(pos.row);
    const indent = line.match(/^\s*/)[0];
    const beforeCursor = line.slice(0, pos.column);
    let text = code.split("\n").map((l, i) => (i === 0 ? l : indent + l)).join("\n");

    // Statements go on their own line; expressions are inserted in place.
    if (!inline && beforeCursor.trim() !== "") {
        const afterCursor = line.slice(pos.column);
        if (afterCursor.trim() === "") {
            editor.navigateLineEnd();
        }
        text = "\n" + indent + text;
    }
    editor.session.insert(editor.getCursorPosition(), text);
    editor.focus();
}
