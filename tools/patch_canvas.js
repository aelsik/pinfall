// Patches Godot 4.7.1 web wasm: removes `flat` interpolation qualifiers (and flat integer varyings) from the
// Compatibility canvas shader. WebKit bug 286297: `flat out (u)int` in a vertex shader loses the WebGL context on
// A12-A14 devices running iOS < 18.5. Same-length, in-place edit of the embedded shader text.
const fs = require('fs');
const [,, inp, outp] = process.argv;
let s = fs.readFileSync(inp).toString('latin1');
const origLen = s.length;
function patchBlob(marker, edits, dumpName) {
  const mi = s.indexOf(marker);
  if (mi < 0 || s.indexOf(marker, mi + 1) >= 0) throw new Error('marker not unique/found: ' + marker);
  const start = s.lastIndexOf('\0', mi) + 1, end = s.indexOf('\0', mi);
  let b = s.substring(start, end);
  const oldLen = b.length;
  for (const [from, to] of edits) {
    const n = b.split(from).length - 1;
    if (n !== 1) throw new Error(`expected 1 of ${JSON.stringify(from)}, found ${n}`);
    b = b.split(from).join(to);
  }
  b = b.replace(/\bflat (out|in) /g, '$1 ');
  if (/\bflat\b/.test(b.replace(/\/\/.*$/gm, ''))) throw new Error('flat still present in code');
  let delta = b.length - oldLen;
  if (delta > 0) {
    b = b.replace(/^(\s*\/\/ )([A-Za-z][^\n]*)$/gm, (m, a, txt) => {
      if (delta <= 0 || /ubo|tfb|texunit/.test(txt)) return m;
      const cut = Math.min(delta, txt.length);
      delta -= cut;
      return a + txt.substring(0, txt.length - cut);
    });
  }
  if (delta > 0) throw new Error('could not absorb ' + delta);
  b = b + ' '.repeat(oldLen - b.length);
  if (b.length !== oldLen) throw new Error('length mismatch');
  s = s.substring(0, start) + b + s.substring(end);
  fs.writeFileSync(outp + '.' + dumpName + '.txt', b, 'latin1');
  console.log(dumpName, 'patched at', start, 'len', oldLen, 'spare', oldLen - b.trimEnd().length);
}
patchBlob('flat out vec4 varying_A;', [
  ['flat out uvec2 varying_F;', 'out highp vec4 varying_F;'],
  ['flat out uvec4 varying_G;', 'out highp vec4 varying_G;\nout highp vec4 varying_H;'],
  ['varying_F = uvec2(read_draw_data_flags, read_draw_data_instance_offset);',
   'varying_F = vec4(float(read_draw_data_flags & uint(0xFFFF)), float(read_draw_data_flags >> uint(16)), float(read_draw_data_instance_offset), 0.0);'],
  ['varying_G = read_draw_data_lights;',
   'varying_G = vec4(read_draw_data_lights & uvec4(uint(0xFFFF)));\n\tvarying_H = vec4(read_draw_data_lights >> uint(16));'],
], 'vertex');
patchBlob('flat in vec4 varying_A;', [
  ['flat in uvec2 varying_F;', 'in highp vec4 varying_F;'],
  ['flat in uvec4 varying_G;', 'in highp vec4 varying_G;\nin highp vec4 varying_H;'],
  ['#define read_draw_data_flags varying_F.x', '#define read_draw_data_flags (uint(varying_F.x + 0.5) | (uint(varying_F.y + 0.5) << uint(16)))'],
  ['#define read_draw_data_instance_offset varying_F.y', '#define read_draw_data_instance_offset uint(varying_F.z + 0.5)'],
  ['#define read_draw_data_lights varying_G', '#define read_draw_data_lights (uvec4(varying_G + vec4(0.5)) | (uvec4(varying_H + vec4(0.5)) << uint(16)))'],
], 'fragment');
if (s.length !== origLen) throw new Error('file size changed');
fs.writeFileSync(outp, Buffer.from(s, 'latin1'));
console.log('ok');
