
The idea for this project is a python editor with a similar workflow to Scratch made by MIT. The main difference in my project is that it uses Python to control actors on the screen instead of block code

### Actor

An actor is an image that is able to be controlled by code. It can run off of events such as starting the project, clicking the object, or running a loop every frame. Actors are each their own class, and are children from a main actor class.

### Engine

The engine class is a Python class which runs the code from the actors by combining them into a list and interfaces web browser events which the correct events

### Brython

Brython (browser Python) is a Python interpreter designed in Javscript which allows it to be run in web browsers. I will import Brython to interpret my code in the browser

### Ace editor

The ace web editor is a code editor designed in Javascript, which I will import to be used to write code in the browser

### Toolbox

The toolbox is a collection of code snippets that can be pasted into the editor when clicked

### Stage

The stage is where the actors are shown and execute the code. 

### Actors list

This is where the actors can be selected and display minimal information such as position, direction, and current texture