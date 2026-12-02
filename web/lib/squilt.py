"""Squilt engine.

Runs inside Brython on the editor page. It turns the project (a stage script
plus one script per actor) into Python objects, then drives them with an
animation-frame loop:

* The stage script runs first as plain module code. Anything it defines
  (variables, functions) is a global that every actor can use.
* Each actor's script becomes the body of a class that inherits from Actor.
  One instance is created per actor and stored as a global under the actor's
  name, so actors can reach each other: `player.x`, `enemy.say("hi")`.
* Functions marked with an event decorator (@on_start, @loop, @on_click,
  @on_key_down("space"), @on_message("go"), ...) are called by the engine.
  Any number of functions can handle the same event; they run in the order
  they're written. A handler that uses `yield` becomes a script that can
  wait: `yield` waits one frame and `yield wait(0.5)` waits half a second.
"""
import ast
import json
import math
import random
import sys
import traceback
import types

from browser import timer, window

R = window.SquiltRenderer
WIDTH = 480
HEIGHT = 360
MAX_CLONES = 300

EVENTS = (
    "on_start", "loop", "on_click", "on_key_down", "on_key_up",
    "on_mouse_down", "on_mouse_up", "on_message", "on_clone_start",
)


def _now():
    return window.performance.now() / 1000.0


# ---------------------------------------------------------------- console
class _ConsoleStream:
    def __init__(self, kind):
        self.kind = kind

    def write(self, text):
        text = str(text)
        window.squiltConsoleWrite(text, self.kind)
        return len(text)

    def flush(self):
        pass


sys.stdout = _ConsoleStream("out")
sys.stderr = _ConsoleStream("err")


# Both derive from BaseException so a user's `except Exception:` can't swallow them.
class StopProject(BaseException):
    """Raised by stop() to end the project from inside user code."""


class InfiniteLoopError(BaseException):
    """Raised when a loop runs too long without letting the stage update."""


LOOP_TIME_LIMIT = 3.0   # seconds a single frame may run before we stop it
LOOP_CHECK_EVERY = 500  # loop iterations between clock checks
CHECK_NAME = "__squilt_check__"
# Event decorators are rewritten to `@__squilt_events__.on_start` so a
# function named `on_start` can't hide the decorator from code below it.
EVENTS_NAME = "__squilt_events__"


# ---------------------------------------------------------------- instrumenting
# Brython can parse code with `ast` but can't compile a modified tree, so the
# tree is only used to find positions; the changes are made to the source text
# and a map from new line numbers to original ones is kept for error messages.
def _kind(node):
    return type(node).__name__


def _pos(node, attr):
    # Brython's ast gives positions as strings, so always convert.
    return int(getattr(node, attr))


_LOOPS = ("While", "For", "AsyncFor")
_SCOPES = ("FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda")


def _stmt_lists(node):
    """Every list of statements directly inside a compound statement."""
    lists = []
    for field in ("body", "orelse", "finalbody"):
        value = getattr(node, field, None)
        if isinstance(value, list):
            lists.append(value)
    for handler in getattr(node, "handlers", None) or []:
        lists.append(handler.body)
    for case in getattr(node, "cases", None) or []:
        lists.append(case.body)
    return lists


def _has_yield(stmts):
    """Does this code already yield (not counting nested functions)?"""
    stack = list(stmts)
    while stack:
        node = stack.pop()
        kind = _kind(node)
        if kind in ("Yield", "YieldFrom", "Await"):
            return True
        if kind in _SCOPES:
            continue
        stack.extend(ast.iter_child_nodes(node))
    return False


def _loop_continues(stmts):
    """`continue` statements that belong to the loop owning `stmts`."""
    found = []
    for stmt in stmts:
        kind = _kind(stmt)
        if kind == "Continue":
            found.append(stmt)
        elif kind in _SCOPES:
            continue
        elif kind in _LOOPS:
            found.extend(_loop_continues(stmt.orelse))  # else: belongs to us
        else:
            for inner in _stmt_lists(stmt):
                found.extend(_loop_continues(inner))
    return found


def _is_instant(func):
    for deco in func.decorator_list:
        if getattr(deco, "id", None) == "instant" or getattr(deco, "attr", None) == "instant":
            return True
    return False


class _Edits:
    def __init__(self):
        self.before = {}   # line -> [(indent, text, origin)]
        self.after = {}    # line -> [(indent, text, origin)]
        self.inline = {}   # line -> [(col, text)]

    def add(self, table, line, item):
        # (not setdefault: in Brython it turns int keys into strings)
        if line not in table:
            table[line] = []
        table[line].append(item)


def _event_decorators(func):
    """The Name nodes of @on_start / @on_key_down("space") style decorators."""
    found = []
    for deco in func.decorator_list:
        target = deco.func if _kind(deco) == "Call" else deco
        if _kind(target) == "Name" and target.id in EVENTS:
            found.append(target)
    return found


