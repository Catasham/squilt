import { loadToolbox } from "/scripts/workspace/toolbox.js";
import { renderAssets } from "/scripts/workspace/assets.js";

// Code / Costumes / Sounds tabs above the toolbox.
function setupTabs() {
    const headers = document.querySelectorAll(".toolbox-header");
    const panels = document.querySelectorAll(".toolbox-panel");
    headers.forEach((header) => {
        header.addEventListener("click", () => {
            headers.forEach((h) => h.classList.toggle("toolbox-header-selected", h === header));
            panels.forEach((p) => p.classList.toggle("active", p.id === header.dataset.panel));
            renderAssets();
        });
    });
}

export function loadWorkspace() {
    setupTabs();
    loadToolbox();
}
