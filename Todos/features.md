

* Wall slide animation is flipped horizontally
* dev panel serialized fields should have a save button, that saves the settings as new default
* Sprite slicer: Get the png, visualizi drag lines of where to cut. Define number of squares, dimention of squares, able to manually drag lines after that. save each as individual tile assets. Sprite sheet import pipeline



* Level Builder Upgrade:
* * Bug: Sprite selector UI not becoming responsive at times, when going from erases back to paint brush mode. 
* Camera position remain consistent between level builder and main level
    (Consider keepign the active game scene and just overlaying the menus and the existing drag and dropfunctionality)
* When selecting a tile auto-switch to paint mode
* When eraser selected highlight the border of current grid cell
* Revamp level select to be able to grab and move player, able to insert any arbitrary game object to move it's position. 
* Add a new option to top menu for grid selection, creates a grid with an outline that expands as you drag while clicking then once letting go will select all tiles within the rectange, and allow to move or delete (with delete key as normal)

## Read the Phaser Documentation 

Use context 7 mcp, scrape and read the phaser 3 documentation. convert it into a claude skill at this project. the skill should be split into directories for each relevant section. use the skill builder skill.

## Plan Phase:

The current functionality works for a tile editor mode. need it to be extended to a full fledged editor to allow placing / editing any game object. 

Upgrades and fixes to tile editor mode:

* * Bug: Sprite selector UI not becoming responsive at times, when going from erases back to paint brush mode. 
* Camera position remain consistent between level builder and main level
    (Consider keepign the active game scene and just overlaying the menus and the existing drag and dropfunctionality)
* When selecting a tile auto-switch to paint mode
* When eraser selected highlight the border of current grid cell
* Revamp level select to be able to grab and move player, able to insert any arbitrary game object to move it's position. 
* Add a new option to top menu for grid selection, creates a grid with an outline that expands as you drag while clicking then once letting go will select all tiles within the rectange, and allow to move or delete (with delete key as normal)

Revamp of tile editor mode:

Have a button toggle at the top, one with a tile for the current tile map. then another with a world icon for the game editor. the left tab will show all defined game objects:

should be reworked so it's a full purpose editor, allowing to view and drag any game object.

Currently a tile is just an image that get's a collider generated. Change this behaviour so that when a tile is placed a new game object class (prefab) is created, it will be a template object. Once dragged into the screen it get's instantiated. and I can toggle to either edit the class or the instance. Then I can specify if I want a collider or not, or any modifications. Then the tile will become a game object of type Tile. The player is a game object of type player.


tile editor should have a multi-select where I can select multiple tilesa nd save them as a single object. (Still a tile object).

Each game object is it's own class, and will have it's serialized fields. Once that game object is active the specific properties are shown in the dev panel.

have a toggle on the top of the left menu, to go into the tileset mode which is the current one. this has image files that are rendered as tile, once they are placed they become a game object, then have a section showing only the game objects, each game object (prefab) has the option to have a collider or not. Later we will add enemy characters, items, collectibles and other game objects that will also be able to placed and edited onto the active scene.

Prefer to use any built in functionality in phaser before implementing from scrach, unless it provides as benefit

Update the phaser 3 skill to reflect the architectural and code decisions here. Keeping the requirement of using context 7 to look up specific API Details.


Help me refine this plan to be clear and unambiguous, ask questions about literally anything to get specifications down to each individual component.




## Task Phase

Based on the plan.md, divide into tasks for individual agents. Tasks should be atomic, with a clear description of goal and steps,  each individual task will have a list of the specific file names that are relevant for context, it will only read those files. The format for the tasks should be in json as follows:

tasks.json

category: <text string>
descriptions: <text string>
steps:
"add blablalba'
"verify blablbl"
"verify kadlfj"

There is also a progress.txt where upon  working on tasks agents will list what was done and / or any relevant notes to keep track. So each agent will have access to the task, the plan, and the listed files

 

 ## Game Features


 Washe dash + shooting tech (when switching direction add wind effect to floor)

 short hop / long hop (depending on lenght of press)

 fast fall (hold a or d-click down)

 Allow real time placement of objects with mouse