def _handler_setup(stmts, edits, hints):
    """Rewrite event decorators on top-level functions and note likely mistakes.

    Returns {function node: True if its loops should auto-yield}.
    """
    auto_yield = {}
    names = {}
    for stmt in stmts:
        if _kind(stmt) not in ("FunctionDef", "AsyncFunctionDef"):
            continue
        line = _pos(stmt, "lineno")
        decorators = _event_decorators(stmt)
        for node in decorators:
            edits.add(edits.inline, _pos(node, "lineno"), (_pos(node, "col_offset"), EVENTS_NAME + "."))
        events = [node.id for node in decorators]
        # Loops in event handlers wait a frame each pass, except in @loop
        # handlers, which already run once per frame.
        auto_yield[id(stmt)] = bool(events) and "loop" not in events and not _is_instant(stmt)

        if not events and stmt.name in EVENTS:
            hints.append((line, "`def " + stmt.name + "` has no @" + stmt.name +
                          " above it, so it won't run on its own."))
        if stmt.name in names and (events or names[stmt.name]):
            hints.append((line, "there are two functions called `" + stmt.name +
                          "`, so only this one is used. Give each function its own name."))
        names[stmt.name] = names.get(stmt.name, False) or bool(events)
    return auto_yield


def _instrument_loops(stmts, edits, auto_yield, top_level, handlers=None):
    for stmt in stmts:
        kind = _kind(stmt)
        if kind in ("FunctionDef", "AsyncFunctionDef"):
            handler = bool(top_level and handlers and handlers.get(id(stmt)))
            _instrument_loops(stmt.body, edits, handler, False)
            continue
        if kind == "ClassDef":
            _instrument_loops(stmt.body, edits, False, False)
            continue
        if kind in _LOOPS:
            body = stmt.body
            first, last = body[0], body[-1]
            loop_line = _pos(stmt, "lineno")
            first_line, indent = _pos(first, "lineno"), _pos(first, "col_offset")
            last_line, last_end = _pos(last, "end_lineno"), _pos(last, "end_col_offset")
            same_line = first_line == loop_line   # e.g. `while x: y += 1`
            # safety net: every pass checks how long this frame has been running
            if same_line:
                edits.add(edits.inline, first_line, (indent, CHECK_NAME + "(); "))
            else:
                edits.add(edits.before, first_line, (indent, CHECK_NAME + "()", loop_line))
            # automatic yield at the end of each pass (and before each continue)
            if auto_yield and not _has_yield(body):
                if same_line:
                    edits.add(edits.inline, last_line, (last_end, "; yield"))
                else:
                    edits.add(edits.after, last_line, (indent, "yield", last_line))
                for cont in _loop_continues(body):
                    edits.add(edits.inline, _pos(cont, "lineno"), (_pos(cont, "col_offset"), "yield; "))
        for inner in _stmt_lists(stmt):
            _instrument_loops(inner, edits, auto_yield, False)


def _instrument(code, filename):
    """Add loop checks and automatic yields to user code.

    Returns (new_code, origin, hints): origin[i] is the original line number of
    new line i + 1, and hints are (line, message) notes about likely mistakes.
    Raises SyntaxError (with original line numbers) for bad code.
    """
    tree = ast.parse(code, filename)
    edits = _Edits()
    hints = []
    handlers = _handler_setup(tree.body, edits, hints)
    _instrument_loops(tree.body, edits, False, True, handlers)

    out, origin = [], []
    for number, line in enumerate(code.split("\n"), 1):
        for col, text in sorted(edits.inline.get(number, []), key=lambda e: -e[0]):
            line = line[:col] + text + line[col:]
        for indent, text, source in sorted(edits.before.get(number, []), key=lambda e: e[0]):
            out.append(" " * indent + text)
            origin.append(source)
        out.append(line)
        origin.append(number)
        # deepest loop first, so each yield stays inside its own loop
        for indent, text, source in sorted(edits.after.get(number, []), key=lambda e: -e[0]):
            out.append(" " * indent + text)
            origin.append(source)
    return "\n".join(out), origin, hints


# ---------------------------------------------------------------- helpers
def _fit_args(fn, args):
    """Pass only as many arguments as the handler accepts.

    This lets users write `def on_key_down(self):` or
    `def on_key_down(self, key):` and both work.
    """
    try:
        func = getattr(fn, "__func__", fn)
        code = func.__code__
        if code.co_flags & 0x04:  # *args
            return args
        count = code.co_argcount
        if getattr(fn, "__self__", None) is not None:
            count -= 1
        return args[:max(count, 0)]
    except Exception:
        return args


