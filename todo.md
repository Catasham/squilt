# Game window widgets

- [ ] Add warning message next to stop button when changes are made to the project while it is still running without those changes
- [ ] Also add running and stopped messages in the same position
- [ ] Add grid option which shows the center of the screen and displays the position of each actor near the corner of them?
- [ ] Show run and stop buttons in fullscreen

# Menu

- [ ] Replace load with export and import which creates/loads a zipped project file
# Settings
- [ ] Add user settings (saved as cookies)
- [ ] themes - mainly dark mode, maybe other or even custom ones (just watch out for html injection through that). simply loads the dark mode css file
- [ ] line wrap
- [ ] Hidden actor opacity in editor (currently 50%)
- [ ] Fullscreen is windowed option

# Project settings
- [ ] Add project settings (saved in project file)
- [ ] Change name inside project settings window rather than top menu
- [ ] Change game resolution ? cap at 1280 x 720
- [ ] Option to include other libraries (just pastes import into stage and notifies user where it is so they don't delete it)

# Toolbox/code
- [ ] add dictionaries to variables
- [x] See if it is possible to use @loop @on_start @on_key_down, and other decorators for document event-driven functions
- [ ] change stamp to -> actor.draw_texture(x, y, texture)
- [ ] use self.width, self.height instead of self.scale. 
- [ ] add set_size function which sets actor width and height to one value
- [ ] fix global variables
- [ ] Add a variable on actors which keeps them bounded within the stage
- [ ] Add widgets for code helpers (dropdowns for literal parameters, text input for strings, etc.)
- [ ] Change 0 degrees to face right instead of up
- [x] Change turn left/right to just self.direction += ...
- [ ] Change 'costume' to 'texture'
- [x] move @instant to functions
- [x] Change join text to format text
- [ ] Change add to list to self.items.append("item")
- [ ] Keep draw text even after adding text actors, its the same as calling draw_texture for a textured actor
- [ ] In sensing, some of the code has if statements before it, and some them dont. Clarify each function as a Boolean, integer, etc.
- [ ] In stage, remove motion category, and other code that does not work there. change variables and functions category to global variables and functions
- [ ] Change operators category to logic
- [ ] Change sensing category to input
- [ ] done - Change looks category to graphics
- [ ] done - Add remove from list to variables
- [ ] keep for now - Remove if on edge, bounce
- [ ] Remove automatic costume switching code
- [ ] Add right click detection
- [ ] Change the toolbox to have the parameter names instead of default values
- [ ] ex. ("text", x, y, "colour", font_size)
- [ ] at least someway of telling the player what the values mean
- [ ] if a variable is highlighted and a toolbox snippet is clicked while it is highlighted, it should put the highlighted segment into the parameter of the snippet
- [ ] fix direction (make actors default to facing 0, make it say, "direction" instead of, "dir")
- [x] Add random.randint, random.uniform to toolbox
- [x] remove context window popup on stage

# Workspace
- [ ] create a bitmap editor for textures
- [ ] change 'costume' to 'texture'
- [ ] precomputed audio effects (pitch)
- [ ] Built in spritesheet compatibility (splits spritesheet into individual textures based on either sprite scale or - of rows and colums)
- [ ] Different types of actors (mainly text, but maybe also basic object, animated, etc.)
- [ ] Text actor would have a text variable and font variable. It would override the actor draw function to draw text instead of a costume. Costume tab would become text tab which would include fonts
- [ ] Create a popup for when 'add actor' is pressed which lets you choose which type of actor to create
- [ ] Add extra whitespace/scrollspace to bottom of code editor to prevent inaccessible code
- [ ] See if ace editor allows custom autocompletes

# Safety
- [ ] prevent user from accessing browser and other modules specific to brython.
- [ ] Delete images in project directory when they are no longer referenced (just delete when the texture or actor with that texture gets deleted)

# Bugs
- [ ] Drawings are scaled to current screen size. Not necessarily a bug but could come across as confusing and potentially fixed
- [ ] When space is pressed, the game sometimes stops because it is toggling the stop button. Make the fullscreen button and play button switch the context to the canvasdone - remove context window popup on stage
- [ ] Add right click detection
- [ ] Change the toolbox to have the parameter names instead of default values
- [ ] ex. ("text", x, y, "colour", font_size)
- [ ] at least someway of telling the player what the values mean
- [x] Add random.randint, random.uniform to toolbox
- [ ] if a variable is highlighted and a toolbox snippet is clicked while it is highlighted, it should put the highlighted segment into the parameter of the snippet
- [x] fix direction (make actors default to facing 0, make it say, "direction" instead of, "dir")
