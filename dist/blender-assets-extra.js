// Empty build-time registry. tools/blender/repack_melee_minion.py replaces this with packed meshes.
(() => {
  const packed = {};
  const metadata = {};
  const empty = Object.freeze({});
  function load(name) { throw new RangeError(`Unknown extra Blender asset: ${name}`); }
  function validate(piece) { return piece; }
  function stats() { return { vertices: 0, triangles: 0, drawVertices: 0 }; }
  function toBuffer() { return new Float32Array(0); }
  function instantiate(name) { return Object.freeze({ data: load(name), vertexStride: 14, count: 0, manifest: null }); }
  function checkBudget() { return empty; }
  globalThis.BlenderAssetsExtra = Object.freeze({
    pieces: empty, manifests: empty, validate, stats, toBuffer, load, instantiate, checkBudget,
  });
})();