def _normalize_direction(d):
    d = float(d) % 360
    if d > 180:
        d -= 360
    return d


class _Thread:
    """A running generator-based handler (a script that can wait)."""

    def __init__(self, gen, owner, loop_key):
        self.gen = gen
        self.owner = owner
        self.loop_key = loop_key  # set for @loop handlers, so they don't overlap
        self.wake = 0
        self.done = False


# ---------------------------------------------------------------- events
# Events whose decorator can take filters, e.g. @on_key_down("space", "up").
FILTERABLE_EVENTS = ("on_key_down", "on_key_up", "on_message")


def _mark(function, event, filters):
    marks = getattr(function, "_squilt_events", None)
    if marks is None:
        marks = []
        function._squilt_events = marks
    marks.append((event, filters))
    return function


class _EventDecorator:
    """@on_start, @loop, @on_key_down("space"), @on_message("go"), ..."""

    def __init__(self, event):
        self.event = event

    def __repr__(self):
        return "<event decorator @" + self.event + ">"

    def __call__(self, *args):
        # used bare: @on_start
        if len(args) == 1 and callable(args[0]) and not isinstance(args[0], str):
            return _mark(args[0], self.event, ())
        # used with filters: @on_key_down("space")
        if args and self.event not in FILTERABLE_EVENTS:
            raise TypeError("@" + self.event + " doesn't take arguments")
        filters = tuple(str(a) for a in args)
        return lambda function: _mark(function, self.event, filters)


class _EventNamespace:
    def __init__(self):
        for event in EVENTS:
            setattr(self, event, _EventDecorator(event))


def _collect_handlers(items):
    """{event: [(name, filters, function)]} from (name, value) pairs, in order."""
    table = {}
    for name, value in items:
        if isinstance(value, type) or not callable(value):
            continue
        for event, filters in getattr(value, "_squilt_events", None) or []:
            if event not in table:
                table[event] = []
            table[event].append((name, filters, value))
    return table


def _filters_match(filters, value, event):
    if not filters:
        return True
    value = str(value).lower()
    for f in filters:
        f = f.lower()
        if f == value or (f == "any" and event in ("on_key_down", "on_key_up")):
            return True
    return False


