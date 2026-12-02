// Costumes and Sounds tabs for the selected actor.
import { state, STAGE, emit, on, markDirty } from "/scripts/state.js";
import { uploadAsset, assetUrl } from "/scripts/project_management.js";
import { insertSnippet } from "/scripts/project/project_code.js";

const costumesTab = document.getElementById("toolbox-costumes-container");
const soundsTab = document.getElementById("toolbox-sounds-container");

function uniqueKey(collection, base) {
    let name = base;
    let i = 2;
    while (name in collection) name = `${base}${i++}`;
    return name;
}

function renameKey(collection, oldKey, newKey) {
    const result = {};
    for (const [k, v] of Object.entries(collection)) result[k === oldKey ? newKey : k] = v;
    return result;
}

function uploadButton(label, accept, onFiles) {
    const wrap = document.createElement("label");
    wrap.className = "asset-upload noselect";
    wrap.innerHTML = `<i class="fa-solid fa-upload"></i> ${label}`;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.addEventListener("change", async () => {
        const files = [...input.files];
        input.value = "";
        wrap.classList.add("busy");
        try {
            await onFiles(files);
        } catch (error) {
            alert(`Upload failed: ${error.message}`);
        }
        wrap.classList.remove("busy");
    });
    wrap.appendChild(input);
    return wrap;
}

function nameInput(value, onRename) {
    const input = document.createElement("input");
    input.className = "asset-name";
    input.value = value;
    input.spellcheck = false;
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("change", () => {
        const next = input.value.trim();
        if (!next || !onRename(next)) input.value = value;
    });
    return input;
}

function emptyMessage(text) {
    const p = document.createElement("p");
    p.className = "asset-empty";
    p.textContent = text;
    return p;
}

function renderCostumes() {
    costumesTab.replaceChildren();
    if (state.selected === STAGE) {
        costumesTab.appendChild(emptyMessage("The stage has no costumes. Use set_background(\"skyblue\") in a script to color it."));
        return;
    }
    const actorName = state.selected;
    const actor = state.project.actors[actorName];

    costumesTab.appendChild(uploadButton("Upload costume", "image/*", async (files) => {
        for (const file of files) {
            const { file: stored, name } = await uploadAsset(file);
            actor.costumes[uniqueKey(actor.costumes, name)] = stored;
        }
        markDirty();
        emit("project-changed");
    }));

    const entries = Object.entries(actor.costumes);
    if (!entries.length) {
        costumesTab.appendChild(emptyMessage(`${actorName} has no costumes yet, so it is drawn as a colored square.`));
        return;
    }

    const list = document.createElement("div");
    list.className = "asset-list";
    entries.forEach(([costumeName, file], index) => {
        const card = document.createElement("div");
        card.className = "asset-card";
        if (index === actor["costume-number"]) card.classList.add("selected");
        card.title = "Click to make this the starting costume";

        const img = document.createElement("img");
        img.src = assetUrl(file);
        img.alt = costumeName;

        const number = document.createElement("span");
        number.className = "asset-number";
        number.textContent = index;

        const input = nameInput(costumeName, (next) => {
            if (next in actor.costumes) return false;
            actor.costumes = renameKey(actor.costumes, costumeName, next);
            markDirty();
            emit("project-changed");
            return true;
        });

        const remove = document.createElement("button");
        remove.className = "asset-delete";
        remove.title = "Remove costume";
        remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        remove.addEventListener("click", (e) => {
            e.stopPropagation();
            delete actor.costumes[costumeName];
            const count = Object.keys(actor.costumes).length;
            actor["costume-number"] = Math.min(actor["costume-number"], Math.max(count - 1, 0));
            markDirty();
            emit("project-changed");
        });

        card.addEventListener("click", () => {
            actor["costume-number"] = index;
            markDirty();
            emit("project-changed");
        });
        card.addEventListener("dblclick", () => insertSnippet(`self.switch_costume("${costumeName}")`));

        card.append(number, img, input, remove);
        list.appendChild(card);
    });
    costumesTab.appendChild(list);
}

function renderSounds() {
    soundsTab.replaceChildren();
    if (state.selected === STAGE) {
        soundsTab.appendChild(emptyMessage("Select an actor to add sounds to it."));
        return;
    }
    const actorName = state.selected;
    const actor = state.project.actors[actorName];

    soundsTab.appendChild(uploadButton("Upload sound", "audio/*", async (files) => {
        for (const file of files) {
            const { file: stored, name } = await uploadAsset(file);
            actor.sounds[uniqueKey(actor.sounds, name)] = stored;
        }
        markDirty();
        emit("project-changed");
    }));

    const entries = Object.entries(actor.sounds);
    if (!entries.length) {
        soundsTab.appendChild(emptyMessage(`${actorName} has no sounds yet.`));
        return;
    }

    const list = document.createElement("div");
    list.className = "asset-list sound-list";
    for (const [soundName, file] of entries) {
        const row = document.createElement("div");
        row.className = "asset-card sound-card";
        row.title = "Double-click to insert play_sound() into the code";

        const play = document.createElement("button");
        play.className = "asset-play";
        play.title = "Preview";
        play.innerHTML = '<i class="fa-solid fa-play"></i>';
        play.addEventListener("click", (e) => {
            e.stopPropagation();
            new Audio(assetUrl(file)).play();
        });

        const input = nameInput(soundName, (next) => {
            if (next in actor.sounds) return false;
            actor.sounds = renameKey(actor.sounds, soundName, next);
            markDirty();
            emit("project-changed");
            return true;
        });

        const remove = document.createElement("button");
        remove.className = "asset-delete";
        remove.title = "Remove sound";
        remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        remove.addEventListener("click", (e) => {
            e.stopPropagation();
            delete actor.sounds[soundName];
            markDirty();
            emit("project-changed");
        });

        row.addEventListener("dblclick", () => insertSnippet(`self.play_sound("${soundName}")`));
        row.append(play, input, remove);
        list.appendChild(row);
    }
    soundsTab.appendChild(list);
}

export function renderAssets() {
    if (!state.project) return;
    renderCostumes();
    renderSounds();
}

on("selection-changed", renderAssets);
on("project-changed", renderAssets);
