# Third-party components

Create Studio uses Three.js under the MIT license. The complete license is in
`licenses/three-MIT.txt` and preserved in the renderer bundle's legal comments.
Windows packages include Electron and its `LICENSE` and `LICENSES.chromium.html`.
Development dependency licenses are available in their respective npm packages.

Minecraft, Create and addon JAR files, models, textures and data packs are
not included in the repository or release packages. Users import
resources from their own installation. The importer reads archive data locally,
does not download game resources and does not execute Java classes.

The optional Create-style GUI texture is read from the user's imported JAR.
The application icon, offline scale models, loading animation, sample projects,
tutorial calculations and renderer test primitives were created for this project.
Block and recipe identifiers in sample documents refer to the relevant mods.

Create Studio is an independent project, not an official Minecraft or Create product.