# ---------------------------------------------------------------- engine
class Engine:
    def __init__(self):
        self.running = False
        self.frame_id = None
        self._reset()

    def _reset(self):
        self.actors = []          # draw order (back to front), includes clones
        self.named = {}           # actor name -> original actor
        self.threads = []
        self.keys = set()
        self.mouse_x = 0
        self.mouse_y = 0
        self.mouse_is_down = False
        self.start_time = _now()
        self.timer_start = self.start_time
        self.last_frame = self.start_time
        self.dt = 0
        self.frame = 0
        self.g = None
        self.stage_handlers = {}  # {event: [(name, filters, function)]}
        # compiled filename -> (label, line offset, origin map or None, original lines)
        self.sources = {}
        self.background = "#ffffff"
        self.clone_count = 0
        self.slice_start = _now()  # when the current frame/event started running
        self.loop_counter = 0

    def _begin_slice(self):
        self.slice_start = _now()
        self.loop_counter = 0

    def _compile_user(self, code, filename, label, class_name=None):
        """Compile a stage or actor script with loop checks and auto-yields.

        Actor scripts become the body of `class <name>(Actor):`.
        """
        code = code.replace("\t", "    ")
        lines = code.split("\n")
        self.sources[filename] = (label, 0, None, lines)
        new_code, origin, hints = _instrument(code, filename)  # SyntaxError -> original lines
        for line, message in hints:
            window.squiltConsoleWrite("Note: " + label + ", line " + str(line) + ": " + message + "\n", "note")

        def wrap(text):
            if class_name is None:
                return text
            body = "\n".join("    " + line for line in text.split("\n"))
            return "class " + class_name + "(Actor):\n" + body + "\n    pass\n"

        offset = 0 if class_name is None else 1
        self.sources[filename] = (label, offset, origin, lines)
        try:
            return compile(wrap(new_code), filename, "exec")
        except SyntaxError:
            # Shouldn't happen, but never let instrumenting break valid code.
            window.console.warn("Squilt: could not instrument " + label + ", running it as written")
            self.sources[filename] = (label, offset, None, lines)
            return compile(wrap(code), filename, "exec")

    def _original_line(self, info, lineno):
        label, offset, origin, src = info
        n = int(lineno or 1) - offset
        if origin is not None and 1 <= n <= len(origin):
            n = origin[n - 1]
        return n

    # -- lifecycle ------------------------------------------------------
    def run(self, payload):
        self.stop(notify=False)
        self._reset()
        data = json.loads(payload)
        R.reset()
        g = _make_globals(self)
        self.g = g
        self._begin_slice()
        try:
            stage_code = data.get("stage", {}).get("code", "")
            exec(self._compile_user(stage_code, "<stage>", "Stage"), g)
            # stage handlers are the decorated functions the stage script defined
            self.stage_handlers = _collect_handlers(list(g.items()))

            actors = sorted(data.get("actors", []), key=lambda a: a.get("layer", 0))
            for actor_data in actors:
                actor = self._create_actor(actor_data, g)
                self.actors.append(actor)
                self.named[actor.name] = actor
                g[actor.name] = actor
        except BaseException as e:
            self._fail(e, sys.exc_info()[2])
            return

        self.running = True
        window.squiltOnRunState(True)
        self.dispatch("on_start")
        if self.running:
            self._render()
            self.frame_id = timer.request_animation_frame(self._tick)

    def _create_actor(self, actor_data, g):
        name = actor_data["name"]
        filename = "<actor:" + name + ">"
        code = self._compile_user(actor_data.get("code", ""), filename,
                                  'Actor "' + name + '"', class_name=name)
        exec(code, g)
        cls = g[name]
        # every function in the actor's script with an event decorator
        cls._squilt_handlers = _collect_handlers(list(cls.__dict__.items()))
        actor = cls.__new__(cls)
        actor._squilt_setup(self, actor_data)
        return actor

    def stop(self, notify=True):
        was_running = self.running
        self.running = False
        if self.frame_id is not None:
            timer.cancel_animation_frame(self.frame_id)
            self.frame_id = None
        for t in self.threads:
            t.done = True
        self.threads = []
        R.stopSounds()
        if notify and was_running:
            window.squiltOnRunState(False)

    def _fail(self, error, tb):
        if isinstance(error, StopProject):
            self.stop()
            return
        sys.stderr.write(self._format_error(error, tb) + "\n")
        self.stop()
        window.squiltOnRunState(False)

    def _format_error(self, error, tb):
        lines = []
        if isinstance(error, SyntaxError):
            info = self.sources.get(error.filename)
            if info:
                label, src = info[0], info[3]
                lineno = self._original_line(info, error.lineno)
                lines.append(label + ", line " + str(lineno))
                if 0 < lineno <= len(src):
                    lines.append("    " + src[lineno - 1].strip())
            lines.append("SyntaxError: " + str(error.msg))
            return "\n".join(lines)

        try:
            frames = traceback.extract_tb(tb)
        except Exception:
            frames = []
        for frame in frames:
            info = self.sources.get(frame.filename)
            if not info:
                continue
            label, src = info[0], info[3]
            lineno = self._original_line(info, frame.lineno)
            where = label + ", line " + str(lineno)
            # skip "<module>" and the class body (named after the actor)
            if not frame.name.startswith("<") and frame.filename != "<actor:" + frame.name + ">":
                where += ", in " + frame.name
            lines.append(where)
            if 0 < lineno <= len(src):
                lines.append("    " + src[lineno - 1].strip())
        lines.append(type(error).__name__ + ": " + str(error))
        return "\n".join(lines)

    # -- running handlers -----------------------------------------------
    def invoke(self, owner, fn, args=(), loop_key=None):
        """Call a handler. Generators become threads that can wait."""
        if not self.running:
            return None
        try:
            result = fn(*_fit_args(fn, args))
        except BaseException as e:
            self._fail(e, sys.exc_info()[2])
            return None
        if isinstance(result, types.GeneratorType):
            thread = _Thread(result, owner, loop_key)
            self.threads.append(thread)
            self._step(thread)  # run until the first yield right away
            return thread
        return None

    def _step(self, thread):
        try:
            value = next(thread.gen)
        except StopIteration:
            thread.done = True
            return
        except BaseException as e:
            thread.done = True
            self._fail(e, sys.exc_info()[2])
            return
        if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0:
            thread.wake = _now() + value
        else:
            thread.wake = 0  # next frame

    def _handlers(self, owner, event):
        """[(name, filters, function)] for one event on the stage (None) or an actor."""
        if owner is None:
            table = self.stage_handlers
        else:
            table = getattr(type(owner), "_squilt_handlers", None) or {}
        return table.get(event, ())

    def run_handlers(self, owner, event, args=(), match=None):
        """Run every handler `owner` has for `event`, in the order they're written.

        `match` is the key or message, checked against decorator filters.
        """
        for name, filters, function in self._handlers(owner, event):
            if not self.running:
                return
            if owner is not None and owner._deleted:
                return
            if match is not None and not _filters_match(filters, match, event):
                continue
            # actors use the bound method, so `self` is passed in
            method = function if owner is None else getattr(owner, name)
            self.invoke(owner, method, args)

    def dispatch(self, event, args=(), match=None):
        """Send an event to the stage and every actor."""
        self.run_handlers(None, event, args, match)
        for actor in list(self.actors):
            if not self.running:
                return
            if not actor._deleted:
                self.run_handlers(actor, event, args, match)

    def _loop_busy(self, key):
        for t in self.threads:
            if t.loop_key == key and not t.done:
                return True
        return False

    def _run_loops(self, owner):
        """Call each @loop handler, unless its last call is still waiting."""
        for name, filters, function in self._handlers(owner, "loop"):
            if not self.running or (owner is not None and owner._deleted):
                return
            key = (id(owner), name)
            if self._loop_busy(key):
                continue
            method = function if owner is None else getattr(owner, name)
            self.invoke(owner, method, (), loop_key=key)

    def _tick(self, timestamp):
        if not self.running:
            return
        self._begin_slice()
        now = self.slice_start
        self.dt = min(now - self.last_frame, 0.1)
        self.last_frame = now
        self.frame += 1

        # resume waiting scripts
        for thread in list(self.threads):
            if not self.running:
                return
            if thread.done:
                continue
            if thread.owner is not None and thread.owner._deleted:
                thread.done = True
                continue
            if thread.wake <= now:
                self._step(thread)
        self.threads = [t for t in self.threads if not t.done]

        # call @loop handlers on the stage and every actor
        self._run_loops(None)
        for actor in list(self.actors):
            if not self.running:
                return
            if not actor._deleted:
                self._run_loops(actor)

        if self.running:
            self._render()
            self.frame_id = timer.request_animation_frame(self._tick)

    def _render(self):
        R.begin(self.background)
        for actor in self.actors:
            if actor.visible and not actor._deleted:
                actor._draw()
        now = _now()
        for actor in self.actors:
            if actor._speech is not None and actor.visible and not actor._deleted:
                if actor._speech_until and now > actor._speech_until:
                    actor._speech = None
                else:
                    R.drawSpeech(actor._x, actor._y - actor.height / 2, actor._speech)

    # -- input from the page ----------------------------------------------
    def key_down(self, key):
        if not self.running:
            return
        if key in self.keys:  # ignore keyboard auto-repeat
            return
        self.keys.add(key)
        self._begin_slice()
        self.dispatch("on_key_down", (key,), match=key)

    def key_up(self, key):
        self.keys.discard(key)
        if self.running:
            self._begin_slice()
            self.dispatch("on_key_up", (key,), match=key)

    def mouse_move(self, x, y):
        self.mouse_x = x
        self.mouse_y = y

    def mouse_down(self, x, y):
        self.mouse_x, self.mouse_y = x, y
        self.mouse_is_down = True
        if not self.running:
            return
        self._begin_slice()
        # @on_click goes to the clicked actor, or the stage if no actor was hit
        clicked = self.actor_at(x, y)
        self.run_handlers(clicked, "on_click", (x, y))
        if self.running:
            self.dispatch("on_mouse_down", (x, y))

    def mouse_up(self, x, y):
        self.mouse_x, self.mouse_y = x, y
        self.mouse_is_down = False
        if self.running:
            self._begin_slice()
            self.dispatch("on_mouse_up", (x, y))

    def actor_at(self, x, y):
        for actor in reversed(self.actors):
            if actor.visible and not actor._deleted and actor._contains(x, y):
                return actor
        return None

    def broadcast(self, message, data=None):
        self.dispatch("on_message", (message, data), match=message)


