// Actor list (bottom right) and the info bar for the selected actor.
import { state, STAGE, emit, on, markDirty } from "/scripts/state.js";
import {
    addActor, renameActor, deleteActor, validateActorName, uniqueActorName, costumeUrl,
} from "/scripts/project_management.js";
import { showCode, addSession, renameSession, deleteSession, syncCodeToProject } from "/scripts/project/project_code.js";

const container = document.getElementById("actor-collection-container");
const info = document.getElementById("actor-info");

// Fallback if /default/default-actor-code.py can't be loaded.
let defaultActorCode = "@on_start\ndef start(self):\n    pass\n\n@loop\ndef update(self):\n    pass\n";
fetch("/default/default-actor-code.py")
    .then((r) => (r.ok ? r.text() : Promise.reject()))
    .then((text) => (defaultActorCode = text))
    .catch(() => {});

export function selectActor(name) {
    state.selected = name;
    state.project["selected-actor"] = name;
    showCode(name);
    renderActorList();
    renderActorInfo();
    emit("selection-changed", name);
}

function tile(label, imageUrl, selected, onClick, extraClass = "") {
    const div = document.createElement("div");
    div.className = `actor-container actor ${extraClass}`;
    if (selected) div.classList.add("actor-selected");

    const thumb = document.createElement("div");
    thumb.className = "actor-image";
    if (imageUrl) {
        const img = document.createElement("img");
        img.src = imageUrl;
        img.alt = "";
        thumb.appendChild(img);
    } else {
        thumb.textContent = label.charAt(0).toUpperCase();
        thumb.classList.add("actor-image-placeholder");
    }

    const text = document.createElement("p");
    text.className = "actor-label";
    text.textContent = label;
    text.title = label;

    div.append(thumb, text);
    div.addEventListener("click", onClick);
    return div;
}

export function renderActorList() {
    container.replaceChildren();

    const stage = tile("Stage", "", state.selected === STAGE, () => selectActor(STAGE), "stage-tile");
    stage.querySelector(".actor-image").innerHTML = '<i class="fa-solid fa-panorama"></i>';
    stage.title = "Stage script: global variables and functions every actor can use";
    container.appendChild(stage);

    for (const [name, actor] of Object.entries(state.project.actors)) {
        container.appendChild(tile(name, costumeUrl(actor), state.selected === name, () => selectActor(name)));
    }

    const add = document.createElement("div");
    add.className = "actor-container add-actor noselect";
    add.title = "Add actor";
    add.innerHTML = '<i class="fa-solid fa-plus"></i><p class="actor-label">Add actor</p>';
    add.addEventListener("click", () => {
        const name = uniqueActorName("actor");
        addActor(name, defaultActorCode);
        addSession(name, defaultActorCode);
        markDirty();
        selectActor(name);
        emit("project-changed");
    });
    container.appendChild(add);
}

function numberField(label, key, actor, step = 1) {
    const wrap = document.createElement("label");
    wrap.className = "info-field";
    wrap.textContent = label;
    const input = document.createElement("input");
    input.type = "number";
    input.step = step;
    input.value = actor[key];
    input.addEventListener("change", () => {
        const value = parseFloat(input.value);
        if (Number.isNaN(value)) {
            input.value = actor[key];
            return;
        }
        actor[key] = value;
        markDirty();
        emit("project-changed");
    });
    wrap.appendChild(input);
    return wrap;
}

export function renderActorInfo() {
    info.replaceChildren();
    if (state.selected === STAGE) {
        info.innerHTML = '<span class="info-title"><i class="fa-solid fa-panorama"></i> Stage</span>' +
            '<span class="info-hint">Variables and functions defined here can be used by every actor.</span>';
        return;
    }
    const name = state.selected;
    const actor = state.project.actors[name];
    if (!actor) return;

    const nameInput = document.createElement("input");
    nameInput.className = "info-name";
    nameInput.value = name;
    nameInput.title = "Actor name (other actors use this name to talk to it)";
    nameInput.spellcheck = false;
    nameInput.addEventListener("change", () => {
        const newName = nameInput.value.trim();
        if (newName === name) return;
        const error = validateActorName(newName, name);
        if (error) {
            alert(error);
            nameInput.value = name;
            return;
        }
        syncCodeToProject();
        renameActor(name, newName);
        renameSession(name, newName);
        markDirty();
        selectActor(newName);
        emit("project-changed");
    });

    const visible = document.createElement("label");
    visible.className = "info-field";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = actor.visible;
    checkbox.addEventListener("change", () => {
        actor.visible = checkbox.checked;
        markDirty();
        emit("project-changed");
    });
    visible.append(checkbox, "Show");

    const remove = document.createElement("button");
    remove.className = "info-delete";
    remove.title = "Delete actor";
    remove.innerHTML = '<i class="fa-solid fa-trash"></i>';
    remove.addEventListener("click", () => {
        if (!confirm(`Delete the actor "${name}" and its code?`)) return;
        deleteActor(name);
        deleteSession(name);
        markDirty();
        selectActor(STAGE);
        emit("project-changed");
    });

    info.append(
        nameInput,
        numberField("x", "x", actor),
        numberField("y", "y", actor),
        numberField("direction", "direction", actor, 15),
        numberField("size", "scale", actor, 0.1),
        visible,
        remove,
    );
}

// Keep the info bar's x/y in sync when actors are dragged on the stage.
on("actor-moved", () => renderActorInfo());
on("project-changed", () => renderActorList());
