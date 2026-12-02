"""Squilt development server.

Serves the editor (web/), the current project (project/) and its assets.
This is a local demo server and is NOT intended for deployment.
"""
import json
import os
import re
import uuid

from flask import Flask, abort, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
PROJECT_DIR = os.path.join(BASE_DIR, "project")
PROJECT_FILE = os.path.join(PROJECT_DIR, "project-data.json")
ASSETS_DIR = os.path.join(PROJECT_DIR, "assets")
TEMPLATE_DIR = os.path.join(WEB_DIR, "default", "default-project-template")

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp",  # costumes
    ".mp3", ".wav", ".ogg", ".m4a", ".webm",                     # sounds
}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024  # 16 MB uploads

# Static folders of the editor that may be requested by the browser.
STATIC_FOLDERS = {
    "scripts": "text/javascript",
    "styles": "text/css",
    "lib": "text/plain",
    "workspace": "application/json",
    "images": None,
    "assets": None,
    "default": None,
}


def _send_web_file(folder, path):
    if folder not in STATIC_FOLDERS:
        abort(404)
    response = send_from_directory(os.path.join(WEB_DIR, folder), path, max_age=0)
    mimetype = STATIC_FOLDERS[folder]
    if mimetype and path.endswith((".js", ".css", ".py", ".json")):
        response.mimetype = mimetype
    return response


# Editor page
@app.route("/")
def index_page():
    return send_from_directory(os.path.join(WEB_DIR, "pages"), "index.html", max_age=0)


@app.route("/<folder>/<path:path>")
def web_file(folder, path):
    return _send_web_file(folder, path)


# Project data
def _ensure_project():
    """Create the project from the default template if it doesn't exist yet."""
    os.makedirs(ASSETS_DIR, exist_ok=True)
    if os.path.exists(PROJECT_FILE):
        return
    with open(os.path.join(TEMPLATE_DIR, "project-data.json"), "r", encoding="utf-8") as f:
        template = json.load(f)
    for name in os.listdir(TEMPLATE_DIR):
        if name != "project-data.json":
            with open(os.path.join(TEMPLATE_DIR, name), "rb") as src, \
                    open(os.path.join(ASSETS_DIR, name), "wb") as dst:
                dst.write(src.read())
    _write_project(template)


def _write_project(data):
    tmp_path = PROJECT_FILE + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp_path, PROJECT_FILE)


@app.route("/project-data", methods=["GET"])
def send_project_data():
    _ensure_project()
    with open(PROJECT_FILE, "r", encoding="utf-8") as f:
        return jsonify(json.load(f))


@app.route("/project-data", methods=["PUT"])
def update_project_data():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or "actors" not in data:
        return jsonify({"updated": False, "error": "Invalid project data"}), 400
    _write_project(data)
    print("Saved project")
    return jsonify({"updated": True}), 201


# Project assets (costumes and sounds)
@app.route("/project/assets/<path:filename>", methods=["GET"])
def project_asset(filename):
    return send_from_directory(ASSETS_DIR, filename, max_age=0)


@app.route("/project/assets", methods=["POST"])
def upload_asset():
    file = request.files.get("file")
    if file is None or not file.filename:
        return jsonify({"error": "No file uploaded"}), 400

    stem, ext = os.path.splitext(os.path.basename(file.filename))
    ext = ext.lower()
    if ext not in ALLOWED_EXTENSIONS:
        return jsonify({"error": f"File type '{ext}' is not supported"}), 400

    safe_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_") or "asset"
    filename = f"{safe_stem}-{uuid.uuid4().hex[:8]}{ext}"
    os.makedirs(ASSETS_DIR, exist_ok=True)
    file.save(os.path.join(ASSETS_DIR, filename))
    return jsonify({"file": filename, "name": safe_stem}), 201


if __name__ == "__main__":
    _ensure_project()
    app.run(debug=True)
