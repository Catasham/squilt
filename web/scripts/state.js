// Shared editor state and a tiny event bus so modules can react to changes.
export const STAGE = "__stage__";

export const state = {
    project: null,       // project JSON (code is stored base64-encoded)
    selected: STAGE,     // STAGE or an actor name
    running: false,
    dirty: false,        // unsaved changes
};

const listeners = new Map();

export function on(event, callback) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(callback);
}

export function emit(event, data) {
    for (const callback of listeners.get(event) || []) callback(data);
}

// Something changed that should be saved (and maybe redrawn).
export function markDirty() {
    state.dirty = true;
    emit("dirty");
}