ENGINE = Engine()


# ---------------------------------------------------------------- Actor
class Actor:
    """Base class of every actor. The actor script is the body of a subclass."""

    # -- setup (called by the engine, not by users) -----------------------
    def _squilt_setup(self, engine, data):
        self._engine = engine
        self.name = data["name"]
        self._x = float(data.get("x", WIDTH / 2))
        self._y = float(data.get("y", HEIGHT / 2))
        self._direction = _normalize_direction(data.get("direction", 0))
        self.scale = float(data.get("scale", 1))
        self.visible = bool(data.get("visible", True))
        self.alpha = 1.0
        self.volume = 1.0
        self.rotation_style = "all around"
        self._costumes = [(c["name"], c["url"]) for c in data.get("costumes", [])]
        self._costume_index = int(data.get("costume", 0)) if self._costumes else 0
        if self._costumes:
            self._costume_index %= len(self._costumes)
        self._sounds = {s["name"]: s["url"] for s in data.get("sounds", [])}
        self._speech = None
        self._speech_until = 0
        self._pen_down = False
        self.pen_color = "#2050ff"
        self.pen_size = 2
        self._deleted = False
        self.is_clone = False
        self._original = None
        self.clones = []

    def __repr__(self):
        kind = "clone of " if self.is_clone else ""
        return "<" + kind + "actor " + self.name + ">"

    # -- position ---------------------------------------------------------
    @property
    def x(self):
        return self._x

    @x.setter
    def x(self, value):
        self._move_to(value, self._y)

    @property
    def y(self):
        return self._y

    @y.setter
    def y(self, value):
        self._move_to(self._x, value)

    @property
    def direction(self):
        return self._direction

    @direction.setter
    def direction(self, value):
        self._direction = _normalize_direction(value)

    def _move_to(self, x, y):
        x, y = float(x), float(y)
        if self._pen_down:
            R.penLine(self._x, self._y, x, y, str(self.pen_color), self.pen_size)
        self._x, self._y = x, y

    def _resolve_target(self, target):
        """Turn an actor, actor name, 'mouse', 'random' or (x, y) into a point."""
        if isinstance(target, Actor):
            return target._x, target._y
        if isinstance(target, str):
            if target == "mouse":
                return self._engine.mouse_x, self._engine.mouse_y
            if target == "random":
                return random.uniform(0, WIDTH), random.uniform(0, HEIGHT)
            actor = self._engine.named.get(target)
            if actor is None:
                raise NameError("There is no actor named '" + target + "'")
            return actor._x, actor._y
        x, y = target
        return float(x), float(y)

    # -- motion -----------------------------------------------------------
    def move(self, steps=10):
        """Move forward in the direction the actor is facing."""
        rad = math.radians(self._direction)
        self._move_to(self._x + math.sin(rad) * steps, self._y - math.cos(rad) * steps)

    def step(self, steps=10):
        self.move(steps)

    def step_forward(self, steps=10):
        self.move(steps)

    def go_to(self, x, y=None):
        """go_to(100, 50), go_to(other_actor), go_to("mouse") or go_to("random")."""
        if y is None:
            x, y = self._resolve_target(x)
        self._move_to(x, y)

    def change_x(self, amount=10):
        self._move_to(self._x + amount, self._y)

    def change_y(self, amount=10):
        self._move_to(self._x, self._y + amount)

    def point_towards(self, target):
        tx, ty = self._resolve_target(target)
        dx, dy = tx - self._x, ty - self._y
        if dx == 0 and dy == 0:
            return
        self.direction = math.degrees(math.atan2(dx, -dy))

    def glide_to(self, x, y=None, seconds=1.0):
        """Use with `yield from`: yield from self.glide_to(200, 100, 1)."""
        if y is None:
            x, y = self._resolve_target(x)
        start_x, start_y = self._x, self._y
        start = _now()
        while True:
            t = (_now() - start) / seconds if seconds > 0 else 1
            if t >= 1:
                break
            self._move_to(start_x + (x - start_x) * t, start_y + (y - start_y) * t)
            yield
        self._move_to(x, y)

    def bounce_on_edge(self):
        """Turn around when touching an edge of the stage."""
        hw, hh = self.width / 2, self.height / 2
        rad = math.radians(self._direction)
        dx, dy = math.sin(rad), -math.cos(rad)
        bounced = False
        if self._x - hw < 0 and dx < 0 or self._x + hw > WIDTH and dx > 0:
            dx = -dx
            bounced = True
        if self._y - hh < 0 and dy < 0 or self._y + hh > HEIGHT and dy > 0:
            dy = -dy
            bounced = True
        if bounced:
            self.direction = math.degrees(math.atan2(dx, -dy))
            self._x = min(max(self._x, hw), WIDTH - hw)
            self._y = min(max(self._y, hh), HEIGHT - hh)

    def keep_on_stage(self):
        hw, hh = self.width / 2, self.height / 2
        self._x = min(max(self._x, hw), WIDTH - hw)
        self._y = min(max(self._y, hh), HEIGHT - hh)

    # -- looks ------------------------------------------------------------
    def show(self):
        self.visible = True

    def hide(self):
        self.visible = False

    def say(self, text, seconds=None):
        """Show a speech bubble. Use say("") or say(None) to remove it."""
        if text is None or text == "":
            self._speech = None
            return
        self._speech = str(text)
        self._speech_until = _now() + seconds if seconds else 0

    @property
    def costume(self):
        """Name of the current costume."""
        if not self._costumes:
            return None
        return self._costumes[self._costume_index][0]

    @property
    def costume_number(self):
        return self._costume_index

    @property
    def costume_names(self):
        return [name for name, _ in self._costumes]

    def switch_costume(self, costume):
        """Switch by name or by number (starting at 0)."""
        if not self._costumes:
            return
        if isinstance(costume, int):
            self._costume_index = costume % len(self._costumes)
            return
        for i, (name, _) in enumerate(self._costumes):
            if name == costume:
                self._costume_index = i
                return
        raise ValueError(self.name + " has no costume named '" + str(costume) + "'")

    def next_costume(self):
        if self._costumes:
            self._costume_index = (self._costume_index + 1) % len(self._costumes)

    def change_size(self, amount=0.1):
        self.scale = max(0, self.scale + amount)

    def go_to_front(self):
        actors = self._engine.actors
        actors.remove(self)
        actors.append(self)

    def go_to_back(self):
        actors = self._engine.actors
        actors.remove(self)
        actors.insert(0, self)

    def go_forward(self, layers=1):
        actors = self._engine.actors
        i = actors.index(self)
        actors.remove(self)
        actors.insert(max(0, min(len(actors), i + layers)), self)

    def go_backward(self, layers=1):
        self.go_forward(-layers)

    def _costume_url(self):
        if not self._costumes:
            return ""
        return self._costumes[self._costume_index][1]

    @property
    def width(self):
        return R.imageWidth(self._costume_url()) * self.scale

    @property
    def height(self):
        return R.imageHeight(self._costume_url()) * self.scale

    def _draw(self):
        angle = 0
        flip = False
        if self.rotation_style == "all around":
            angle = self._direction # - 90
        elif self.rotation_style == "left-right":
            flip = self._direction < 0
        R.drawActor(self._costume_url(), self._x, self._y, angle, self.scale,
                    max(0, min(1, self.alpha)), flip, self.name)

    # -- sensing ----------------------------------------------------------
    def _bounds(self):
        hw, hh = self.width / 2, self.height / 2
        return self._x - hw, self._y - hh, self._x + hw, self._y + hh

    def _contains(self, x, y):
        left, top, right, bottom = self._bounds()
        return left <= x <= right and top <= y <= bottom

    def touching(self, other):
        """touching(actor), touching("actor_name"), touching("edge") or touching("mouse")."""
        if other == "edge":
            return self.touching_edge()
        if other == "mouse":
            return self._contains(self._engine.mouse_x, self._engine.mouse_y)
        if isinstance(other, str):
            target = self._engine.named.get(other)
            if target is None:
                raise NameError("There is no actor named '" + other + "'")
            other = target
        original = other._original or other
        candidates = [original] + original.clones
        left, top, right, bottom = self._bounds()
        for actor in candidates:
            if actor is self or actor._deleted or not actor.visible:
                continue
            l2, t2, r2, b2 = actor._bounds()
            if left < r2 and right > l2 and top < b2 and bottom > t2:
                return True
        return False

    def touching_edge(self):
        left, top, right, bottom = self._bounds()
        return left <= 0 or top <= 0 or right >= WIDTH or bottom >= HEIGHT

    def distance_to(self, target):
        tx, ty = self._resolve_target(target)
        return math.hypot(tx - self._x, ty - self._y)

    # -- sound ------------------------------------------------------------
    def play_sound(self, name):
        url = self._sounds.get(name)
        if url is None:
            raise ValueError(self.name + " has no sound named '" + str(name) + "'")
        R.playSound(url, max(0, min(1, self.volume)))

    @property
    def sound_names(self):
        return list(self._sounds.keys())

    # -- pen --------------------------------------------------------------
    def pen_down(self):
        self._pen_down = True
        R.penDot(self._x, self._y, str(self.pen_color), self.pen_size)

    def pen_up(self):
        self._pen_down = False

    def stamp(self, x=None, y=None, costume=None, angle=None, scale=None, alpha=None):
        # Set variables if they're not declared
        if x is None:
            x = self._x
        if y is None:
            y = self._y
        if angle is None:
            angle = self._direction if self.rotation_style == "all around" else 0
        if scale is None:
            scale = self.scale
        if costume is None:
            costume = self._costume_url()
        if alpha is None:
            alpha = self.alpha
        # Draw the actor onto the pen layer
        R.stamp(costume, x, y, angle, scale,
                max(0, min(1, alpha)), self.name)

    # -- clones -----------------------------------------------------------
    def create_clone(self):
        engine = self._engine
        if engine.clone_count >= MAX_CLONES:
            return None
        original = self._original or self
        cls = type(self)
        clone = cls.__new__(cls)
        for key, value in self.__dict__.items():
            if isinstance(value, (list, dict, set)):
                value = value.copy()
            clone.__dict__[key] = value
        clone.is_clone = True
        clone._original = original
        clone.clones = []
        clone._speech = None
        clone._deleted = False
        original.clones.append(clone)
        engine.clone_count += 1
        # clones appear just behind the actor that created them
        engine.actors.insert(engine.actors.index(self), clone)
        engine.run_handlers(clone, "on_clone_start")
        return clone

    def delete_clone(self):
        """Delete this actor if it is a clone (does nothing for originals)."""
        if not self.is_clone or self._deleted:
            return
        self._deleted = True
        engine = self._engine
        engine.clone_count -= 1
        if self in engine.actors:
            engine.actors.remove(self)
        if self in self._original.clones:
            self._original.clones.remove(self)

    def delete_all_clones(self):
        original = self._original or self
        for clone in list(original.clones):
            clone.delete_clone()

    # -- messages ---------------------------------------------------------
    def broadcast(self, message, data=None):
        self._engine.broadcast(message, data)


