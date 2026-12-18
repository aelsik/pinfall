Pinfall - web build (Godot 4.7.1, single-threaded). Open index.html via GitHub Pages.

Publish flow (the Godot web export is NOT publishable as-is):
1. Export the Web preset with base name pinfall-r13.1 (web/pinfall_shell.html is the custom shell; it holds the WEBGL_provoking_vertex hook and the tap-to-reload overlay).
2. node tools/patch_all_shaders.js <export>/pinfall-r13.1.wasm <out>/pinfall-r13.1.wasm   (must exit 0; removes every flat qualifier / integer varying from the canvas shaders, same byte length, verifies each patch. Only the skeleton and GPUParticles copy transform-feedback shaders keep flat, and Pinfall never compiles them.)
3. Publish the patched wasm; pinfall-r13.1.html becomes index.html. Bump the export base name whenever a cached copy might be stale.
diag/webgl.html and diag/empty/ are iPhone diagnostics (see the page text).
