// Stage renderer. Loaded as a classic script so it exists before Brython
// starts the Python engine (web/lib/squilt.py), which draws through it.
(function () {
    const PLACEHOLDER_SIZE = 60;
    const PLACEHOLDER_COLORS = ["#6c5ce7", "#00a884", "#e17055", "#0984e3", "#d63384", "#e0a800"];

    class SquiltRenderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext("2d");
            // Logical stage size. Scripts always use these coordinates; the
            // canvas's real pixel size follows its size on screen (see setResolution).
            this.width = canvas.width;
            this.height = canvas.height;
            this.resolution = 1;
            this.images = new Map();
            this.sounds = new Set();
            this.pen = document.createElement("canvas");
            this.pen.width = this.width;
            this.pen.height = this.height;
            this.penCtx = this.pen.getContext("2d");
            this.onImageLoaded = null;
            this.onResize = null;
            this._watchSize();
        }

        // ---- resolution ---------------------------------------------------
        // Draw at the canvas's displayed size (times the screen's pixel ratio)
        // so the stage stays sharp when small, large or fullscreen.
        _watchSize() {
            const update = () => {
                const shown = this.canvas.clientWidth || this.width;
                const ratio = (shown / this.width) * (window.devicePixelRatio || 1);
                // round to quarter steps so tiny size changes don't trigger redraws
                this.setResolution(Math.min(Math.max(Math.ceil(ratio * 4) / 4, 1), 6));
            };
            new ResizeObserver(update).observe(this.canvas);
            window.addEventListener("resize", update);
            document.addEventListener("fullscreenchange", () => requestAnimationFrame(update));
            window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
                .addEventListener?.("change", update);
            update();
        }

        setResolution(scale) {
            if (scale === this.resolution) return;
            this.resolution = scale;
            const w = Math.round(this.width * scale);
            const h = Math.round(this.height * scale);
            this.canvas.width = w;
            this.canvas.height = h;

            // keep what's been drawn with the pen, scaled to the new size
            const pen = document.createElement("canvas");
            pen.width = w;
            pen.height = h;
            const penCtx = pen.getContext("2d");
            penCtx.imageSmoothingQuality = "high";
            penCtx.drawImage(this.pen, 0, 0, w, h);
            penCtx.setTransform(scale, 0, 0, scale, 0, 0);
            this.pen = pen;
            this.penCtx = penCtx;

            this.onResize && this.onResize();
        }

        // ---- images -------------------------------------------------------
        image(url) {
            if (!url) return null;
            let img = this.images.get(url);
            if (!img) {
                img = new Image();
                img.onload = () => this.onImageLoaded && this.onImageLoaded(url);
                img.src = url;
                this.images.set(url, img);
            }
            return img;
        }

        preload(urls) {
            return Promise.all(urls.map((url) => {
                const img = this.image(url);
                if (!img || img.complete) return Promise.resolve();
                return new Promise((resolve) => {
                    img.addEventListener("load", resolve, { once: true });
                    img.addEventListener("error", resolve, { once: true });
                });
            }));
        }

        _ready(img) {
            return img && img.complete && img.naturalWidth > 0;
        }

        imageWidth(url) {
            const img = this.image(url);
            return this._ready(img) ? img.naturalWidth : PLACEHOLDER_SIZE;
        }

        imageHeight(url) {
            const img = this.image(url);
            return this._ready(img) ? img.naturalHeight : PLACEHOLDER_SIZE;
        }

        // ---- frame --------------------------------------------------------
        reset() {
            this.penClear();
            this.stopSounds();
        }

        begin(background) {
            const ctx = this.ctx;
            const s = this.resolution;
            ctx.setTransform(s, 0, 0, s, 0, 0);
            ctx.globalAlpha = 1;
            ctx.imageSmoothingQuality = "high";
            ctx.fillStyle = background || "#ffffff";
            ctx.fillRect(0, 0, this.width, this.height);
            ctx.drawImage(this.pen, 0, 0, this.width, this.height);
        }

        _drawActorOn(ctx, url, x, y, angle, scale, alpha, flip, name) {
            const img = this.image(url);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(x, y);
            ctx.rotate((angle * Math.PI) / 180);
            ctx.scale(flip ? -scale : scale, scale);
            if (this._ready(img)) {
                ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
            } else {
                this._placeholder(ctx, name || "?");
            }
            ctx.restore();
        }

        _placeholder(ctx, name) {
            const s = PLACEHOLDER_SIZE;
            let hash = 0;
            for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
            ctx.fillStyle = PLACEHOLDER_COLORS[hash % PLACEHOLDER_COLORS.length];
            ctx.beginPath();
            ctx.roundRect(-s / 2, -s / 2, s, s, 12);
            ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.font = "bold 28px Lato, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(name.charAt(0).toUpperCase(), 0, 2);
        }

        drawActor(url, x, y, angle, scale, alpha, flip, name) {
            this._drawActorOn(this.ctx, url, x, y, angle, scale, alpha, flip, name);
        }

        drawSpeech(x, top, text) {
            const ctx = this.ctx;
            ctx.save();
            ctx.font = "14px Lato, sans-serif";
            const lines = this._wrap(ctx, String(text), 160);
            const lineHeight = 17;
            const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
            const h = lines.length * lineHeight + 14;
            let bx = Math.min(Math.max(x + 10, 2), this.width - w - 2);
            let by = Math.max(top - h - 14, 2);
            ctx.fillStyle = "#fff";
            ctx.strokeStyle = "#8a83a8";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(bx, by, w, h, 10);
            ctx.fill();
            ctx.stroke();
            // tail
            const tx = Math.min(Math.max(x + 18, bx + 12), bx + w - 12);
            ctx.beginPath();
            ctx.moveTo(tx, by + h - 1);
            ctx.lineTo(tx - 6, by + h + 10);
            ctx.lineTo(tx + 8, by + h - 1);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(tx, by + h);
            ctx.lineTo(tx - 6, by + h + 10);
            ctx.lineTo(tx + 8, by + h);
            ctx.stroke();
            ctx.fillStyle = "#222";
            ctx.textBaseline = "top";
            lines.forEach((line, i) => ctx.fillText(line, bx + 10, by + 7 + i * lineHeight));
            ctx.restore();
        }

        _wrap(ctx, text, maxWidth) {
            const out = [];
            for (const paragraph of text.split("\n")) {
                let line = "";
                for (const word of paragraph.split(" ")) {
                    const test = line ? line + " " + word : word;
                    if (ctx.measureText(test).width > maxWidth && line) {
                        out.push(line);
                        line = word;
                    } else {
                        line = test;
                    }
                }
                out.push(line);
            }
            return out;
        }

        // ---- pen layer ----------------------------------------------------
        penLine(x1, y1, x2, y2, color, size) {
            const ctx = this.penCtx;
            ctx.strokeStyle = color;
            ctx.lineWidth = size;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }

        penDot(x, y, color, size) {
            const ctx = this.penCtx;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, Math.max(size / 2, 0.5), 0, Math.PI * 2);
            ctx.fill();
        }

        penRect(x, y, w, h, color, fill, size) {
            const ctx = this.penCtx;
            if (fill) {
                ctx.fillStyle = color;
                ctx.fillRect(x, y, w, h);
            } else {
                ctx.strokeStyle = color;
                ctx.lineWidth = size;
                ctx.strokeRect(x, y, w, h);
            }
        }

        penCircle(x, y, r, color, fill, size) {
            const ctx = this.penCtx;
            ctx.beginPath();
            ctx.arc(x, y, Math.max(r, 0), 0, Math.PI * 2);
            if (fill) {
                ctx.fillStyle = color;
                ctx.fill();
            } else {
                ctx.strokeStyle = color;
                ctx.lineWidth = size;
                ctx.stroke();
            }
        }

        penText(text, x, y, color, size) {
            const ctx = this.penCtx;
            ctx.fillStyle = color;
            ctx.font = `${size}px Lato, sans-serif`;
            ctx.textBaseline = "top";
            ctx.fillText(text, x, y);
        }

        stamp(url, x, y, angle, scale, alpha, name) {
            this._drawActorOn(this.penCtx, url, x, y, angle, scale, alpha, false, name);
        }

        penClear() {
            this.penCtx.clearRect(0, 0, this.width, this.height);
        }

        // ---- sound --------------------------------------------------------
        playSound(url, volume) {
            const audio = new Audio(url);
            audio.volume = volume;
            this.sounds.add(audio);
            audio.addEventListener("ended", () => this.sounds.delete(audio));
            audio.play().catch(() => this.sounds.delete(audio));
        }

        stopSounds() {
            for (const audio of this.sounds) audio.pause();
            this.sounds.clear();
        }
    }

    window.SquiltRendererClass = SquiltRenderer;
    window.SquiltRenderer = new SquiltRenderer(document.getElementById("canvas-output"));
    // Filled in by web/lib/squilt.py once Brython has loaded it.
    window.SquiltEngine = window.SquiltEngine || { ready: false };
})();