# ---------------------------------------------------------------- globals
def _make_globals(engine):
    """Names available to every script (stage and actors)."""

    def key_pressed(key="any"):
        key = str(key).lower()
        if key == "any":
            return len(engine.keys) > 0
        return key in engine.keys

    def mouse_x():
        return engine.mouse_x

    def mouse_y():
        return engine.mouse_y

    def mouse_position():
        return engine.mouse_x, engine.mouse_y

    def mouse_down():
        return engine.mouse_is_down

    def broadcast(message, data=None):
        engine.broadcast(message, data)

    def loop_check():
        # Called at the start of every loop pass (added by _instrument).
        engine.loop_counter += 1
        if engine.loop_counter >= LOOP_CHECK_EVERY:
            engine.loop_counter = 0
            if _now() - engine.slice_start > LOOP_TIME_LIMIT:
                raise InfiniteLoopError(
                    "this loop ran for " + str(int(LOOP_TIME_LIMIT)) + " seconds without "
                    "letting the stage update. Add `yield` inside it so other actors "
                    "(and the stage) get a turn.")

    def instant(function):
        """Decorator: run this handler's loops all at once, without auto-yields."""
        return function

    def wait(seconds=0):
        """Use inside a handler with yield: `yield wait(1)`."""
        return seconds

    def timer_():
        return _now() - engine.timer_start

    def reset_timer():
        engine.timer_start = _now()

    def delta_time():
        return engine.dt

    # old random function returns ints or floats depending on the input type
    # def pick_random(a=1, b=10):
    #     if isinstance(a, int) and isinstance(b, int):
    #         return random.randint(min(a, b), max(a, b))
    #     return random.uniform(a, b)

    def set_background(color):
        engine.background = str(color)

    def stop():
        raise StopProject()

    def get_actor(name):
        return engine.named.get(name)

    def all_actors():
        return [a for a in engine.actors if not a._deleted]

    def stop_all_sounds():
        R.stopSounds()

    def draw_line(x1, y1, x2, y2, color="black", size=2):
        R.penLine(x1, y1, x2, y2, str(color), size)

    def draw_rect(x, y, width, height, color="black", fill=True, size=2):
        R.penRect(x, y, width, height, str(color), bool(fill), size)

    def draw_circle(x, y, radius, color="black", fill=True, size=2):
        R.penCircle(x, y, radius, str(color), bool(fill), size)

    def draw_text(text, x, y, color="black", size=16):
        R.penText(str(text), x, y, str(color), size)

    def clear_drawing():
        R.penClear()

    g = {
        "__name__": "__squilt__",
        "Actor": Actor,
        "WIDTH": WIDTH,
        "HEIGHT": HEIGHT,
        "math": math,
        "random": random,
        "key_pressed": key_pressed,
        "mouse_x": mouse_x,
        "mouse_y": mouse_y,
        "mouse_position": mouse_position,
        "mouse_down": mouse_down,
        "broadcast": broadcast,
        CHECK_NAME: loop_check,
        "instant": instant,
        "wait": wait,
        "timer": timer_,
        "reset_timer": reset_timer,
        "delta_time": delta_time,
        #"pick_random": pick_random,
        "set_background": set_background,
        "stop": stop,
        "get_actor": get_actor,
        "all_actors": all_actors,
        "stop_all_sounds": stop_all_sounds,
        "draw_line": draw_line,
        "draw_rect": draw_rect,
        "draw_circle": draw_circle,
        "draw_text": draw_text,
        "clear_drawing": clear_drawing,
    }
    # Event decorators: @on_start, @loop, @on_click, @on_key_down("space"), ...
    # Scripts are rewritten to use the namespace copy, so a function that
    # shares an event's name can't hide the decorator.
    events = _EventNamespace()
    g[EVENTS_NAME] = events
    for event in EVENTS:
        g[event] = getattr(events, event)
    return g


# ---------------------------------------------------------------- JS bridge
_bridge = window.SquiltEngine
_bridge.run = ENGINE.run
_bridge.stop = ENGINE.stop
_bridge.keyDown = ENGINE.key_down
_bridge.keyUp = ENGINE.key_up
_bridge.mouseMove = ENGINE.mouse_move
_bridge.mouseDown = ENGINE.mouse_down
_bridge.mouseUp = ENGINE.mouse_up
_bridge.isRunning = lambda: ENGINE.running
_bridge.ready = True
window.document.dispatchEvent(window.CustomEvent.new("squilt-engine-ready"))
