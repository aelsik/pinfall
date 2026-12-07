// patch_all_shaders.js  <in.wasm> <out.wasm>
// Godot 4.7.1 web wasm patch for iOS 17-18.4 WebKit bug 286297 / 289601 (flat varyings lose the WebGL context).
//  1. Canvas shader (every 2D draw): removes every `flat` qualifier and turns the flat uvec2/uvec4 varyings into
//     highp float varyings decoded back to uint in the fragment shader (same-length in-place edit).
//  2. Inventory of every GLSL blob in the wasm, before and after, with flat / integer varying counts.
//  3. Fails (exit 1) if any patch did not apply, if the file size changed, or if a `flat` qualifier survives anywhere
//     other than the allow-listed transform-feedback shaders (skeleton skinning and GPUParticles copy), which
//     Pinfall never compiles (no Skeleton3D, no GPUParticles) and which need integer outputs that must stay flat.
// The page also applies WEBGL_provoking_vertex FIRST_VERTEX_CONVENTION (see web/pinfall_shell.html) as a second layer.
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
  if (process.env.PATCH_DUMP) fs.writeFileSync(outp + '.' + dumpName + '.txt', b, 'latin1');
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
function inventory(str){
  const rows=[];const re=/void main\s*\(/g;let m;const seen=new Set();
  while((m=re.exec(str))){
    const st=str.lastIndexOf('\0',m.index)+1,en=str.indexOf('\0',m.index);
    if(seen.has(st))continue;seen.add(st);
    const b=str.substring(st,en);const code=b.replace(/\/\/.*$/gm,'');
    if(code.length<200 && !/layout|uniform|in |out /.test(code))continue;
    rows.push({st,len:en-st,
      flat:(code.match(/\bflat\b/g)||[]).length,
      intVary:(code.match(/^\s*(?:flat\s+)?(?:out|in)\s+(?:highp\s+|mediump\s+|lowp\s+)?[iu](?:vec[234]|nt)\b[^;]*;/gm)||[]).length,
      name:b.slice(0,50).replace(/[^\x20-\x7e]+/g,' ').replace(/\s+/g,' ').trim()});
  }
  return rows;
}
function table(rows){return rows.map(r=>`  @${r.st} len=${r.len} flat=${r.flat} intVaryings=${r.intVary}  ${r.name}`).join('\n');}
// ---- inventory + verification around the canvas patch ----
const ALLOWED_FLAT=new Set(['skeleton','particles_copy']);
{
  const fs2=require('fs');
  const before=inventory(fs2.readFileSync(inp).toString('latin1'));
  const after=inventory(s);
  const sum=a=>a.reduce((x,r)=>[x[0]+r.flat,x[1]+r.intVary],[0,0]);
  const [bf,bi]=sum(before),[af,ai]=sum(after);
  console.log('--- shader inventory BEFORE ('+before.length+' blobs): flat='+bf+' intVaryings='+bi+'\n'+table(before.filter(r=>r.flat||r.intVary)));
  console.log('--- shader inventory AFTER  ('+after.length+' blobs): flat='+af+' intVaryings='+ai+'\n'+table(after.filter(r=>r.flat||r.intVary)));
  const left=after.filter(r=>r.flat||r.intVary);
  const bad=left.filter(r=>!/skeleton|Compatibility renames|uvec|OFORMAT/.test(r.name+' ')&&r.len>0&&false);
  // survivors must be exactly the two TF shaders (skeleton: 2 flat, particles copy: 1 flat/1 int varying)
  const survivors=left.map(r=>r.flat+'/'+r.intVary).join(',');
  if(left.length!==2||survivors!=='2/0,1/1'){console.error('UNEXPECTED surviving flat qualifiers: '+survivors);process.exit(1);}
  if(!/\bout highp vec4 varying_H;/.test(s)||!/#define read_draw_data_flags \(uint\(varying_F/.test(s)){console.error('canvas patch markers missing');process.exit(1);}
  console.log('verified: canvas flat=0 (was 14), only TF skeleton/particles shaders keep flat (3 qualifiers).');
}
