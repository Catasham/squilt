// Code toolbox: categories of snippets you can click or drag into the editor.
import { insertSnippet } from "/scripts/project/project_code.js";

const TOOLBOX_URL = "/workspace/toolbox.json";

// Replace <name> placeholders with their default values.
function fillVariables(text, variables = {}) {
    return text.replace(/<(\w+)>/g, (match, key) => (key in variables ? variables[key] : match));
}

function createItem(item) {
    const code = fillVariables(item.code, item.variables);
    const element = document.createElement("div");
    element.className = "toolbox-insert-code noselect";
    element.draggable = true;

    const title = document.createElement("span");
    title.className = "toolbox-item-title";
    title.textContent = fillVariables(item.title, item.variables);
    element.appendChild(title);

    const preview = document.createElement("code");
    preview.className = "toolbox-item-code";
    preview.textContent = code.split("\n")[0];
    element.appendChild(preview);

    if (item.description) element.title = item.description;

    element.addEventListener("click", () => insertSnippet(code, item.inline));
    element.addEventListener("dragstart", (event) => {
        event.dataTransfer.setData("text/plain", code);
        event.dataTransfer.effectAllowed = "copy";
    });
    return element;
}

function addCategories(toolboxJson) {
    const toolbox = document.getElementById("toolbox-code-container");
    toolbox.replaceChildren();

    for (const category of Object.values(toolboxJson.categories)) {
        const items = Object.values(category.items || {});
        if (!items.length) continue;

        const categoryDiv = document.createElement("div");
        categoryDiv.id = `toolbox-code-category-${category.id}`;
        categoryDiv.className = "toolbox-code-category";
        categoryDiv.style.setProperty("--category-color", `#${category.color}`);

        const header = document.createElement("p");
        header.className = "toolbox-code-category-header noselect";
        header.innerHTML = '<i class="fa-solid fa-chevron-right"></i>';
        header.append(category.title);

        const content = document.createElement("div");
        content.className = "toolbox-code-category-content";
        for (const item of items) content.appendChild(createItem(item));

        header.addEventListener("click", () => categoryDiv.classList.toggle("open"));

        categoryDiv.append(header, content);
        toolbox.appendChild(categoryDiv);
    }
    // Start with Events open so new users see where to begin.
    toolbox.querySelector(".toolbox-code-category")?.classList.add("open");
}

export async function loadToolbox() {
    try {
        const response = await fetch(TOOLBOX_URL);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        addCategories(await response.json());
    } catch (error) {
        console.error("Error loading toolbox:", error);
    }
}
