Hello! Thanks for visiting. This project is a WIP/demo and is NOT intended for deployment!

# Squilt

A Scratch-style editor where you write Python instead of snapping blocks.
Run `run.cmd` (or `.venv\Scripts\python app.py`) and open http://localhost:5000.

## How a project works

- **Stage script** runs first. Variables and functions defined there are
  globals, so every actor can use them (use `global score` to change one).
- **Actors** are like Scratch sprites. Each actor's script is the body of a
  class that inherits from `Actor`. One instance is created per actor and
  stored under the actor's name, so actors can talk to each other:
  `player.x`, `enemy.say("hi")`, `door.open()`.
- Drag actors on the stage while stopped to set where they start.

## Events

Put an event decorator above any function, in an actor (with `self`) or in the
stage script (without). Any number of functions can handle the same event, like
having several "when flag clicked" scripts in Scratch. They run in the order
they're written. Give each function its own name.

```python
@on_start
def start(self):
    self.say("Hi!", 2)

@on_start
def walk_around(self):
    while True:          # a "forever" loop: other actors keep running
        self.move(5)
        self.bounce_on_edge()

@on_key_down("space")
def jump(self):
    for i in range(10):
        self.y -= 5
```

| Decorator | When it runs | Arguments it can take |
| --- | --- | --- |
| `@on_start` | once when you press Run | |
| `@loop` | every frame (~60 times a second) | |
| `@on_click` | this actor was clicked (on the stage: the stage was clicked where there's no actor) | `x, y` |
| `@on_key_down` / `@on_key_up` | a key was pressed / released | `key` |
| `@on_key_down("space", "up")` | only those keys | `key` |
| `@on_mouse_down` / `@on_mouse_up` | mouse pressed / released anywhere on the stage | `x, y` |
| `@on_message` | someone called `broadcast(message, data)` | `message, data` |
| `@on_message("go")` | only that message | `message, data` |
| `@on_clone_start` | a clone of this actor was just created | |

Arguments are optional: `def jump(self):` and `def jump(self, key):` both work.
Key names are `"a"`, `"space"`, `"up"`, `"left"`, `"enter"`, and so on.
Functions without an event decorator are ordinary functions that only run when
you call them. If one is named like an event (`def on_start`), the console shows
a note reminding you to add the decorator.

**Loops share time like Scratch.** In event handlers (all except `@loop`), each
pass of a `while` or `for` loop waits for the next frame automatically, so
forever loops never freeze other actors and repeat loops animate.

- **Waiting:** `yield wait(1)` waits one second, `yield` waits one frame, and
  `yield from self.glide_to(x, y, secs)` glides.
- A loop that already contains a `yield` is left as written.
- Put `@instant` above a handler's `def` to run its loops all at once.
- `@loop` handlers and your own helper functions don't get automatic waits.
  `@loop` runs once per frame anyway.
- **Safety net:** if any loop keeps one frame running for 3 seconds, the project
  stops with an error pointing at that loop, instead of freezing the page.

## Actor API

- Position: `x`, `y` (0,0 is top-left; stage is 480x360), `direction`
  (0 up, 90 right), `move(n)`, `turn_right(d)`, `turn_left(d)`, `go_to(x, y)`
  / `go_to(actor | "mouse" | "random")`, `point_towards(target)`,
  `glide_to(...)`, `bounce_on_edge()`, `keep_on_stage()`, `rotation_style`
- Looks: `say(text, seconds=None)`, `show()`, `hide()`, `visible`, `scale`,
  `alpha`, `switch_costume(name | number)`, `next_costume()`, `costume`,
  `go_to_front()`, `go_to_back()`, `width`, `height`
- Sensing: `touching(actor | "name" | "edge" | "mouse")`, `distance_to(target)`
- Sound: `play_sound(name)`, `volume`
- Pen: `pen_down()`, `pen_up()`, `pen_color`, `pen_size`, `stamp()`
- Clones: `create_clone()`, `delete_clone()`, `clones`, `is_clone`
- `broadcast(message, data=None)`, `name`

## Globals

`key_pressed(key)`, `mouse_x()`, `mouse_y()`, `mouse_down()`, `broadcast()`,
`wait()`, `@instant`, `timer()`, `reset_timer()`, `delta_time()`, `pick_random(a, b)`,
`set_background(color)`, `stop()`, `get_actor(name)`, `all_actors()`,
`stop_all_sounds()`, `draw_line()`, `draw_rect()`, `draw_circle()`,
`draw_text()`, `clear_drawing()`, `WIDTH`, `HEIGHT`, `math`, `random`.

## Code layout

- `app.py`: Flask server (project data, asset uploads, static files)
- `web/lib/squilt.py`: the engine, run by Brython in the page
- `web/scripts/renderer.js`: canvas drawing, pen layer, sounds
- `web/scripts/`: editor (actors, toolbox, costumes/sounds, stage input)
- `web/workspace/toolbox.json`: toolbox snippets
- `project/`: the current project (`project-data.json` + `assets/`)
